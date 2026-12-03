/**
 * Request orders (TempOrders / TempOrderItems) for non-customer roles.
 *
 * Partner / AoA-RWA / Contractor (any app role, whether approved or still pending) never see prices.
 * They place a *request* that is stored here as "Placed Order". The Admin CRM prices it and confirms;
 * on confirm a normal Orders + OrderItems row is written (see db/temp-orders.sql → sp_ConfirmTempOrder).
 *
 * Keyed by Mobile, because a pending partner's session is still a 'customer' session (no Employees id on it).
 * Every query is guarded by tempTablesReady(): until the two tables exist the app simply behaves as if there
 * are no requests, so nothing crashes before db/temp-orders.sql has been run.
 */
import crypto from 'crypto';
import { db, withTx, type Db } from '../db/pool';
import { EMPLOYEE_DEPT_COLS, EMPLOYEE_DEPT_SQL, isPartnerRow, phone10Sql } from './identity';
import { ORDER_CREATED_BY_PREFIX } from '../config/constants';

let tablesReady: boolean | null = null;
/** True once both TempOrders and TempOrderItems exist (cached; the app is restarted after the SQL is run). */
export async function tempTablesReady(): Promise<boolean> {
  if (tablesReady === true) return true;
  const r = await db.one<{ ok: number }>(
    `SELECT CASE WHEN OBJECT_ID('dbo.TempOrders', 'U') IS NOT NULL AND OBJECT_ID('dbo.TempOrderItems', 'U') IS NOT NULL THEN 1 ELSE 0 END AS ok`,
  );
  tablesReady = !!r?.ok;
  return tablesReady;
}

/** The app-role Employees row for this mobile (active OR pending) — i.e. a non-customer / request account. */
export async function findAppRow(dbx: Db, mobile: string): Promise<{ employeeId: number; pending: boolean } | null> {
  const rows = await dbx.query<{ Id: number; Status: boolean | null; DeptTypeName: string | null; DeptName: string | null }>(
    `SELECT e.Id, e.Status, ${EMPLOYEE_DEPT_COLS} FROM ${EMPLOYEE_DEPT_SQL} WHERE ${phone10Sql('e.Phone')} = @m ORDER BY e.Id`,
    { m: mobile },
  );
  const r = rows.find(x => isPartnerRow(x));
  return r ? { employeeId: r.Id, pending: r.Status === false } : null;
}

/** Non-customer / request account? (any app-role Employees row for this mobile.) */
export async function isRequestUser(mobile: string): Promise<boolean> {
  if (!(await tempTablesReady())) {
    // Tables not created yet → fall back to the Employees check anyway so prices stay blocked server-side too.
    return !!(await findAppRow(db, mobile));
  }
  return !!(await findAppRow(db, mobile));
}

async function newRequestNumber(dbx: Db): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const d = new Date();
    const p2 = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    const n = `REQ${stamp}${crypto.randomInt(1000, 10000)}`;
    const exists = await dbx.one(`SELECT TOP 1 Id FROM TempOrders WHERE RequestNumber = @n`, { n });
    if (!exists) return n;
  }
  throw new Error('Could not allocate a request number');
}

export type RequestItemInput = { productId: number; variantId: number | null; qty: number };

export async function createRequest(opts: {
  mobile: string;
  customerId: number;
  employeeId: number | null;
  addressId: number | null;
  contactName?: string | null;
  contactPhone?: string | null;
  note?: string | null;
  items: RequestItemInput[];
}): Promise<{ id: number; requestNumber: string }> {
  return withTx(async tx => {
    const requestNumber = await newRequestNumber(tx);
    const header = await tx.one<{ Id: number }>(
      `INSERT INTO TempOrders (RequestNumber, Mobile, CustomerId, EmployeeId, AddressId, ContactName, ContactPhone, Note,
                               Status, ItemCount, CreatedBy, CreatedDate)
       VALUES (@num, @mobile, @cid, @eid, @addr, @cname, @cphone, @note, N'Placed Order', @count, @createdBy, GETDATE());
       SELECT CAST(SCOPE_IDENTITY() AS int) AS Id;`,
      {
        num: requestNumber,
        mobile: opts.mobile,
        cid: opts.customerId,
        eid: opts.employeeId,
        addr: opts.addressId,
        cname: opts.contactName ?? null,
        cphone: opts.contactPhone ?? null,
        note: opts.note ?? null,
        count: opts.items.length,
        createdBy: `${ORDER_CREATED_BY_PREFIX} | ${opts.customerId}`,
      },
    );
    const id = header!.Id;
    for (const it of opts.items) {
      await tx.exec(
        `INSERT INTO TempOrderItems (TempOrderId, ProductId, VariantId, Qty, CreatedDate) VALUES (@tid, @pid, @vid, @qty, GETDATE())`,
        { tid: id, pid: it.productId, vid: it.variantId, qty: it.qty },
      );
    }
    return { id, requestNumber };
  });
}

