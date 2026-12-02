# hardvostore — API ↔ Database Mapping

> **Source:** the new Node backend in [`backend/`](backend/), built to the *HARDVO App Module Documentation* (49 Main App + 8 Delivery App modules).
> The existing HARDVO Admin CRM API source is still unavailable, so this file covers the **new** backend only.
> **No schema changes:** every endpoint only reads and writes rows in existing tables.
> R = read, W = insert/update, D = delete. Base path `/api/v1`.

## Main App

| Module(s) | Method & route | Reads | Writes |
|---|---|---|---|
| 1–3 Login, OTP, User Type | `POST /auth/login` | Employees (Phone, DepartmentType, Status), Customer (Mobile, Status) | Customer (new mobile only: FullName, Username, Mobile, Status, CreatedBy) |
| 4 Session | `POST /auth/refresh`, `GET /auth/me`, `POST /auth/logout` | Employees, Customer | — |
| 3a Role choice / registration | `GET /onboarding`, `POST /onboarding/partner` | Employees (Phone, DepartmentType, DepartmentName, Designation, Status, CreatedDate) | **Employees** (new row per Partner / AOA-RWA: DepartmentType `Partner`, Designation = role, Status 0 = awaiting CRM approval), Customer (FullName if empty) |
| 6, 8–11 Home | `GET /home`, `/home/banners`, `/home/offers` | WebsiteSliders, Category, Products, Brands, ProductVariants, Inventory, ProductReviews, ProductImages, Coupons, WebsiteLogos, EmployeeProductPrice* | — |
| 13 Categories | `GET /categories`, `/categories/:id`, `/brands` | Category, SubCategory, Brands, ProductCategories, Products | — |
| 14 Listing / 22–24 Search | `GET /products`, `/search`, `/search/filters`, `/search/suggest` | Products, Brands, ProductVariants, Inventory, ProductReviews, ProductImages, ProductTags, ProductCategories, Category, EmployeeProductPrice* | — |
| 15–16, 20–21 Details, Variants, Pricing | `GET /products/:idOrSlug` | Products, Brands, ProductImages, ProductVariants, ProductVariantImages, ProductAttributeValues, Attributes, ProductTags, ProductSEO, ProductCategories, Category, ProductReviews, Customer (reviewer first name), ProductWholesalePricing, Inventory, EmployeeProductPrice* | — |
| 17 Related | `GET /products/:id/related` | ProductCategories + listing tables | — |
| 18 Similar | `GET /products/:id/similar` | Products (BrandId, SubCategoryId) + listing tables | — |
| 25–27 Image search | `POST /search/image` | — (returns 501 until a provider is chosen) | — |
| 28–30 3D Store | `GET /store3d/sections`, `/store3d/sections/:key/products` | Category + listing tables | — |
| 31–34 Cart | `POST /cart/items`, `PATCH /cart/items/:id`, `DELETE /cart/items/:id`, `DELETE /cart` | Cart, Products, ProductVariants, Inventory, EmployeeProductPrice* | **Cart** (W/D), **UserCartTracking** (W) |
| 35–36 Validation, Total | `GET /cart`, `POST /cart/validate` | Cart, Products, ProductVariants, Inventory, Coupons, CouponUsage, CouponUsers, CouponProducts, CouponCategories, ProductCategories, Orders, Customer | — |
| 5, 37 Addresses | `GET/POST /addresses`, `PUT/DELETE /addresses/:id`, `POST /addresses/:id/default` | CustomerAddress | **CustomerAddress** (insert, update, soft delete `Status = 0`) |
| 38–40 Checkout | `POST /checkout/summary` | Cart, CustomerAddress, pricing, stock and coupon tables | — |
| 19, 38–41 Place order / Buy Now | `POST /orders` | as above | **Orders**, **OrderItems**, **OrderStatusHistory**, **ProductVariants** (Quantity −), **Inventory** (Sale row), **CouponUsage** (COD), **Cart** (D), **UserCartTracking** |
| 42 Payment verification | `POST /payments/razorpay/verify` | Orders | **Orders** (PaymentStatus, OrderStatus, TransactionId, RemainAmount), **OrderStatusHistory**, **CouponUsage** |
| 43 Payment failure | `POST /payments/failure`, `/payments/retry` | Orders, OrderItems | **FailedPayments**, **Orders** (PaymentStatus, TransactionId), **OrderStatusHistory** |
| 44–46 Orders | `GET /orders`, `/orders/:id` | Orders, OrderItems, Products, ProductVariants, CustomerAddress, OrderStatusHistory | — |
| 47 Tracking | `GET /orders/:id/tracking` | Orders, OrderStatusHistory | — |
| — Cancel | `POST /orders/:id/cancel` | Orders, OrderItems, Inventory, OrderStatusHistory | **Orders**, **ProductVariants** (Quantity +), **Inventory** (Sale Reversal), **OrderStatusHistory** |
| 48 Profile | `GET/PUT /profile` | Customer | **Customer** (FullName, Email, Alternatephone, Gender, DOB, ProfileImage, UpdatedDate/By) |
| 49 Partner info | `GET /profile/partner` | Employees (non-sensitive columns only) | — |

