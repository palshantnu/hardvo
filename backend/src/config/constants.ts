/**
 * Text values this backend WRITES into existing nvarchar columns.
 * The database has no check constraints or lookup tables, so these were aligned on 2026-11-17 with the values
 * the Admin CRM and the existing website already store in the live hardvostore data.
 */

/**
 * Orders.OrderStatus + OrderStatusHistory.Status.
 * Live values: Delivered, Pending, Cancelled, Returned, Partially Returned (CRM);
 * website flow: Order Placed → Confirmed → Out For Delivery → Delivered.
 * PROCESSING / AT_WAREHOUSE are not in the live data yet; the Admin CRM must use these exact strings if it sets them.
 */
export const ORDER_STATUS = {
  PENDING_PAYMENT: 'Pending',
  PLACED: 'Order Placed',
  CONFIRMED: 'Confirmed',
  PROCESSING: 'Processing',
  AT_WAREHOUSE: 'At Warehouse',
  OUT_FOR_DELIVERY: 'Out For Delivery',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  RETURNED: 'Returned',
  PARTIALLY_RETURNED: 'Partially Returned',
} as const;

/** Customer-facing tracking stages (module 47) and the DB statuses that count as each stage. */
export const TRACKING_STAGES: { name: string; statuses: string[] }[] = [
  { name: 'Confirmed', statuses: [ORDER_STATUS.PLACED, ORDER_STATUS.CONFIRMED] },
  { name: 'Processing', statuses: [ORDER_STATUS.PROCESSING] },
  { name: 'At Warehouse', statuses: [ORDER_STATUS.AT_WAREHOUSE] },
  { name: 'Out for Delivery', statuses: [ORDER_STATUS.OUT_FOR_DELIVERY] },
  { name: 'Delivered', statuses: [ORDER_STATUS.DELIVERED, ORDER_STATUS.RETURNED, ORDER_STATUS.PARTIALLY_RETURNED] },
];

/** Statuses a customer may still cancel from, and statuses a rider may pick up. */
export const CANCELLABLE_STATUSES = [ORDER_STATUS.PENDING_PAYMENT, ORDER_STATUS.PLACED, ORDER_STATUS.CONFIRMED];
export const READY_FOR_DELIVERY = [ORDER_STATUS.PLACED, ORDER_STATUS.CONFIRMED, ORDER_STATUS.PROCESSING, ORDER_STATUS.AT_WAREHOUSE];

/** OrderStatusHistory.Status values used only for delivery events (Orders.OrderStatus is not changed by these). */
export const DELIVERY_EVENT = {
  ACCEPTED: 'Delivery Accepted',
  PICKED_UP: 'Picked Up',
  CONFIRMED: 'Delivery Confirmed',
} as const;

/** Orders.PaymentStatus. Live values: Paid, Unpaid, Partial paid, Pending, Cancelled. FAILED / REFUND_PENDING are new. */
export const PAYMENT_STATUS = {
  PENDING: 'Pending',
  PAID: 'Paid',
  UNPAID: 'Unpaid',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed',
  REFUND_PENDING: 'Refund Pending',
} as const;

/** Unpaid online orders older than this are checked with Razorpay and cancelled (stock released) if still unpaid. */
export const UNPAID_ORDER_EXPIRY_MINUTES = 30;

/** Orders.PaymentMethod. Live values: UPI, Cash. 'Online' is used only until Razorpay confirms the actual method. */
export const PAYMENT_METHOD = { COD: 'Cash', ONLINE: 'Online' } as const;
export const RAZORPAY_METHOD_LABEL: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Net Banking', wallet: 'Wallet', emi: 'EMI' };
export const ONLINE_PAYMENT_METHODS = ['Online', ...Object.values(RAZORPAY_METHOD_LABEL)];

/**
 * Orders.OrderByType. Live data: 'Customer' → Orders.CustomerId = Customer.Id;
 * 'Employee' → Orders.CustomerId = Employees.Id (partner orders). Ids overlap between the two tables,
 * so EVERY ownership check must use CustomerId AND OrderByType together.
 */
export const ORDER_BY_TYPE = { CUSTOMER: 'Customer', PARTNER: 'Employee' } as const;

/** Orders.OrderType. Live values: Offline, Online (Website). */
export const ORDER_TYPE = 'Online (App)';
export const OFFLINE_ORDER_TYPE = 'Offline';

/** Orders.OrderNumber prefix (website uses HVO + 18 digits). */
export const ORDER_NUMBER_PREFIX = 'HVO';

/** Orders.CreatedBy → `App | <ownerId>` (website writes `Online | <customerId>`). Other audit columns use APP_ACTOR. */
export const ORDER_CREATED_BY_PREFIX = 'App';
export const APP_ACTOR = 'mobile-app';

/** Inventory.TransactionType (live: IN / OUT) and Remark text (live: "Offline Sale (OfflineOrderId: …)"). */
export const INVENTORY_TXN = { SALE: 'OUT', SALE_REVERSAL: 'IN' } as const;
export const inventorySaleRemark = (orderNumber: string) => `App Sale (OrderNumber: ${orderNumber})`;
export const inventoryReversalRemark = (orderNumber: string) => `App Sale Reversal (OrderNumber: ${orderNumber})`;

