/**
 * WebRTC call signaling (customer ↔ rider), over Socket.IO, attached to the same HTTP server.
 *
 * The server only RELAYS signaling (SDP offer/answer + ICE) between the two parties of one order; the
 * actual audio is peer-to-peer WebRTC. A call is allowed ONLY after pickup and before delivery/cancel,
 * and only between the order's owner (customer/partner token) and its assigned rider (delivery token).
 * Identity comes from the verified JWT in the handshake — never from client-sent ids.
 */
import type { Server as HttpServer } from 'http';
import { Server, type Socket } from 'socket.io';
import { verifyToken, mobile10, type Principal } from './auth';
import { db } from '../db/pool';
import { deliveryState, historyFor } from './orders';
import { ORDER_STATUS } from '../config/constants';

type Party = 'customer' | 'rider';

/** Which party (if any) this principal is on this order, enforcing the pickup→delivered window + participants. */
async function callParty(p: Principal, orderId: number): Promise<Party | null> {
  const o = await db.one<{ OrderStatus: string; OrderByType: string | null; CustomerId: number; ownerMobile: string | null }>(
    `SELECT o.OrderStatus, o.OrderByType, o.CustomerId,
            CASE WHEN LOWER(o.OrderByType) = 'customer'
                 THEN (SELECT TOP 1 c.Mobile FROM Customer c WHERE c.Id = o.CustomerId)
                 ELSE (SELECT TOP 1 e.Phone  FROM Employees e WHERE e.Id = o.CustomerId) END AS ownerMobile
     FROM Orders o WHERE o.Id = @id`,
    { id: orderId },
  );
  if (!o) return null;
  if (o.OrderStatus === ORDER_STATUS.DELIVERED || o.OrderStatus === ORDER_STATUS.CANCELLED) return null;

  const state = deliveryState(await historyFor(db, orderId), o.OrderStatus);
  if (!state.pickedUp) return null; // calling unlocks only after pickup

  if (p.kind === 'delivery') return state.riderId === p.employeeId ? 'rider' : null;
  return o.ownerMobile && mobile10(o.ownerMobile) === mobile10(p.mobile) ? 'customer' : null;
}

// Signaling messages we simply forward to the other party in the order's room.
const RELAY_EVENTS = ['call:invite', 'call:accept', 'call:reject', 'call:cancel', 'call:offer', 'call:answer', 'call:ice', 'call:end'] as const;

export function attachSignaling(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    path: '/socket.io',
    // Mobile clients send no web Origin; there is nothing to lock down by origin here.
    cors: { origin: '*' },
    transports: ['websocket', 'polling'],
  });

  io.use((socket, next) => {
    const raw = socket.handshake.auth?.token ?? socket.handshake.query?.token;
    const p = typeof raw === 'string' ? verifyToken(raw) : null;
    if (!p) return next(new Error('unauthorized'));
    socket.data.user = p;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const user: Principal = socket.data.user;

    // Join the room for an order you're a participant of; reports whether the peer is already online.
    socket.on('call:join', async (orderId: unknown, ack?: (r: { ok: boolean; party?: Party; peerOnline?: boolean; error?: string }) => void) => {
      const id = Number(orderId);
      if (!Number.isInteger(id) || id <= 0) return ack?.({ ok: false, error: 'bad_order' });
      const party = await callParty(user, id).catch(() => null);
      if (!party) return ack?.({ ok: false, error: 'not_allowed' });

      const room = `order:${id}`;
      socket.data.room = room;
      socket.data.party = party;
      await socket.join(room);

      const peers = await io.in(room).fetchSockets();
      const peerOnline = peers.some(s => s.id !== socket.id);
      socket.to(room).emit('call:peer-online', { party });
      ack?.({ ok: true, party, peerOnline });
    });

    for (const event of RELAY_EVENTS) {
      socket.on(event, (payload: Record<string, unknown>) => {
        const room: string | undefined = socket.data.room;
        if (room) socket.to(room).emit(event, { ...(payload ?? {}), from: socket.data.party });
      });
    }

    socket.on('disconnect', () => {
      const room: string | undefined = socket.data.room;
      if (room) socket.to(room).emit('call:peer-left', { from: socket.data.party });
    });
  });

  return io;
}