\* `EmployeeProductPrice` is read only when the request carries a partner token.

## Delivery App

| Module | Method & route | Reads | Writes |
|---|---|---|---|
| 1 Login | `POST /delivery/auth/login`, `/delivery/auth/refresh` | Employees | — |
| 2 Assigned orders | `GET /delivery/orders?scope=…`, `GET /delivery/orders/:id` | Orders, OrderItems, Products, ProductVariants, CustomerAddress, OrderStatusHistory, Inventory, Warehouses | — |
| 3 Accept | `POST /delivery/orders/:id/accept` | Orders, OrderStatusHistory | **OrderStatusHistory** (`Delivery Accepted`, `{"by": riderId}`) |
| 4 Pickup location | `GET /delivery/orders/:id/pickup` | Inventory (Sale rows), Warehouses | — |
| 5 Picked up | `POST /delivery/orders/:id/picked-up` | Orders, OrderStatusHistory | **OrderStatusHistory** (`Picked Up`) |
| 6 Out for delivery | `POST /delivery/orders/:id/out-for-delivery` | Orders, OrderStatusHistory | **Orders** (OrderStatus), **OrderStatusHistory** |
| 7 Confirmation | `POST /delivery/orders/:id/confirm` | Orders, OrderStatusHistory | **OrderStatusHistory** (`Delivery Confirmed`, proof JSON). Photo files go to `uploads/delivery/` |
| 8 Complete | `POST /delivery/orders/:id/complete` | Orders, OrderStatusHistory | **Orders** (OrderStatus, PaymentStatus/RemainAmount for COD), **OrderStatusHistory** |

## Background job

| Job | Every | Reads | Writes |
|---|---|---|---|
| Expire unpaid online orders (30 min) | 5 min | Orders, Razorpay API | **Orders**, **ProductVariants**, **Inventory**, **OrderStatusHistory** (or marks the order paid if Razorpay shows a captured payment) |

## Tables not used by the new backend

`Users` (Admin CRM staff), `BulkCart`, `RecentlyViewedProducts`, `OrderReturns`, `OrderReplacements`, `EmployeeWallet`, `CouponVendors`, `Warehouses` (write side), `WebsiteLogos` (write side). The module documentation doesn't call for any of these. Returns and replacements stay in the Admin CRM.

## Values written into text columns (aligned with the live data on 2026-11-17)

| Column | Live values found | Values the app writes |
|---|---|---|
| `Orders.OrderStatus` | Delivered, Pending, Cancelled, Returned, Partially Returned; website: Order Placed, Confirmed, Out For Delivery | Pending (unpaid online), Order Placed, Out For Delivery, Delivered, Cancelled |
| `Orders.PaymentStatus` | Paid, Unpaid, Partial paid, Pending, Cancelled | Pending, Unpaid (cash), Paid, Cancelled. **New:** Failed, Refund Pending |
| `Orders.PaymentMethod` | UPI, Cash | Cash; Online → UPI / Card / Net Banking / Wallet after Razorpay confirms |
| `Orders.OrderByType` + `CustomerId` | Customer → Customer.Id; Employee → Employees.Id | same convention |
| `Orders.OrderType` / `OrderNumber` / `CreatedBy` | Offline, Online (Website) / ORD…, HVO… / Admin, `Online \| <id>` | Online (App) / HVO + 18 digits / `App \| <id>` |
| `Orders.OrderById` | website: = CustomerId; offline: 0 | = owner id |
| `Inventory.TransactionType` / `Remark` | IN, OUT / "Offline Sale (OfflineOrderId: …)" | OUT, IN / "App Sale (OrderNumber: …)", "App Sale Reversal (…)" |
| `UserCartTracking.CartStatus` | In Cart, Removed | In Cart, Removed. **New:** Ordered |
| `OrderStatusHistory.Status` | as OrderStatus | plus history-only rows: Delivery Accepted, Picked Up, Delivery Confirmed, Payment Failed, Stock Released |

`Processing` and `At Warehouse` are understood by the app's tracking but appear nowhere in the live data. If the Admin CRM uses other words for these steps, update `backend/src/config/constants.ts`. The Admin CRM should also be checked to make sure it lists `Online (App)` orders and handles `Failed` / `Refund Pending`.
