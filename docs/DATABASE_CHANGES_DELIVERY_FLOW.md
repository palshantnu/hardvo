# hardvostore — Database Changes for the New Delivery Flow

> **Scope:** the additional database changes needed for the updated delivery-partner (rider) flow.
> This document only describes *new* / *changed* objects. It does not restate the existing schema.
>
> **Database:** `hardvostore` on SQL Server 2022 Express, schema `dbo`.
> **Status:** proposed — not yet applied. No write statements have been executed against the live DB.

Related documents: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) · [DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md) · [DATABASE_ANALYSIS_REPORT.md](DATABASE_ANALYSIS_REPORT.md) · [API_DATABASE_MAPPING.md](API_DATABASE_MAPPING.md)

---

## 1. The new delivery flow

The rider app flow being implemented:

1. **Order arrives** to the rider → rider **accepts** it.
2. After accepting, the order's **items are shown**.
3. Rider **picks items one by one** (each item marked as picked).
4. Once **all items are picked**, the rider taps **Start** → order goes *Out for Delivery*.
5. At delivery, the rider enters the **customer OTP** and uploads **item images** (delivery proof).
6. The **OTP is shown in the customer's order screen**; the customer reads it out to the rider.

## 2. How delivery is stored today

The live database has **no delivery tables**. The backend models the whole rider workflow on top of existing tables:

| Concern | Where it lives today | Mechanism |
|---|---|---|
| Rider identity | `Employees` | `DepartmentType`/`DepartmentName`/`Designation` contains `deliver` |
| Accept / pickup / proof events | `OrderStatusHistory` | one row per event; `Status` = a delivery-event string, `Remarks` = compact JSON (≤ 500 chars) |
| Customer-visible progress | `Orders.OrderStatus` | `Out For Delivery` → `Delivered` |
| Delivery OTP | — (nothing stored) | deterministic `HMAC(DELIVERY_OTP_SECRET, OrderNumber)` → 4 digits; recomputed on both sides |
| Delivery proof photo + signature | `OrderStatusHistory` | file paths inside the `Delivery Confirmed` row's JSON `Remarks` |

Delivery-event `Status` values currently written to `OrderStatusHistory`:
`Delivery Accepted`, `Picked Up`, `Delivery Confirmed` (plus `Orders.OrderStatus` is moved to `Out For Delivery` / `Delivered`).

## 3. Gap analysis — new flow vs. today

| Step | Supported today? | DB change needed |
|---|---|---|
| 1. Accept | ✅ `Delivery Accepted` history row | None |
| 2. Show items | ✅ `OrderItems` | None |
| 3. **Pick items one by one** | ❌ only a single whole-order `Picked Up` event exists | **Yes** — per-item pick state |
| 4. Start only after **all items picked** | ⚠ status move exists, but there is no per-item "all picked" signal to gate it | None (logic only, reads the new columns) |
| 5. OTP + **item images** | ⚠ OTP works; proof is a *single* photo in a 500-char JSON field | **Yes** — a table for per-item images |
| 6. OTP shown to customer | ✅ deterministic OTP, already returned in the order API | None |

**Conclusion: two schema changes are required.** Everything else is backend logic.

---

## 4. Change A — per-item pickup state (`OrderItems`)

Add three nullable columns to `dbo.OrderItems` so each line item records how much was picked, when, and by which rider.

```sql
ALTER TABLE dbo.OrderItems ADD
    PickedQty  int      NULL,   -- units the rider has picked for this line (NULL/0 = not yet picked)
    PickedDate datetime NULL,   -- when it was picked
    PickedBy   int      NULL;   -- Employees.Id of the rider (no FK, matching existing convention)
```

Updated `OrderItems` shape (new columns appended):

| # | Column | Type | Null | Default | Notes |
|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL | | PK |
| 2 | `OrderId` | int | ✓ | | |
| 3 | `ProductId` | int | ✓ | | |
| 4 | `VariantId` | int | ✓ | | |
| 5 | `Qty` | int | ✓ | | ordered units |
| 6–10 | `Price`, `Total`, `Commission`, `DiscountAmount`, `ReturnedQty` | … | | | unchanged |
| **11** | `PickedQty` | int | ✓ | | **new** — units picked |
| **12** | `PickedDate` | datetime | ✓ | | **new** |
| **13** | `PickedBy` | int | ✓ | | **new** — rider `Employees.Id` |

**Rules the backend applies:**
- *Pick item* endpoint sets `PickedQty = Qty`, `PickedDate = GETDATE()`, `PickedBy = <rider>` for one `OrderItems.Id`.
- **"All picked"** (the gate for *Start / Out for Delivery*) = for the order, every row has `ISNULL(PickedQty,0) >= Qty`.
- Nullable + no default ⇒ **safe on existing rows**; past orders simply have `NULL` and are unaffected.