/** UserCartTracking.CartStatus / CustomerType. Live: In Cart, Removed / Registered, Guest. 'Ordered' is new. */
export const CART_STATUS = { IN_CART: 'In Cart', REMOVED: 'Removed', ORDERED: 'Ordered' } as const;
export const CART_CUSTOMER_TYPE = 'Registered';

/**
 * Partners (verified against live Employees data): DepartmentType = 'Partner';
 * the trade is in DepartmentName (Plumber, Electrician, Carpenter, Painter, Maintenance, Manager, Maison, Fire, Other…).
 * partnerType = DepartmentName lower-cased, with spelling fixes below; empty → 'other'.
 */
/**
 * EmployeesDepartmentType rows are dynamic (managed in the Admin CRM). Every type is an app role
 * (shown after OTP login, gets partner pricing once active) EXCEPT these internal ones (lower-case name match):
 * 'employee' = HARDVO staff; anything containing DELIVERY_DEPARTMENT_MATCH = riders.
 */
export const INTERNAL_DEPARTMENT_TYPES = ['employee'];
/** The trade-based type: its partnerType is the trade (plumber, electrician…); other types use the type's own name. */
export const PARTNER_DEPARTMENT_TYPE = 'partner';
export const PARTNER_NAME_FIXES: Record<string, string> = { maison: 'mason' };
export type PartnerType = string;


/**
 * Employees.Status for a new registration from the app. 0 = waiting for HARDVO to verify (partner prices start once
 * the Admin CRM sets Status = 1). Set to 1 to give partner prices immediately on submit.
 */
export const PARTNER_APPLICATION_STATUS = 0;

/** Delivery staff: 'deliver' in DepartmentType, DepartmentName or Designation (no such rows exist yet). */
export const DELIVERY_DEPARTMENT_MATCH = 'deliver';

/**
 * 3D Store sections (module 29) → first active Category (by Id) whose name equals / starts with / contains a keyword.
 * Live categories (2026-11-17): Bathroom Fittings and Plumbing Materials, Electricals Accessories…, Modular Kitchen Hardware…,
 * Door and Window Hardware…, Carpenter Hardware Tools…, Hardware Tools and Equipments, Emergency Safety…, Wall Paint….
 */
export const STORE_3D_SECTIONS: { name: string; keywords: string[] }[] = [
  { name: 'Plumbing', keywords: ['plumbing'] },
  { name: 'Bathroom', keywords: ['bathroom'] },
  { name: 'Electrical', keywords: ['electrical'] },
  { name: 'Kitchen', keywords: ['kitchen'] },
  { name: 'Tools', keywords: ['carpenter hardware tools', 'tools'] },
  { name: 'Hardware', keywords: ['hardware tools', 'door and window hardware', 'hardware'] },
];

/**
 * Home page banners used when WebsiteSliders is empty — the same images the website shows
 * (hardvo.com/assets/images/newslider/*.webp, 450×250). link: where the app opens on tap.
 */
export const WEBSITE_BANNERS: { id: string; image: string; title: string; link: { type: 'all' | 'offers' | 'category'; categoryId?: number } }[] = [
  { id: 'web-01', image: 'https://hardvo.com/assets/images/newslider/01.webp', title: 'All your hardware needs, delivered fast', link: { type: 'all' } },
  { id: 'web-03', image: 'https://hardvo.com/assets/images/newslider/03.webp', title: 'Plumbing', link: { type: 'category', categoryId: 8 } },
  { id: 'web-04', image: 'https://hardvo.com/assets/images/newslider/04.webp', title: 'Flat 20% off on all products', link: { type: 'offers' } },
  { id: 'web-05', image: 'https://hardvo.com/assets/images/newslider/05.webp', title: 'Electrical essentials', link: { type: 'category', categoryId: 9 } },
  { id: 'web-06', image: 'https://hardvo.com/assets/images/newslider/06.webp', title: 'Premium paint solutions', link: { type: 'category', categoryId: 15 } },
  { id: 'web-07', image: 'https://hardvo.com/assets/images/newslider/07.webp', title: 'Fire extinguisher', link: { type: 'category', categoryId: 14 } },
  { id: 'web-08', image: 'https://hardvo.com/assets/images/newslider/08.webp', title: 'Kitchen hardware', link: { type: 'category', categoryId: 10 } },
];

/** Home product sections, in the website's order. Category / subcategory ids are from the live Category / SubCategory tables. */
export const HOME_SECTIONS: { key: string; title: string; highlight: string; categoryId?: number; subCategoryId?: number; sort: 'popular' | 'price_asc' | 'newest' }[] = [
  { key: 'lights-decor', title: 'Lights &', highlight: 'Decor', subCategoryId: 88, sort: 'popular' },
  { key: 'emergency', title: 'Fast delivery', highlight: 'Emergency items', categoryId: 14, sort: 'popular' },
  { key: 'plumbing', title: 'Best selling', highlight: 'Plumbing products', categoryId: 8, sort: 'popular' },
  { key: 'electrical', title: 'Best selling', highlight: 'Electrical, lighting & bulbs', categoryId: 9, sort: 'popular' },
  { key: 'plumbing-essentials', title: 'Plumbing essentials', highlight: 'in just 30 minutes', categoryId: 8, sort: 'price_asc' },
];
