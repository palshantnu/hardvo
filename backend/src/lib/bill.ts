/**
 * Cart total / price summary (modules 36, 39) and coupon validation (Coupons + CouponUsage +
 * CouponUsers + CouponProducts + CouponCategories). CouponVendors is not applied: there is no vendor concept in the app.
 * Prices are GST-inclusive; `gstIncluded` is the tax portion for display and Orders.GSTAmount.
 */
import type { Db } from '../db/pool';
import { inList } from '../db/pool';
import { env } from '../config/env';
import { ORDER_STATUS } from '../config/constants';
import type { AppPrincipal } from './auth';
import { orderOwner, OWNED_BY } from './orders';
import { badRequest } from './errors';
import type { ResolvedLine } from './pricing';
import { round2 } from './validate';

export type CouponRow = {
  Id: number;
  CouponCode: string;
  CouponName: string | null;
  DiscountType: string | null;
  DiscountValue: number | null;
  MaxDiscountAmount: number | null;
  MinOrderAmount: number | null;
  StartDate: Date | null;
  EndDate: Date | null;
  UsageLimit: number | null;
  UsagePerUser: number | null;
  MonthlyUsagePerUser: number | null;
  IsFirstOrderOnly: boolean | null;
  IsNewUserOnly: boolean | null;
  NewUserDays: number | null;
  IsFreeDelivery: boolean | null;
  IsAutoApply: boolean | null;
  Priority: number | null;
};

export type AppliedCoupon = { id: number; code: string; name: string | null; discount: number; freeDelivery: boolean };

export const COUPON_COLS = `Id, CouponCode, CouponName, DiscountType, DiscountValue, MaxDiscountAmount, MinOrderAmount, StartDate, EndDate,
  UsageLimit, UsagePerUser, MonthlyUsagePerUser, IsFirstOrderOnly, IsNewUserOnly, NewUserDays, IsFreeDelivery, IsAutoApply, Priority`;

export const ACTIVE_COUPON_WHERE = `ISNULL(Status, 1) = 1
  AND (StartDate IS NULL OR StartDate <= GETDATE()) AND (EndDate IS NULL OR EndDate >= GETDATE())`;

const isPercent = (t: string | null) => !!t && /perc|%|pct/i.test(t);