> **No-schema alternative (not recommended):** write one `Picked Up` row per item into `OrderStatusHistory` with `Remarks = {"by":<rider>,"itemId":<id>,"qty":<n>}`. This needs no DDL, but every "which items are picked?" check must parse all history rows, and the audit log grows by one row per item. Columns on `OrderItems` are cleaner and indexable.

---

## 5. Change B — delivery item images (`OrderDeliveryImages`)

A new table is required because multiple image file-paths cannot fit in the single 500-character `OrderStatusHistory.Remarks` field used today.

```sql
CREATE TABLE dbo.OrderDeliveryImages (
    Id          int IDENTITY(1,1) NOT NULL PRIMARY KEY,
    OrderId     int            NOT NULL,              -- Orders.Id
    OrderItemId int            NULL,                  -- OrderItems.Id; NULL = whole-order proof photo
    ImagePath   nvarchar(300)  NOT NULL,              -- e.g. /uploads/delivery/<hash>.jpg
    CreatedBy   int            NULL,                  -- rider Employees.Id
    CreatedDate datetime       NOT NULL DEFAULT (GETDATE())
);
CREATE INDEX IX_OrderDeliveryImages_OrderId ON dbo.OrderDeliveryImages (OrderId);
```

| # | Column | Type | Null | Default | Notes |
|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL | IDENTITY | PK |
| 2 | `OrderId` | int | NOT NULL | | `Orders.Id` (no enforced FK, matching existing convention) |
| 3 | `OrderItemId` | int | ✓ | | `OrderItems.Id`; `NULL` = overall delivery proof |
| 4 | `ImagePath` | nvarchar(300) | NOT NULL | | served path under `UPLOAD_DIR/delivery` |
| 5 | `CreatedBy` | int | ✓ | | rider `Employees.Id` |
| 6 | `CreatedDate` | datetime | NOT NULL | `(getdate())` | |

- Supports **one image per item**, **multiple images**, and the existing **overall proof photo** (`OrderItemId = NULL`) in one place.
- Files themselves stay on disk under `UPLOAD_DIR/delivery/` (as today); only the path is stored.
- Follows the house style: a single-column `int IDENTITY` PK and **no enforced foreign keys** (the DB currently enforces none on the order tables — see [DATABASE_ANALYSIS_REPORT.md](DATABASE_ANALYSIS_REPORT.md) §2.1, finding F0).

---

## 6. What does *not* change

| Item | Reason |
|---|---|
| **Delivery OTP** | Deterministic `HMAC(secret, OrderNumber)`; never stored. Already shown to the customer and verified on confirm. No column needed. |
| **Out-for-Delivery / Delivered status** | Still driven by `Orders.OrderStatus`; the "all items picked" gate is a read over the new `OrderItems` columns. |
| **Accept / assignment** | Still the `Delivery Accepted` row in `OrderStatusHistory`. |
| **Rider identity** | Still `Employees` matched on `deliver`. |

---

## 7. Migration script (apply together)

```sql
-- === HARDVO: delivery-flow DB changes ===
-- Idempotent-ish guards so re-running is safe.

IF COL_LENGTH('dbo.OrderItems', 'PickedQty') IS NULL
    ALTER TABLE dbo.OrderItems ADD
        PickedQty  int      NULL,
        PickedDate datetime NULL,
        PickedBy   int      NULL;
GO

IF OBJECT_ID('dbo.OrderDeliveryImages', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.OrderDeliveryImages (
        Id          int IDENTITY(1,1) NOT NULL PRIMARY KEY,
        OrderId     int            NOT NULL,
        OrderItemId int            NULL,
        ImagePath   nvarchar(300)  NOT NULL,
        CreatedBy   int            NULL,
        CreatedDate datetime       NOT NULL DEFAULT (GETDATE())
    );
    CREATE INDEX IX_OrderDeliveryImages_OrderId ON dbo.OrderDeliveryImages (OrderId);
END
GO
```

**Backend/API changes that accompany this DDL** (for reference — not database work):
- New rider endpoint to mark a single item picked; the *Out for Delivery* endpoint gated on "all items picked".
- `confirm` endpoint: raise the multer file limit (currently 2) and write one `OrderDeliveryImages` row per uploaded image.
- `delivery.ts` / `lib/orders.ts`: read `PickedQty` for the pickup state instead of a single `Picked Up` event.

## 8. Summary

| Change | Object | Type | Risk |
|---|---|---|---|
| A | `dbo.OrderItems` | +3 nullable columns | Low — nullable, no default, existing rows untouched |
| B | `dbo.OrderDeliveryImages` | new table + 1 index | Low — new object, nothing else references it |

Two schema changes total. Both are additive and backward-compatible with the current data.
