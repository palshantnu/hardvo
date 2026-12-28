/**
 * Voice-call engine (rider ↔ customer) — WebRTC audio with Socket.IO signaling.
 *
 * Mirrors the customer app's engine. Native/3rd-party modules (react-native-webrtc, socket.io-client,
 * react-native-incall-manager) are loaded DEFENSIVELY via require: until the app is rebuilt with them,
 * `callAvailable` is false and everything no-ops. Calling is also disabled while the app is in DEMO_MODE
 * (no real backend). The rider "arms" an order room once the parcel is picked up, then taps to call.
 */
import { API_BASE, DEMO_MODE } from './config';
import { getAccessToken } from './api';

const ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, '');

const dynReq: (id: string) => any = require;
const tryReq = (id: string) => {
  try {
    return dynReq(id);
  } catch {
    return null;
  }
};
const webrtc: any = tryReq('react-native-webrtc');
const ioClient: any = tryReq('socket.io-client');
const InCall: any = tryReq('react-native-incall-manager')?.default ?? tryReq('react-native-incall-manager');

// In DEMO_MODE the button is always shown (UI preview; tapping just shows a notice — no native/socket used).
// In live mode it requires the native libs to be present, so a pre-rebuild build never shows a dead button.
export const callAvailable = DEMO_MODE || (!!webrtc && !!ioClient);

export type CallStatus = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected' | 'ended';
export type CallState = { status: CallStatus; muted: boolean; speaker: boolean; orderId?: number; peerName?: string; error?: string; demo?: boolean };

type Listener = (s: CallState) => void;

const DEFAULT_ICE = [{ urls: ['stun:stun.l.google.com:19302'] }];

class CallEngine {
  private socket: any = null;
  private pc: any = null;
  private localStream: any = null;
  private iceServers: any[] = DEFAULT_ICE;
  private pendingIce: any[] = [];
  private caller = false;
  private armedOrder: number | null = null;
  private listeners = new Set<Listener>();
  private demoTimers: ReturnType<typeof setTimeout>[] = [];
  state: CallState = { status: 'idle', muted: false, speaker: false };

  subscribe(l: Listener) {
    this.listeners.add(l);
    l(this.state);
    return () => {
      this.listeners.delete(l);
    };
  }
  private set(p: Partial<CallState>) {
    this.state = { ...this.state, ...p };
    this.listeners.forEach(l => l(this.state));
  }

  /** Join an order's room so an incoming call can ring. Safe to call repeatedly. */
  async arm(orderId: number, peerName?: string): Promise<void> {
    if (!callAvailable) return;
    if (DEMO_MODE) {
      // Demo build has no real backend socket — just remember the order so startCall() can simulate.
      this.armedOrder = orderId;
      this.set({ orderId, peerName });
      return;
    }
    if (this.armedOrder === orderId && this.socket?.connected) {
      if (peerName) this.set({ peerName });
      return;
    }
    try {
      await this.ensureSocket();
      const res = await this.emitAck('call:join', orderId);
      if (res?.ok) {
        this.armedOrder = orderId;
        this.set({ orderId, peerName });
      }
    } catch {
      /* stay disarmed — calling simply won't be offered */
    }
  }

  disarm(orderId: number) {
    if (this.state.status !== 'idle' && this.state.status !== 'ended') return;
    if (this.armedOrder !== orderId) return;
    this.armedOrder = null;
    this.socket?.disconnect();
    this.socket = null;
  }

  private async ensureSocket() {
    const token = getAccessToken();
    if (!token) throw new Error('not_logged_in');
    if (this.socket?.connected) return this.socket;
    this.socket?.disconnect();
    const io = ioClient.io ?? ioClient;
    this.socket = io(ORIGIN, { path: '/socket.io', transports: ['websocket'], auth: { token }, forceNew: true, reconnection: true });
    this.wire();
    await new Promise<void>((resolve, reject) => {
      this.socket.once('connect', resolve);
      this.socket.once('connect_error', (e: any) => reject(new Error(e?.message || 'connect_error')));
    });
    return this.socket;
  }

  private emitAck(event: string, ...args: any[]): Promise<any> {
    return new Promise(resolve => {
      if (!this.socket) return resolve(null);
      this.socket.emit(event, ...args, (r: any) => resolve(r));
    });
  }

  private wire() {
    const s = this.socket;
    s.on('call:invite', (p: any) => {
      if (this.state.status === 'idle') {
        this.caller = false;
        InCall?.startRingtone?.('_BUNDLE_');
        this.set({ status: 'incoming', peerName: p?.name ?? this.state.peerName });
      }
    });
    s.on('call:accept', async () => {
      if (this.caller) await this.makeOffer().catch(() => this.fail());
    });
    s.on('call:reject', () => this.teardown('ended'));
    s.on('call:cancel', () => this.teardown('ended'));
    s.on('call:end', () => this.teardown('ended'));
    s.on('call:peer-left', () => {
      if (this.state.status === 'connected' || this.state.status === 'connecting') this.teardown('ended');
    });
    s.on('call:offer', (p: any) => this.onOffer(p?.sdp).catch(() => this.fail()));
    s.on('call:answer', async (p: any) => {
      if (this.pc && p?.sdp) await this.pc.setRemoteDescription(new webrtc.RTCSessionDescription(p.sdp)).catch(() => {});
      await this.flushIce();
    });
    s.on('call:ice', async (p: any) => {
      const c = p?.candidate;
      if (!c) return;
      if (this.pc?.remoteDescription) await this.pc.addIceCandidate(new webrtc.RTCIceCandidate(c)).catch(() => {});
      else this.pendingIce.push(c);
    });
  }

