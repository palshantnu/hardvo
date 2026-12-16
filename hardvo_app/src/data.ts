/**
 * App data types and fixed constants. Products, categories, brands, prices and stock come from the
 * HARDVO backend (src/api) — nothing catalogue-related is hard-coded here.
 */

export type Art =
  | 'extinguisher'
  | 'plumbing'
  | 'lights'
  | 'switch'
  | 'kitchen'
  | 'tools'
  | 'paint'
  | 'tap'
  | 'lock'
  | 'screws'
  | 'hinge'
  | 'mcb';

/** Partner type = Employees.DepartmentName lower-cased (plumber, electrician, carpenter, …). */
export type PartnerType = string;

/** Known partner trades (from the live Employees data). Unknown trades still work with a generic label/icon. */
export const PARTNER_TYPES: { id: PartnerType; name: string; icon: string; blurb: string }[] = [
  { id: 'plumber', name: 'Plumber', icon: 'droplet', blurb: 'Pipes, fittings, sanitary' },
  { id: 'electrician', name: 'Electrician', icon: 'zap', blurb: 'Switches, wiring, MCBs' },
  { id: 'carpenter', name: 'Carpenter', icon: 'hammer', blurb: 'Hinges, channels, fasteners' },
  { id: 'painter', name: 'Painter', icon: 'roller', blurb: 'Paints, rollers, putty' },
  { id: 'maintenance', name: 'Society Maintenance', icon: 'building', blurb: 'Bulk upkeep for RWAs' },
  { id: 'mason', name: 'Mason', icon: 'briefcase', blurb: 'Site & civil supplies' },
  { id: 'aoa-rwa-or-contractor', name: 'AoA / RWA or Contractor', icon: 'building', blurb: 'Societies, RWAs & contractors' },
];

/**
 * What the user picks after OTP login: 'customer', or an EmployeesDepartmentType id from the Admin CRM
 * (Partner, AoA/RWA or Contractor, … — loaded from GET /onboarding/options, never hard-coded).
 */
export type Role = 'customer' | number;

export type Product = {
  /** "147" for a product, "147-12" for variant 12 of product 147 */
  id: string;
  productId: number;
  variantId: number | null;
  name: string;
  brand: string;
  brandId?: string;
  sku: string;
  subtitle: string;
  /** Category id (string) when known */
  category: string;
  /** Illustration used when there is no photo */
  art: Art;
  image?: string | null;
  images: string[];
  /** Price this user pays (partner price for partner logins — resolved by the server) */
  price: number;
  /** Normal customer price (for the "you save as a partner" line) */
  customerPrice: number;
  partnerPrice?: number | null;
  mrp?: number;
  /** Infinity = stock not tracked for this product */
  stock: number;
  /** Delivery fees and free-delivery threshold returned by the product API. */
  deliveryFee?: number;
  freeDeliveryAt?: number;
  rating: number;
  reviews: number;
  tags: string[];
  /** Products sharing a group are variants of each other */
  group?: string;
  variant?: string;
  /** Base product that must be bought as one of its variants */
  hasVariants?: boolean;
  desc: string;
  specs: [string, string][];
  reviewList?: { rating: number; text: string; date: string; author: string }[];
  wholesale?: { minQty: number; maxQty: number | null; price: number }[];
  detailLoaded?: boolean;
  /** Placeholder / order-history entry, not a full catalogue record */
  partial?: boolean;
};

export type Category = {
  id: string;
  name: string;
  fullName?: string;
  slug?: string;
  art: Art;
  icon: string;
  count: number;
  image?: string | null;
  /** 3D icon image (PNG / WebP with transparent background) — set in the CRM's Category Icon field as an image URL. */
  icon3d?: string | null;
  section3d?: boolean;
};

export { getProduct, variantsOf, catName, CATEGORIES, BRANDS } from './api/catalog';

export type Address = {
  id: string;
  label: string;
  name: string;
  line1: string;
  line2: string;
  landmark?: string;
  pincode: string;
  phone: string;
  isDefault?: boolean;
  latitude?: number | null;
  longitude?: number | null;
};

/** Shown on Home before the user has a saved address. */
export const NO_ADDRESS: Address = { id: '', label: 'Noida', name: '', line1: '', line2: 'Set your delivery location', pincode: '', phone: '' };

export const ORDER_STAGES = ['Confirmed', 'Processing', 'At dark store', 'Out for delivery', 'Delivered'] as const;
export const STAGE_SUB = [
  'Order received and confirmed',
  'Items being picked & packed',
  'Ready at the HARDVO dark store',
  'Rider is on the way',
  'Handed over with OTP',
];

export const TRENDING = ['Taps', 'Jet spray', 'MCB', 'CPVC', 'Wall mixer', 'Hinges', 'LED bulb', 'Socket'];

/** Featured coupon — filled from the live offers (Coupons table) when the app loads; empty until then. */
export const COUPON = { code: '', pct: 0, minOrder: 0, maxDiscount: 0 };
/** Defaults only — the server's bill (checkout summary) is always the source of truth. */
export const DELIVERY_FEE = 40;
export const FREE_DELIVERY_AT = 999;
export const GST_RATE = 0.18;
export const WHATSAPP = '919560678708';
export const SUPPORT_EMAIL = 'support@hardvo.com';
