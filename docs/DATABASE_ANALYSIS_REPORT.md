# hardvostore — Database Analysis Report

> **Inputs analysed**
> 1. `INFORMATION_SCHEMA.COLUMNS` export: 434 rows, 40 tables, schema `dbo`.
> 2. Key-constraint export (`keys.csv`): 57 rows, made up of 40 PRIMARY KEY, 11 FOREIGN KEY and 6 UNIQUE.
> 3. The permission check (R0 of the extraction script): the login has database `SELECT` and **does not have `VIEW DEFINITION`**. SQL Server 2022 Express.
>
> **Not yet available:** FK target tables and ON DELETE/UPDATE rules, non-constraint indexes, check constraints, identity flags, decimal precision/scale, row counts, view/procedure/function definitions, and backend source code.
>
> No write statements were executed. No credentials, connection strings or customer records appear in these documents.

Related documents: [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) · [DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md) · [API_DATABASE_MAPPING.md](API_DATABASE_MAPPING.md)

---

## 1. Table count check (requirement 11)

| Expected | Found | Result |
|---|---|---|
| 39 tables | **40 tables** in `dbo` | ⚠ **One more than expected.** Each of the 40 objects has a PRIMARY KEY, and views can't have one, so all 40 are base tables. Either the "39" figure is out of date or one table was added later. Confirm which table is unexpected. |

The 40 tables are: Attributes, Brands, BulkCart, Cart, Category, CouponCategories, CouponProducts, Coupons, CouponUsage, CouponUsers, CouponVendors, Customer, CustomerAddress, EmployeeProductPrice, Employees, EmployeeWallet, FailedPayments, Inventory, OrderItems, OrderReplacements, OrderReturns, Orders, OrderStatusHistory, ProductAttributeValues, ProductCategories, ProductImages, ProductReviews, Products, ProductSEO, ProductTags, ProductVariantImages, ProductVariants, ProductWholesalePricing, RecentlyViewedProducts, SubCategory, UserCartTracking, Users, Warehouses, WebsiteLogos, WebsiteSliders.

**Tables named in the original brief:**

| Name in brief | Found? |
|---|---|
| Users, Customer, Products, ProductVariants, Cart, Orders, OrderItems, Employees | ✅ |
| **Payments** | ❌ **Not present.** Payment data lives on `Orders` (`PaymentMethod`, `PaymentStatus`, `TransactionId`, `RemainAmount`) and in `FailedPayments`. Either no `Payments` table exists or this login can't see it. |

---

## 2. Findings

### 2.1 Data-integrity risks

| # | Finding | Where | Impact |
|---|---|---|---|
| F0 | **The order, payment and coupon core has no foreign keys.** Only 11 FKs exist, all on catalogue, cart, review, browsing and inventory tables. 27 of the 40 tables have no FK in either direction. | `Orders`, `OrderItems`, `OrderStatusHistory`, `OrderReturns`, `OrderReplacements`, `FailedPayments`, every `Coupon*` table, `CustomerAddress`, `ProductVariants.ProductId`, `Products.BrandId`, the `Employee*` tables | Orphaned rows are possible: order items without an order, orders pointing to deleted customers or addresses, variants without a product. Integrity depends entirely on backend code. An orphan-count check (read-only `LEFT JOIN … IS NULL`) would show whether this has already happened. |
| F0a | **Duplicate unique constraint.** | `Customer.Username` has two UNIQUE constraints | Redundant. It costs an extra index on every insert or update. |
| F0b | **Business identifiers that aren't unique.** | `Orders.OrderNumber`, `Products.SKU`, `Products.ProductSlug`, `Category.CategorySlug`, `Brands.BrandSlug`, `Customer.Mobile`, `Customer.Email` | Duplicate order numbers, SKUs or slugs are possible. Lookup by customer mobile (as the app's phone login does) could match more than one customer. A filtered unique index could still exist (check with Q5). |
| F1 | **Category references are stored as text.** | `Products.CategoryId` nvarchar(MAX), `Products.SubCategoryId` nvarchar(500), `Brands.SubCategoryId` nvarchar(MAX) | Can't be a foreign key. It's probably a comma-separated list. It also duplicates the `ProductCategories` junction table, so the two sources can drift apart. |
| F2 | **Two sources of stock.** | `ProductVariants.Quantity` vs `Inventory.BalanceQty` | Which one is authoritative is unknown. |
| F3 | **Many price sources.** | `Products` (Cost/Sale/Offer/Market/Employee/Partner price), `ProductVariants` (Price/OfferPrice/EmployeePrice), `EmployeeProductPrice`, `ProductWholesalePricing`, `Inventory` (Unit\*Price) | The precedence rules live in application code. They need to be confirmed from the backend. |
| F4 | **Three cart tables.** | `Cart` (UserId), `BulkCart` (Mobile), `UserCartTracking` (CustomerId/GuestId) | It's unclear which one is the live cart and which are analytics or abandonment tracking. |
| F5 | **Ambiguous user references.** | `Cart.UserId`, `CouponUsers.UserId`, `CouponUsage.UserId` | Could point to `Users` (looks like admin/staff, since it has `Role` and lockout columns) or to `Customer` (shoppers). |
| F6 | **Polymorphic reference.** | `Orders.OrderById` + `Orders.OrderByType` | The target table depends on a text value, so it can't be enforced by a foreign key. |
| F7 | **References with no target table.** | `CouponVendors.VendorId`, `Orders.OfflineOrderId` | There's no `Vendors` or offline-orders table among the 40 objects. |
| F8 | **Parent links are nullable as well as unenforced.** | `OrderItems.OrderId`, `OrderStatusHistory.OrderId`, `CustomerAddress.CustomerId`, `ProductVariants.ProductId`, `ProductCategories.*`, `Coupon*.CouponId` | A row can have no parent at all. Together with F0, nothing at the database level stops it. |
| F9 | **Text-based links with different lengths.** | `FailedPayments.OrderNumber` nvarchar(50) vs `Orders.OrderNumber` nvarchar(100); `Inventory.UpdatedById` nvarchar(100) | |
| F10 | **Duplicated values.** | `Orders.CouponCode` + `CouponId`; `CouponUsage.CouponCode`; `Products.Tags` vs `ProductTags`; `Products.MainImage` vs `ProductImages.IsDefault` | The copies can diverge. |