  private async loadIce() {
    try {
      const res = await fetch(`${API_BASE}/calls/ice`, { headers: { Authorization: `Bearer ${getAccessToken() ?? ''}` } });
      const r = await res.json();
      if (r?.iceServers?.length) this.iceServers = r.iceServers;
    } catch {
      this.iceServers = DEFAULT_ICE;
    }
  }

  private async makePc() {
    await this.loadIce();
    InCall?.start?.({ media: 'audio', auto: true });
    const pc = new webrtc.RTCPeerConnection({ iceServers: this.iceServers });
    this.localStream = await webrtc.mediaDevices.getUserMedia({ audio: true, video: false });
    this.localStream.getTracks().forEach((t: any) => pc.addTrack(t, this.localStream));
    pc.addEventListener('icecandidate', (e: any) => {
      if (e.candidate) this.socket?.emit('call:ice', { candidate: e.candidate });
    });
    pc.addEventListener('connectionstatechange', () => {
      const st = pc.connectionState;
      if (st === 'connected') {
        InCall?.stopRingtone?.();
        this.set({ status: 'connected' });
      } else if (st === 'failed' || st === 'closed' || st === 'disconnected') {
        if (this.state.status !== 'ended') this.teardown('ended');
      }
    });
    this.pc = pc;
    return pc;
  }

  private async flushIce() {
    if (!this.pc?.remoteDescription) return;
    for (const c of this.pendingIce.splice(0)) await this.pc.addIceCandidate(new webrtc.RTCIceCandidate(c)).catch(() => {});
  }

  async startCall(): Promise<void> {
    if (DEMO_MODE) return this.simulateCall();
    if (!callAvailable) {
      this.set({ error: 'calls_unavailable' });
      return;
    }
    if (this.armedOrder == null) {
      this.set({ error: 'not_ready' });
      return;
    }
    this.caller = true;
    this.pendingIce = [];
    this.set({ status: 'outgoing', error: undefined });
    InCall?.start?.({ media: 'audio', ringback: '_DTMF_' });
    this.socket?.emit('call:invite', {});
  }

  /** DEMO_MODE only: drive the call UI (ringing → connected → timer) without any real socket/audio. */
  private simulateCall() {
    this.caller = true;
    this.set({ status: 'outgoing', error: undefined, demo: true });
    this.demoTimers.push(setTimeout(() => this.set({ status: 'connecting' }), 1400));
    this.demoTimers.push(setTimeout(() => this.set({ status: 'connected' }), 2600));
  }

  private async makeOffer() {
    this.set({ status: 'connecting' });
    const pc = await this.makePc();
    const offer = await pc.createOffer({});
    await pc.setLocalDescription(offer);
    this.socket?.emit('call:offer', { sdp: offer });
  }

  private async onOffer(sdp: any) {
    if (!sdp) return;
    this.set({ status: 'connecting' });
    InCall?.stopRingtone?.();
    const pc = await this.makePc();
    await pc.setRemoteDescription(new webrtc.RTCSessionDescription(sdp));
    await this.flushIce();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.socket?.emit('call:answer', { sdp: answer });
  }

  async accept(): Promise<void> {
    if (this.state.status !== 'incoming') return;
    InCall?.stopRingtone?.();
    this.socket?.emit('call:accept', {});
    this.set({ status: 'connecting' });
  }

  reject() {
    this.socket?.emit('call:reject', {});
    this.teardown('ended');
  }

  hangUp() {
    this.socket?.emit(this.state.status === 'outgoing' ? 'call:cancel' : 'call:end', {});
    this.teardown('ended');
  }

  toggleMute() {
    const muted = !this.state.muted;
    this.localStream?.getAudioTracks?.().forEach((t: any) => (t.enabled = !muted));
    this.set({ muted });
  }

  toggleSpeaker() {
    const speaker = !this.state.speaker;
    InCall?.setForceSpeakerphoneOn?.(speaker);
    this.set({ speaker });
  }

  private fail() {
    this.set({ error: 'call_failed' });
    this.teardown('ended');
  }

  private teardown(status: CallStatus) {
    try {
      this.pc?.getSenders?.().forEach((sn: any) => sn.track?.stop?.());
      this.localStream?.getTracks?.().forEach((t: any) => t.stop?.());
      this.pc?.close?.();
    } catch {
      /* ignore */
    }
    InCall?.stopRingtone?.();
    InCall?.stop?.();
    this.demoTimers.splice(0).forEach(clearTimeout);
    this.pc = null;
    this.localStream = null;
    this.pendingIce = [];
    this.caller = false;
    this.set({ status, muted: false, speaker: false });
    setTimeout(() => {
      if (this.state.status === 'ended') this.set({ status: 'idle', error: undefined, demo: false });
    }, 1200);
  }
}

export const callEngine = new CallEngine();
