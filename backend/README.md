# HARDVO Backend

Node.js (Express 5 + TypeScript) REST API for the **HARDVO Main App** (49 modules) and the **HARDVO Delivery App** (8 modules), built on the existing `hardvostore` SQL Server database.

**The database schema is not changed.** No table, column, key or index is created, altered or dropped. The API only reads and writes rows in the existing tables. See [`../API_DATABASE_MAPPING.md`](../API_DATABASE_MAPPING.md) for each endpoint and the tables it touches.

## Quick start

```bash
cd backend
npm install
cp .env.example .env      # fill in DB, JWT, Firebase, Razorpay, OTP secrets
npm run dev               # http://localhost:4000  (GET /health checks the DB connection)
```

| Script | What it does |
|---|---|
| `npm run dev` | Run with auto-reload (tsx). Listens on `HOST` (default `127.0.0.1`; set `0.0.0.0` to allow a phone on your Wi-Fi) |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm run typecheck` | TypeScript check only |
| `npm run postman` | Regenerate `postman/HARDVO.postman_collection.json` |

Docker: `docker build -t hardvo-backend . && docker run --env-file .env -p 4000:4000 hardvo-backend`

## Custom Python photo search

`POST /search/image` forwards the uploaded photo to the FastAPI service in [`python_vision/`](python_vision/). The service uses the open source BLIP image-captioning model on CPU and returns a short caption; the Node API uses that caption with the existing product text search. No OpenAI key is needed. The model downloads on first startup and stays loaded for later requests.

Install and start the vision service from `backend/python_vision`:

```bash
python -m venv .venv
# Activate .venv, then:
pip install -r requirements.txt
set HARDVO_VISION_TOKEN=replace-with-a-random-secret-of-at-least-24-characters
uvicorn app:app --host 127.0.0.1 --port 8001
```

On macOS/Linux, use `export HARDVO_VISION_TOKEN=...` instead of `set`. Set the same secret in the Node backend's `PYTHON_VISION_TOKEN`, and set `PYTHON_VISION_URL` to the private URL reachable by the Node service. Keep the Python port private. Since production currently runs Node under Plesk/iisnode, deploy this Python ASGI service on a host/runtime that can keep it running and allow the Node backend to reach it. Photo search remains unavailable until both settings are configured.

## Configuration you must provide

| Item | Why |
|---|---|
| **DB login with write access** | The analysis login only had `SELECT`. The app needs `SELECT` on catalogue tables, plus `INSERT/UPDATE` on `Customer`, `CustomerAddress`, `Cart`, `UserCartTracking`, `Orders`, `OrderItems`, `OrderStatusHistory`, `CouponUsage`, `FailedPayments`, `Inventory`, `ProductVariants`, and `DELETE` on `Cart`. |
| **Firebase service account** | Verifies the phone-OTP ID token from the app. Without it, login returns `501`. For local testing only, set `AUTH_DEV_BYPASS=true` to log in with `{"phone": "..."}`. This is ignored in production. |
| **Razorpay keys** | Enables online payment. Without them only Cash on Delivery is offered. |
| **Secrets** | `JWT_SECRET`, `JWT_REFRESH_SECRET`, `DELIVERY_OTP_SECRET` |

## API overview (`/api/v1`)

| Area | Endpoints | Auth |
|---|---|---|
| Auth (1–4) | `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`, `POST /auth/logout` | — / app |
| Home (5–12) | `GET /home`, `/home/banners`, `/home/offers` | optional |
| Catalog (13–21) | `GET /categories`, `/categories/:id`, `/brands`, `/products`, `/products/:idOrSlug`, `/products/:id/related`, `/products/:id/similar` | optional (partner token → partner price) |
| Search (22–27) | `GET /search`, `/search/filters`, `/search/suggest`, `POST /search/image` | optional |
| 3D Store (28–31) | `GET /store3d/sections`, `/store3d/sections/:key/products` (add to cart uses `/cart`) | optional |
| Cart (32–36) | `GET /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:cartId`, `DELETE /cart`, `POST /cart/validate` | app |
| Addresses (5, 37) | `GET/POST /addresses`, `PUT/DELETE /addresses/:id`, `POST /addresses/:id/default` | app |
| Checkout (19, 38–40) | `POST /checkout/summary`, `POST /orders` (`buyNow` for Buy Now) | app |
| Payment (41–43) | `POST /payments/razorpay/verify`, `/payments/failure`, `/payments/retry` | app |
| Orders (44–47) | `GET /orders`, `/orders/:id`, `/orders/:id/tracking`, `POST /orders/:id/cancel` | app |
| Profile (48–49) | `GET/PUT /profile`, `GET /profile/partner` | app |
| Delivery (1–8) | `POST /delivery/auth/login`, `GET /delivery/orders?scope=available\|assigned\|completed`, `GET /delivery/orders/:id`, `POST …/accept`, `GET …/pickup`, `POST …/picked-up`, `…/out-for-delivery`, `…/confirm` (multipart), `…/complete` | delivery |

Errors always look like `{ "error": { "code": "…", "message": "…", "details": … } }`.
Codes the app should handle: `UNAUTHORIZED` (log in again), `PRICE_CHANGED` / `CONFLICT` (re-show the summary), `NOT_CONFIGURED`.

## Business rules (the defaults that were agreed)

- **User type:** a verified mobile that matches an active `Employees` row with `DepartmentType = 'Partner'` is a **Partner**, and its `DepartmentName` (Plumber, Electrician, Carpenter, Painter, …) is the partner type. Everyone else is a **Customer**. Partners also get a `Customer` row (with `Username` = mobile, the live convention) for cart and addresses. A new mobile creates a `Customer` row.
- **Order ownership (verified in live data):** `Orders.CustomerId` holds a `Customer.Id` when `OrderByType = 'Customer'` and an `Employees.Id` when it's `'Employee'` (partner orders). Ids overlap between the two tables, so every order query filters on **both** columns. "My Orders" also shows the user's earlier website and CRM orders.
- **Customer price:** `OfferPrice` if it's above 0, otherwise `SalePrice` / `Price` (variant first). **MRP** is the variant `Price` or `Products.MarketPrice`.
- **Partner price:** `EmployeeProductPrice` (variant, then product), then `ProductVariants.EmployeePrice`, then `Products.PartnerPrice`, then `Products.EmployeePrice`, then the customer price. It is never higher than the customer price.
- **Stock:** variants use `ProductVariants.Quantity`. Products without variants use the latest `Inventory.BalanceQty` per warehouse. Products with no stock records at all are treated as available.
- **Placing an order:** the variant `Quantity` is reduced and an `Inventory` "Sale" row is written, in one transaction with the order. Cancelling, or an unpaid online order expiring after 30 minutes, reverses it.
- **Bill:** prices include GST, and `gstIncluded` is the tax portion. Delivery uses `DELIVERY_FEE` (defaults to ₹40) and is free from `FREE_DELIVERY_AT` (defaults to ₹999). Coupons apply every rule in the `Coupons` table plus the user, product and category restrictions.
- **Values written match the live CRM and website:**
  - App orders are typed `Online (App)`, with numbers `HVO` + 18 digits.
  - `OrderStatus`: `Order Placed` → `Confirmed` → (`Processing` → `At Warehouse`) → `Out For Delivery` → `Delivered`, or `Cancelled`. Unpaid online orders stay `Pending`.
  - Cash on delivery is `PaymentMethod = 'Cash'` with `PaymentStatus = 'Unpaid'`, which becomes `'Paid'` on delivery. Online orders store `UPI`, `Card` and so on once paid.
  - Stock ledger rows use `TransactionType` `OUT`/`IN`, with the remark `App Sale (OrderNumber: …)`.
  - Everything is in `src/config/constants.ts`.
- **Delivery:** riders are `Employees` with "deliver" in `DepartmentType`, `DepartmentName` or `Designation`. **None exist yet.** In-store (`Offline`) CRM orders are never offered to riders. Accept, pick-up and proof are recorded as `OrderStatusHistory` rows. The handover OTP is 4 digits derived from the order number (HMAC), and the customer sees it in order details once the order is picked up. Proof photos are saved to `uploads/delivery/` under random file names.