### 2.2 Type & convention inconsistencies

| # | Finding | Examples |
|---|---|---|
| T1 | Coordinates are stored as text. | `CustomerAddress.Latitude/Longitude` nvarchar(100), `UserCartTracking.Latitude/Longitude` nvarchar(50) |
| T2 | `datetime` and `datetime2` are mixed. | `FailedPayments.CreatedAt` and `UserCartTracking.AddedAt` use `datetime2`. Everything else uses `datetime`. |
| T3 | The `Status` column means different things. | `bit` in catalogue and identity tables; `nvarchar` in `OrderReturns`, `OrderReplacements`, `OrderStatusHistory`; `Orders.OrderStatus` nvarchar(100) |
| T4 | Audit columns are inconsistent. | `CreatedBy` is nvarchar(100), nvarchar(200), nvarchar(250) or varchar(255) depending on the table. Some tables use `CreatedOn` or `CreatedAt` instead of `CreatedDate`. |
| T5 | Column naming is inconsistent. | `commission`, `productWeight`, `specialnoteseller`, `Hoverimage`, `Alternatephone`, `SubcategoryImage` |
| T6 | Key column naming differs. | `WebsiteLogos.LogoId` and `WebsiteSliders.SliderId` vs `Id` elsewhere |
| T7 | Password hashes use different types. | nvarchar(MAX) in `Customer`/`Users`, varchar(255) in `Employees` |
| T8 | Product requirements are loose. | `Products.ProductName`, `SalePrice` and `SKU` are all nullable. |

### 2.3 Sensitive data inventory (requirement 18)

Only column names are listed here, never values. Access to these columns should be restricted in the API layer.

| Category | Columns |
|---|---|
| Credentials | `Customer.PasswordHash`, `Users.PasswordHash`, `Employees.PasswordHash` |
| Government IDs | `Employees.AadharNumber`, `Employees.PanNumber` |
| Payroll | `Employees.Salary` |
| Personal / contact | `Customer` (Email, Mobile, Alternatephone, DOB, Gender), `CustomerAddress` (address, Mobile, lat/long), `Employees` (DOB, Phone, address, emergency contact), `Users` (Email, Mobile), `Warehouses.Phone`, `BulkCart.Mobile` |
| Tracking | `UserCartTracking` (IPAddress, lat/long, City, State, Country) |
| Financial | `Customer.WalletBalance`, `EmployeeWallet.*`, `Orders.TransactionId`, `FailedPayments` (TransactionId, GatewayOrderId) |

### 2.4 Gaps against the mobile app's data model

These come from comparing with `src/data.ts` and `src/store.tsx` mock types. See [API_DATABASE_MAPPING.md](API_DATABASE_MAPPING.md) §3.

- **Partner pricing per partner type** (plumber / carpenter / society / contractor): the database has one `Products.PartnerPrice` and no partner-type table.
- **Partner profile** (business name, GSTIN, service area): no matching columns anywhere.
- **Address pincode**: `CustomerAddress` has no pincode or zip column.

