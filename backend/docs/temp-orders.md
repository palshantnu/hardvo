# Temporary (Request) Orders — non-customer roles

**Written for:** HARDVO backend + DB/CRM developer (whoever runs the SQL and wires the admin side).

## Goal

Customer flow stays exactly as it is today. For every **other** role (Partner,
AoA/RWA or Contractor, and any future CRM role):

1. **No price anywhere** — not on products, cart, or checkout.
2. They place an order **without paying** — it is a *request*, not a paid order.
3. The request is stored in a **temporary order table**, and shows in their
   order list with status **"Placed order"**.
4. **Admin** opens the request in the CRM, fills prices, and **confirms**.
5. On confirm, a normal row is written into **`Orders` + `OrderItems`** (a real,
   confirmed order). The request is marked **`Confirmed`** and linked to that order.
6. Price is **never** shown to any non-customer role, at any step.

There is no separate "temporary order" table in `hardvostore` today, so we add
**two new tables**. No existing table or column is changed.

---

## Tables to create

Run **`backend/db/temp-orders.sql`** once on the `hardvostore` database. It creates:

### 1. `TempOrders` — the request header (one row per request)

Keyed by **Mobile** (a pending partner's app session is still a 'customer' session, so the phone is the
reliable key). `CustomerId` / `EmployeeId` link the eventual real order + address.

| Column | Type | Null | Meaning |
|---|---|---|---|
| `Id` | INT IDENTITY PK | no | |
| `RequestNumber` | NVARCHAR(30) UNIQUE | no | e.g. `REQ20261202153000-4821` |
| `Mobile` | NVARCHAR(20) | no | App user's phone — the list / lookup key |
| `CustomerId` | INT | yes | `Customer.Id` — for the eventual order + address |
| `EmployeeId` | INT | yes | Partner's `Employees.Id` — becomes the confirmed order's owner (`OrderByType='Employee'`) |
| `AddressId` | INT | yes | `CustomerAddress.Id` |
| `ContactName` | NVARCHAR(200) | yes | |
| `ContactPhone` | NVARCHAR(20) | yes | |
| `Note` | NVARCHAR(1000) | yes | Partner's note to the seller |
| `Status` | NVARCHAR(30) | no | `Placed Order` → `Confirmed` / `Rejected` / `Cancelled` (default `Placed Order`) |
| `ItemCount` | INT | yes | Denormalised, for fast lists |
| `ConfirmedOrderId` | INT | yes | `Orders.Id`, set when admin confirms |
| `AdminRemark` | NVARCHAR(500) | yes | Reject reason / note |
| `CreatedBy` | VARCHAR(100) | yes | `App \| <ownerId>` |
| `CreatedDate` | DATETIME | no | default `GETDATE()` |
| `UpdatedBy` / `UpdatedDate` | | yes | audit |

### 2. `TempOrderItems` — the requested lines

| Column | Type | Null | Meaning |
|---|---|---|---|
| `Id` | INT IDENTITY PK | no | |
| `TempOrderId` | INT FK → `TempOrders` | no | `ON DELETE CASCADE` |
| `ProductId` | INT | no | |
| `VariantId` | INT | yes | |
| `Qty` | INT | no | |
| `UnitPrice` | DECIMAL(18,2) | **yes** | **NULL until the admin prices it.** The partner never sends a price |
| `LineTotal` | DECIMAL(18,2) | yes | `Qty * UnitPrice` (CRM computes) |
| `CreatedDate` | DATETIME | no | default `GETDATE()` |

The SQL file also includes an **optional stored procedure `sp_ConfirmTempOrder`**
that does the whole "copy a priced request into `Orders` + `OrderItems`" step,
so the CRM can either call it or copy the same logic into its own code.

---

## Status lifecycle

```
Partner places request
        │
        ▼
  TempOrders.Status = 'Placed Order'   ← shown in the app's order list
        │
        ├── admin fills prices + Confirm ──▶ 'Confirmed'  (+ ConfirmedOrderId → a real Orders row)
        ├── admin rejects ────────────────▶ 'Rejected'   (+ AdminRemark)
        └── partner cancels (before confirm) ─▶ 'Cancelled'
```

Once `Confirmed`, the **real `Orders` row** drives everything from then on
(the existing CRM order flow: Order Placed → Processing → … → Delivered).

---

## What admin does in the CRM (confirm step)

1. Open a `Placed Order` request → see the requested products + quantities (no price yet).
2. Enter `UnitPrice` for each `TempOrderItems` row (and `LineTotal`).
3. Click **Confirm** → either call `EXEC sp_ConfirmTempOrder @TempOrderId=…, @NewOrderId=… OUTPUT`
   or run the same copy:
   - insert an `Orders` row: `OrderType='Offline'`, `OrderStatus='Order Placed'`,
     `OrderByType` + `CustomerId` copied from the request, amounts summed from the priced items;
   - insert `OrderItems` from `TempOrderItems` (`Price = UnitPrice`);
   - set `TempOrders.Status='Confirmed'`, `ConfirmedOrderId = <new Orders.Id>`.
4. **Reject** instead → set `Status='Rejected'` + `AdminRemark`.

This matches how partner/employee orders already work (`OrderType='Offline'`,
starting at a pending-style status), so the rest of the CRM needs no change.

---

## Backend (app API) work — after the tables exist

These are the app-side changes I will make once the tables are created:

- **`POST /orders/request`** (non-customer roles only): insert `TempOrders` +
  `TempOrderItems` from the cart (no pricing, no payment), clear the cart,
  return the `RequestNumber`.
- **Block the priced paths for non-customer roles**: `/checkout/summary`,
  `POST /orders`, and all `/payments/*` reject non-customer roles with a clear
  message ("Your order will be priced and confirmed by HARDVO").
- **`GET /orders`** for a non-customer role returns their `TempOrders`
  (`Placed Order` / `Rejected` / `Cancelled`, no price) **merged with** any real
  `Orders` that came from confirmed requests (`Confirmed` temp rows are skipped to
  avoid duplicates — the real order shows instead).
- **`GET /orders/request/:id`** — detail of one request (items + qty, status, no price).
- **`POST /orders/request/:id/cancel`** — partner cancels a `Placed Order` request.

## App (React Native) work — after the tables exist

- Non-customer checkout screen → **"Place request"** (address + note only, no bill,
  no payment method). Customer checkout unchanged.
- Orders list shows requests with the **"Placed order"** badge; prices stay hidden
  everywhere for non-customer roles (already in place via `showPrices`).

---

## Summary — what to create

| # | Object | Purpose |
|---|---|---|
| 1 | **`TempOrders`** table | Request header (owner, address, status, link to confirmed order) |
| 2 | **`TempOrderItems`** table | Requested products + qty; `UnitPrice` filled by admin at confirm |
| 3 | `sp_ConfirmTempOrder` (optional) | One-step "price in → real Orders row out" for the CRM |

All in `backend/db/temp-orders.sql`. No existing schema is touched.
