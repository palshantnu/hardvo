/**
 * Stock movement for orders (module 40 + default #28). Runs inside the order transaction.
 *  - Variant:  ProductVariants.Quantity decremented atomically (WHERE Quantity >= qty).
 *  - Inventory ledger: if the item is tracked in Inventory, a 'Sale' StockOut row is added to the warehouse
 *    with enough balance (latest row per warehouse, locked with UPDLOCK/HOLDLOCK).
 *  - Untracked items (no Inventory rows, no variant) are sold without movement.
 * Release (cancel / unpaid expiry) reverses exactly what was recorded for that order number.
 */
import type { Db } from '../db/pool';
import { APP_ACTOR, INVENTORY_TXN, inventoryReversalRemark, inventorySaleRemark } from '../config/constants';
import { conflict } from './errors';


type Item = { productId: number; variantId: number | null; qty: number; unitPrice: number; name: string };

async function lockedWarehouseBalance(tx: Db, productId: number, variantId: number | null) {
  return tx.query<{ WarehouseId: number | null; BalanceQty: number }>(
    `SELECT WarehouseId, ISNULL(BalanceQty, 0) AS BalanceQty FROM (
       SELECT WarehouseId, BalanceQty,
              ROW_NUMBER() OVER (PARTITION BY ISNULL(WarehouseId, 0) ORDER BY TransactionDate DESC, Id DESC) rn
       FROM Inventory WITH (UPDLOCK, HOLDLOCK)
       WHERE ProductId = @p AND ISNULL(VariantId, 0) = ISNULL(@v, 0)
     ) x WHERE rn = 1 ORDER BY BalanceQty DESC`,
    { p: productId, v: variantId },
  );
}

export async function reserveStock(tx: Db, orderNumber: string, items: Item[]) {
  for (const it of items) {
    if (it.variantId) {
      const n = await tx.exec(
        `UPDATE ProductVariants SET Quantity = Quantity - @q WHERE Id = @v AND ISNULL(Quantity, 0) >= @q`,
        { q: it.qty, v: it.variantId },
      );
      if (n === 0) throw conflict(`${it.name} just went out of stock`, { productId: it.productId, variantId: it.variantId });
    }

    const balances = await lockedWarehouseBalance(tx, it.productId, it.variantId);
    if (balances.length === 0) continue; // not tracked in Inventory

    const wh = balances.find(b => Number(b.BalanceQty) >= it.qty);
    if (!wh) {
      // Variants already checked against ProductVariants.Quantity; for product-level stock the ledger is the source of truth.
      if (!it.variantId) throw conflict(`${it.name} just went out of stock`, { productId: it.productId });
      continue;
    }
    await tx.exec(
      `INSERT INTO Inventory (ProductId, VariantId, StockIn, StockOut, BalanceQty, TransactionDate, Remark, UpdatedById, UpdatedByName,
                              WarehouseId, TransactionType, UnitSalePrice)
       VALUES (@p, @v, 0, @q, @bal, GETDATE(), @remark, @actor, @actor, @wh, @type, @price)`,
      {
        p: it.productId, v: it.variantId, q: it.qty, bal: Number(wh.BalanceQty) - it.qty, remark: inventorySaleRemark(orderNumber),
        actor: APP_ACTOR, wh: wh.WarehouseId, type: INVENTORY_TXN.SALE, price: it.unitPrice,
      },
    );
  }
}

export const STOCK_RELEASED_MARKER = 'stock-released';

/**
 * Reverse a reservation for an order. Idempotent: an OrderStatusHistory marker row is written in the same
 * transaction, and a second call returns early when it exists.
 */
export async function releaseStock(tx: Db, orderId: number, orderNumber: string) {
  const marker = await tx.one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM OrderStatusHistory WITH (UPDLOCK, HOLDLOCK) WHERE OrderId = @id AND Remarks = @m`,
    { id: orderId, m: STOCK_RELEASED_MARKER },
  );
  if ((marker?.n ?? 0) > 0) return;

  const items = await tx.query<{ ProductId: number; VariantId: number | null; Qty: number }>(
    `SELECT ProductId, VariantId, Qty FROM OrderItems WHERE OrderId = @id`,
    { id: orderId },
  );
  for (const it of items) {
    if (it.VariantId) {
      await tx.exec(`UPDATE ProductVariants SET Quantity = ISNULL(Quantity, 0) + @q WHERE Id = @v`, { q: it.Qty, v: it.VariantId });
    }
  }
  {
    const sales = await tx.query<{ ProductId: number; VariantId: number | null; StockOut: number; WarehouseId: number | null }>(
      `SELECT ProductId, VariantId, StockOut, WarehouseId FROM Inventory WHERE Remark = @remark AND TransactionType = @sale`,
      { remark: inventorySaleRemark(orderNumber), sale: INVENTORY_TXN.SALE },
    );
    for (const s of sales) {
      const latest = await tx.one<{ BalanceQty: number }>(
        `SELECT TOP 1 ISNULL(BalanceQty, 0) AS BalanceQty FROM Inventory WITH (UPDLOCK, HOLDLOCK)
         WHERE ProductId = @p AND ISNULL(VariantId, 0) = ISNULL(@v, 0) AND ISNULL(WarehouseId, 0) = ISNULL(@wh, 0)
         ORDER BY TransactionDate DESC, Id DESC`,
        { p: s.ProductId, v: s.VariantId, wh: s.WarehouseId },
      );
      await tx.exec(
        `INSERT INTO Inventory (ProductId, VariantId, StockIn, StockOut, BalanceQty, TransactionDate, Remark, UpdatedById, UpdatedByName, WarehouseId, TransactionType)
         VALUES (@p, @v, @q, 0, @bal, GETDATE(), @remark, @actor, @actor, @wh, @type)`,
        {
          p: s.ProductId, v: s.VariantId, q: s.StockOut, bal: Number(latest?.BalanceQty ?? 0) + Number(s.StockOut),
          remark: inventoryReversalRemark(orderNumber), actor: APP_ACTOR, wh: s.WarehouseId, type: INVENTORY_TXN.SALE_REVERSAL,
        },
      );
    }
  }
  await tx.exec(`INSERT INTO OrderStatusHistory (OrderId, Status, Remarks, CreatedDate) VALUES (@id, 'Stock Released', @m, GETDATE())`, {
    id: orderId,
    m: STOCK_RELEASED_MARKER,
  });
}

/** Pick-up warehouse(s) for an order (DeliveryApp module 4). */
export async function orderWarehouses(dbx: Db, orderNumber: string) {
  const rows = await dbx.query(
    `SELECT DISTINCT w.Id AS id, w.WarehouseName AS name, w.WarehouseCode AS code, w.Address AS address, w.City AS city, w.State AS state,
            w.ContactPerson AS contactPerson, w.Phone AS phone
     FROM Inventory i JOIN Warehouses w ON w.Id = i.WarehouseId
     WHERE i.Remark = @remark AND i.TransactionType = @sale`,
    { remark: inventorySaleRemark(orderNumber), sale: INVENTORY_TXN.SALE },
  );
  if (rows.length) return rows;
  return dbx.query(
    `SELECT TOP 1 Id AS id, WarehouseName AS name, WarehouseCode AS code, Address AS address, City AS city, State AS state,
            ContactPerson AS contactPerson, Phone AS phone
     FROM Warehouses WHERE Status = 1 ORDER BY Id`,
  );
}