---

## 3. Tables without PK / FK (requirement 12) ✅

- **Without a primary key:** none. All 40 have a single-column `int` PK.
- **With no FK in either direction:** 27 tables. The full list is in [DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md) §4.2.

## 4. Composite keys (requirement 13) ✅

**None.** All 57 key rows have `KeyPosition = 1`, so every PK, FK and UNIQUE constraint is single-column. Junction tables (`ProductCategories`, `CouponCategories`, `CouponProducts`, `CouponUsers`, `CouponVendors`) use a surrogate `Id` with **no** composite unique constraint on their pair columns, so duplicate pairs are allowed.

## 5. Stored procedures, views, functions (requirement 15)

**Not accessible.** They weren't in the export, and the login lacks `VIEW DEFINITION`, so their definitions would come back `NULL` anyway.

---

## 6. Follow-up queries (read-only, `INFORMATION_SCHEMA` / catalog SELECTs only)

These use the same style as the queries you already ran. Save each result as CSV.

**Status:** Q1 isn't needed any more (the PKs show all 40 are tables). Q2 and Q3 are answered by `keys.csv`. **Still needed: Q4** (FK targets and rules), **Q5** (indexes and identity), **Q6** (decimal precision), **Q7** (routines and views), and Q8 (orphan counts, optional).

```sql
USE [hardvostore];

-- Q1. Tables vs views (settles 39 vs 40)
SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE
FROM INFORMATION_SCHEMA.TABLES ORDER BY TABLE_TYPE, TABLE_NAME;

-- Q2. All PK / UNIQUE / FK / CHECK constraints per table (tables with no PK or FK show up by absence)
SELECT tc.TABLE_NAME, tc.CONSTRAINT_TYPE, tc.CONSTRAINT_NAME
FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
ORDER BY tc.TABLE_NAME, tc.CONSTRAINT_TYPE;

-- Q3. Key columns in order (composite PK / UNIQUE / FK show multiple rows)
SELECT kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.COLUMN_NAME, kcu.ORDINAL_POSITION
FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
ORDER BY kcu.TABLE_NAME, kcu.CONSTRAINT_NAME, kcu.ORDINAL_POSITION;

-- Q4. Foreign keys: from column -> referenced column, with ON DELETE / ON UPDATE rules
SELECT fk.TABLE_NAME AS FromTable, fk.COLUMN_NAME AS FromColumn,
       pk.TABLE_NAME AS ToTable,   pk.COLUMN_NAME AS ToColumn,
       rc.CONSTRAINT_NAME, fk.ORDINAL_POSITION, rc.DELETE_RULE, rc.UPDATE_RULE
FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS rc
JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE fk ON fk.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE pk ON pk.CONSTRAINT_NAME = rc.UNIQUE_CONSTRAINT_NAME
                                          AND pk.ORDINAL_POSITION = fk.ORDINAL_POSITION
ORDER BY FromTable, rc.CONSTRAINT_NAME, fk.ORDINAL_POSITION;

-- Q5. Indexes (incl. non-constraint indexes) and identity columns
SELECT OBJECT_NAME(i.object_id) AS TableName, i.name AS IndexName, i.type_desc,
       i.is_primary_key, i.is_unique, c.name AS ColumnName, ic.key_ordinal, ic.is_included_column
FROM sys.indexes i
JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE OBJECTPROPERTY(i.object_id, 'IsUserTable') = 1
ORDER BY TableName, IndexName, ic.key_ordinal;

SELECT OBJECT_NAME(object_id) AS TableName, name AS ColumnName, seed_value, increment_value
FROM sys.identity_columns ORDER BY TableName;

-- Q6. Decimal precision / scale
SELECT TABLE_NAME, COLUMN_NAME, NUMERIC_PRECISION, NUMERIC_SCALE
FROM INFORMATION_SCHEMA.COLUMNS WHERE DATA_TYPE = 'decimal' ORDER BY TABLE_NAME, ORDINAL_POSITION;

-- Q7. Routines & views that are visible (definitions will be NULL without VIEW DEFINITION)
SELECT ROUTINE_TYPE, ROUTINE_NAME FROM INFORMATION_SCHEMA.ROUTINES ORDER BY 1, 2;
SELECT TABLE_NAME FROM INFORMATION_SCHEMA.VIEWS ORDER BY 1;

-- Q8 (optional). Orphan counts on unenforced links. Returns counts only, no customer data.
SELECT 'OrderItems.OrderId' AS link, COUNT(*) AS orphans FROM OrderItems x LEFT JOIN Orders p ON p.Id = x.OrderId WHERE x.OrderId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'Orders.CustomerId', COUNT(*) FROM Orders x LEFT JOIN Customer p ON p.Id = x.CustomerId WHERE x.CustomerId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'Orders.AddressId', COUNT(*) FROM Orders x LEFT JOIN CustomerAddress p ON p.Id = x.AddressId WHERE x.AddressId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'CustomerAddress.CustomerId', COUNT(*) FROM CustomerAddress x LEFT JOIN Customer p ON p.Id = x.CustomerId WHERE x.CustomerId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'ProductVariants.ProductId', COUNT(*) FROM ProductVariants x LEFT JOIN Products p ON p.Id = x.ProductId WHERE x.ProductId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'Products.BrandId', COUNT(*) FROM Products x LEFT JOIN Brands p ON p.Id = x.BrandId WHERE x.BrandId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'Cart.UserId->Customer', COUNT(*) FROM Cart x LEFT JOIN Customer p ON p.Id = x.UserId WHERE x.UserId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'Cart.UserId->Users', COUNT(*) FROM Cart x LEFT JOIN Users p ON p.Id = x.UserId WHERE x.UserId IS NOT NULL AND p.Id IS NULL
UNION ALL SELECT 'Orders.OrderNumber duplicates', COUNT(*) - COUNT(DISTINCT OrderNumber) FROM Orders WHERE OrderNumber IS NOT NULL;
-- The two Cart.UserId rows help resolve the Users-vs-Customer ambiguity: the target is likely the one with ~0 orphans.
```