type RequestRow = {
  Id: number; RequestNumber: string; Status: string; ItemCount: number | null; CreatedDate: Date;
  AddressId: number | null; Note: string | null; ContactName: string | null; ContactPhone: string | null;
};

/** Open requests (not yet confirmed) for this mobile, newest first. Confirmed ones show as the real Orders row. */
export async function listRequests(mobile: string) {
  if (!(await tempTablesReady())) return [];
  const rows = await db.query<RequestRow>(
    `SELECT Id, RequestNumber, Status, ItemCount, CreatedDate, AddressId, Note, ContactName, ContactPhone
     FROM TempOrders WHERE ${phone10Sql('Mobile')} = @m AND Status IN (N'Placed Order', N'Rejected', N'Cancelled')
     ORDER BY Id DESC`,
    { m: mobile },
  );
  if (!rows.length) return [];
  const ids = rows.map(r => r.Id);
  const items = await db.query<{ TempOrderId: number; ProductId: number; VariantId: number | null; Qty: number; Name: string | null; Image: string | null }>(
    `SELECT ti.TempOrderId, ti.ProductId, ti.VariantId, ti.Qty, p.ProductName AS Name, p.MainImage AS Image
     FROM TempOrderItems ti LEFT JOIN Products p ON p.Id = ti.ProductId
     WHERE ti.TempOrderId IN (${ids.map((_, i) => `@i${i}`).join(',')}) ORDER BY ti.Id`,
    Object.fromEntries(ids.map((v, i) => [`i${i}`, v])),
  );
  return rows.map(r => requestSummary(r, items.filter(x => x.TempOrderId === r.Id)));
}

function requestSummary(r: RequestRow, items: { ProductId: number; VariantId: number | null; Qty: number; Name: string | null; Image: string | null }[]) {
  return {
    id: `req-${r.Id}`,
    requestId: r.Id,
    isRequest: true,
    orderNumber: r.RequestNumber,
    date: r.CreatedDate,
    status: requestStatusLabel(r.Status),
    totalAmount: null,
    paymentStatus: null,
    paymentMethod: null,
    orderType: 'Request',
    productDiscount: 0,
    couponDiscount: 0,
    deliveryCharge: 0,
    itemCount: r.ItemCount ?? items.length,
    image: items[0]?.Image ?? null,
    lines: items.map(i => ({ productId: i.ProductId, variantId: i.VariantId, name: i.Name, image: i.Image, qty: i.Qty, price: null })),
  };
}

/** The app's "Placed order" badge shows for a new request; rejected / cancelled keep their own word. */
function requestStatusLabel(s: string) {
  const t = (s || '').toLowerCase();
  if (t === 'rejected') return 'Rejected';
  if (t === 'cancelled') return 'Cancelled';
  return 'Order Placed';
}

export async function requestDetail(mobile: string, requestId: number) {
  if (!(await tempTablesReady())) return null;
  const r = await db.one<RequestRow & { AddressId: number | null }>(
    `SELECT Id, RequestNumber, Status, ItemCount, CreatedDate, AddressId, Note, ContactName, ContactPhone
     FROM TempOrders WHERE Id = @id AND ${phone10Sql('Mobile')} = @m`,
    { id: requestId, m: mobile },
  );
  if (!r) return null;
  const items = await db.query<{ ProductId: number; VariantId: number | null; Qty: number; Name: string | null; Image: string | null; Sku: string | null }>(
    `SELECT ti.ProductId, ti.VariantId, ti.Qty, p.ProductName AS Name, p.MainImage AS Image, p.SKU AS Sku
     FROM TempOrderItems ti LEFT JOIN Products p ON p.Id = ti.ProductId WHERE ti.TempOrderId = @id ORDER BY ti.Id`,
    { id: requestId },
  );
  return { ...requestSummary(r, items), note: r.Note, contact: [r.ContactName, r.ContactPhone].filter(Boolean).join(', ') || null,
    items: items.map(i => ({ productId: i.ProductId, variantId: i.VariantId, name: i.Name, image: i.Image, sku: i.Sku, qty: i.Qty })) };
}

/** Partner cancels a still-open request. */
export async function cancelRequest(mobile: string, requestId: number): Promise<boolean> {
  if (!(await tempTablesReady())) return false;
  const n = await db.exec(
    `UPDATE TempOrders SET Status = N'Cancelled', UpdatedDate = GETDATE()
     WHERE Id = @id AND ${phone10Sql('Mobile')} = @m AND Status = N'Placed Order'`,
    { id: requestId, m: mobile },
  );
  return n > 0;
}