/** Throws 400 with a user-facing reason when the coupon can't be used. */
export async function evaluateCoupon(dbx: Db, coupon: CouponRow, u: AppPrincipal, lines: ResolvedLine[]): Promise<AppliedCoupon> {
  // CouponUsage.UserId / CouponUsers.UserId → Customer.Id (verified in live data); partners use their Customer row.
  const customerId = u.customerId;
  const buyable = lines.filter(l => !l.problem);
  const itemTotal = buyable.reduce((s, l) => s + l.lineTotal, 0);
  const fail = (m: string) => badRequest(m, { couponCode: coupon.CouponCode });

  if (coupon.MinOrderAmount && itemTotal < Number(coupon.MinOrderAmount))
    throw fail(`Add items worth ₹${round2(Number(coupon.MinOrderAmount) - itemTotal)} more to use this coupon`);

  const usage = await dbx.one<{ total: number; mine: number; mineMonth: number }>(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN UserId = @cid THEN 1 ELSE 0 END) AS mine,
            SUM(CASE WHEN UserId = @cid AND UsedOn >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1) THEN 1 ELSE 0 END) AS mineMonth
     FROM CouponUsage WHERE CouponId = @id`,
    { id: coupon.Id, cid: customerId },
  );
  if (coupon.UsageLimit && (usage?.total ?? 0) >= coupon.UsageLimit) throw fail('This coupon has been fully redeemed');
  if (coupon.UsagePerUser && (usage?.mine ?? 0) >= coupon.UsagePerUser) throw fail('You have already used this coupon');
  if (coupon.MonthlyUsagePerUser && (usage?.mineMonth ?? 0) >= coupon.MonthlyUsagePerUser)
    throw fail('Monthly limit reached for this coupon');

  if (coupon.IsFirstOrderOnly || coupon.IsNewUserOnly) {
    const prior = await dbx.one<{ n: number; createdDays: number | null }>(
      `SELECT (SELECT COUNT(*) FROM Orders WHERE ${OWNED_BY()} AND ISNULL(OrderStatus, '') NOT IN (@cancel, @pending)) AS n,
              (SELECT DATEDIFF(DAY, CreatedDate, GETDATE()) FROM Customer WHERE Id = @cid) AS createdDays`,
      { cid: customerId, ...orderOwner(u), cancel: ORDER_STATUS.CANCELLED, pending: ORDER_STATUS.PENDING_PAYMENT },
    );
    if (coupon.IsFirstOrderOnly && (prior?.n ?? 0) > 0) throw fail('This coupon is only valid on your first order');
    if (coupon.IsNewUserOnly) {
      if (coupon.NewUserDays ? (prior?.createdDays ?? 0) > coupon.NewUserDays : (prior?.n ?? 0) > 0)
        throw fail('This coupon is only for new users');
    }
  }

  const restrictedUsers = await dbx.one<{ any: number; me: number }>(
    `SELECT COUNT(*) AS [any], SUM(CASE WHEN UserId = @cid THEN 1 ELSE 0 END) AS me FROM CouponUsers WHERE CouponId = @id`,
    { id: coupon.Id, cid: customerId },
  );
  if ((restrictedUsers?.any ?? 0) > 0 && !(restrictedUsers?.me ?? 0)) throw fail('This coupon is not available for your account');

  // Product / category restrictions → only matching lines count towards the discount.
  const scope = await dbx.one<{ products: number; categories: number }>(
    `SELECT (SELECT COUNT(*) FROM CouponProducts WHERE CouponId = @id) AS products,
            (SELECT COUNT(*) FROM CouponCategories WHERE CouponId = @id) AS categories`,
    { id: coupon.Id },
  );
  let eligibleTotal = itemTotal;
  if ((scope?.products ?? 0) + (scope?.categories ?? 0) > 0 && buyable.length) {
    const params: Record<string, unknown> = { id: coupon.Id };
    const ids = inList('p', [...new Set(buyable.map(l => l.productId))], params);
    const eligible = await dbx.query<{ ProductId: number }>(
      `SELECT DISTINCT x.ProductId FROM (
         SELECT ProductId FROM CouponProducts WHERE CouponId = @id AND ProductId IN (${ids})
         UNION
         SELECT pc.ProductId FROM ProductCategories pc JOIN CouponCategories cc ON cc.CategoryId = pc.CategoryId
         WHERE cc.CouponId = @id AND pc.ProductId IN (${ids})
       ) x`,
      params,
    );
    const set = new Set(eligible.map(e => e.ProductId));
    eligibleTotal = buyable.filter(l => set.has(l.productId)).reduce((s, l) => s + l.lineTotal, 0);
    if (eligibleTotal <= 0) throw fail('This coupon does not apply to the items in your cart');
  }

  const value = Number(coupon.DiscountValue ?? 0);
  let discount = isPercent(coupon.DiscountType) ? (eligibleTotal * value) / 100 : value;
  if (coupon.MaxDiscountAmount && Number(coupon.MaxDiscountAmount) > 0) discount = Math.min(discount, Number(coupon.MaxDiscountAmount));
  discount = round2(Math.max(0, Math.min(discount, eligibleTotal)));

  return { id: coupon.Id, code: coupon.CouponCode, name: coupon.CouponName, discount, freeDelivery: !!coupon.IsFreeDelivery };
}

export async function findCouponByCode(dbx: Db, code: string): Promise<CouponRow> {
  const c = await dbx.one<CouponRow>(`SELECT ${COUPON_COLS} FROM Coupons WHERE CouponCode = @code AND ${ACTIVE_COUPON_WHERE}`, {
    code: code.trim(),
  });
  if (!c) throw badRequest('Invalid or expired coupon code', { couponCode: code });
  return c;
}

/** Best auto-apply coupon for this cart, or null. Lower Priority value = tried first; ties → bigger discount wins. */
export async function bestAutoCoupon(dbx: Db, u: AppPrincipal, lines: ResolvedLine[]): Promise<AppliedCoupon | null> {
  const autos = await dbx.query<CouponRow>(
    `SELECT ${COUPON_COLS} FROM Coupons WHERE ISNULL(IsAutoApply, 0) = 1 AND ${ACTIVE_COUPON_WHERE} ORDER BY ISNULL(Priority, 1), Id`,
  );
  let best: AppliedCoupon | null = null;
  for (const c of autos) {
    try {
      const a = await evaluateCoupon(dbx, c, u, lines);
      if (!best || a.discount > best.discount) best = a;
    } catch {
      /* not eligible */
    }
  }
  return best;
}

export type Bill = {
  count: number;
  units: number;
  mrpTotal: number;
  itemTotal: number;
  productDiscount: number;
  couponDiscount: number;
  coupon: AppliedCoupon | null;
  deliveryCharge: number;
  deliveryTip: number;
  gstIncluded: number;
  toPay: number;
  freeDeliveryAt: number;
};

export function buildBill(lines: ResolvedLine[], coupon: AppliedCoupon | null, deliveryTip = 0): Bill {
  const buyable = lines.filter(l => !l.problem);
  const itemTotal = round2(buyable.reduce((s, l) => s + l.lineTotal, 0));
  const mrpTotal = round2(buyable.reduce((s, l) => s + l.lineMrp, 0));
  const couponDiscount = coupon ? Math.min(coupon.discount, itemTotal) : 0;
  const afterCoupon = itemTotal - couponDiscount;
  const deliveryCharge = buyable.length === 0 || coupon?.freeDelivery || afterCoupon >= env.FREE_DELIVERY_AT ? 0 : env.DELIVERY_FEE;
  const gstIncluded = round2(buyable.reduce((s, l) => s + (l.lineTotal - l.lineTotal / (1 + l.gstPercent / 100)), 0));
  return {
    count: buyable.length,
    units: buyable.reduce((s, l) => s + l.qty, 0),
    mrpTotal,
    itemTotal,
    productDiscount: round2(Math.max(0, mrpTotal - itemTotal)),
    couponDiscount: round2(couponDiscount),
    coupon,
    deliveryCharge,
    deliveryTip: round2(deliveryTip),
    gstIncluded,
    toPay: round2(afterCoupon + deliveryCharge + deliveryTip),
    freeDeliveryAt: env.FREE_DELIVERY_AT,
  };
}