---

## 7. Open items (requirement 20)

### 7.1 Missing permissions

| Permission | Effect | Resolution |
|---|---|---|
| `VIEW DEFINITION` (database) | View, procedure, function and trigger definitions can't be read. Procedures may not appear at all unless the login has `EXECUTE` on them. | A DBA grants `VIEW DEFINITION` (read-only), or someone who already has it runs Q7 and the original extraction script. **This is your decision, and I haven't requested it.** |

### 7.2 Inaccessible / not-yet-exported objects

- ~~PK, unique and FK constraint columns~~ ✅ received (`keys.csv`)
- FK **target tables/columns** and ON DELETE/UPDATE rules (Q4)
- Check constraints (`INFORMATION_SCHEMA.CHECK_CONSTRAINTS`)
- Non-constraint indexes and identity columns (Q5)
- Decimal precision and scale for every `decimal` column (Q6)
- Views, stored procedures, functions and triggers (Q7, plus the permission above)
- Whether a `Payments`, `Vendors` or offline-orders table exists but is hidden from this login
- HARDVO Admin CRM API source code

### 7.3 Unresolved relationships

- `Cart.UserId`, `CouponUsers.UserId`, `CouponUsage.UserId`: do they point to `Users` or `Customer`?
- `Orders.OrderById` / `OrderByType`: what values are allowed, and which table each points to
- `Orders.OfflineOrderId`: what it references
- `CouponVendors.VendorId`: no vendor table visible
- `Products.CategoryId`, `Products.SubCategoryId`, `Brands.SubCategoryId`: the text format (list separator), and how they relate to `ProductCategories`
- `Inventory.UpdatedById`: whether it points to `Users` or `Employees`
- `BulkCart.Mobile`: whether it links to `Customer.Mobile`
- The targets of the 11 enforced FKs, which are inferred from constraint names until Q4 confirms them
- Every "⚠ Unenforced" relationship in [DATABASE_RELATIONSHIPS.md](DATABASE_RELATIONSHIPS.md) §5. No constraint exists, so only backend code or Q8 orphan counts can confirm them.

### 7.4 Areas requiring manual verification

1. Which table is the 40th, beyond the 39 you expected
2. Which stock source is authoritative (F2) and how price precedence works (F3)
3. Which cart table the mobile app should use (F4)
4. What `Users`, `Customer` and `Employees` each represent, and where app "partners" are stored
5. Allowed values of `Orders.OrderStatus`, `PaymentStatus`, `OrderType`, `OrderByType`, `Coupons.DiscountType`, `Inventory.TransactionType`, `OrderReturns.ReturnType/Status` (needs `INFORMATION_SCHEMA.CHECK_CONSTRAINTS` or the backend code)
6. Whether `ProductSEO` is 1:1 with `Products`. There's no unique constraint, so only a filtered index (Q5) or app logic could enforce it.
7. Whether the two duplicate `Customer.Username` unique constraints are intentional. Dropping one would be a schema change, which needs your approval.
8. Whether existing data already has orphans or duplicate order numbers (Q8)
9. Every API endpoint mapping (pending the backend repo)

---

*No code, schema or data was changed during this analysis.*
