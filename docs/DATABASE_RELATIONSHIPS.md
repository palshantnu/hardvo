# hardvostore — Relationships

> **Sources:** a column export (`INFORMATION_SCHEMA.COLUMNS`) and a key-constraint export (`keys.csv`, 57 rows).
> Columns are in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
>
> **What's verified:** which columns carry PRIMARY KEY, FOREIGN KEY and UNIQUE constraints.
> **What isn't:** the key export lists each FK's *column* but not its *referenced table/column*. The targets below come from the constraint name (`FK_Cart_Product` → Products) plus the column name. Query Q4 in the analysis report confirms targets and ON DELETE/UPDATE rules.

## Legend

| Label | Meaning |
|---|---|
| ✅ **Enforced** | A FOREIGN KEY constraint exists on the column (verified). The target is inferred from the constraint name. |
| ⚠ **Unenforced** | The column name implies a link, but **no FK constraint exists** (verified absence). Integrity depends entirely on application code. |
| ❓ **Ambiguous** | Unenforced, and the name fits more than one table. |
| ✖ **Type mismatch** | Unenforced, and the type differs from the target `Id` (`int`). This can't be an FK as designed. |
| ∅ **No target** | Unenforced, and no matching table exists among the 40 tables. |
| ≈ **Value match** | Linked by a business value (code or number), not by `Id`. |

---

## 1. Enforced foreign keys (11)

| # | Constraint | From column | → Inferred target | Nullable? |
|---|---|---|---|---|
| 1 | `FK_Brands_Category` | `Brands.CategoryId` | `Category.Id` | NOT NULL |
| 2 | `FK_SubCategory_Category` | `SubCategory.CategoryId` | `Category.Id` | NOT NULL |
| 3 | `FK_BulkCart_Product` | `BulkCart.ProductId` | `Products.Id` | NOT NULL |
| 4 | `FK_Cart_Product` | `Cart.ProductId` | `Products.Id` | NOT NULL |
| 5 | `FK_Cart_ProductVariant` | `Cart.ProductVariantId` | `ProductVariants.Id` | nullable |
| 6 | `FK_ProductReviews_Product` | `ProductReviews.ProductId` | `Products.Id` | NOT NULL |
| 7 | `FK_ProductReviews_Customer` | `ProductReviews.CustomerId` | `Customer.Id` | NOT NULL |
| 8 | `FK_ProductVariantImages_ProductVariants` | `ProductVariantImages.VariantId` | `ProductVariants.Id` | nullable |
| 9 | `FK_Recent_Product` | `RecentlyViewedProducts.ProductId` | `Products.Id` | NOT NULL |
| 10 | `FK_Recent_Customer` | `RecentlyViewedProducts.CustomerId` | `Customer.Id` | nullable (guests use `CookieId`) |
| 11 | `FK_Inventory_Warehouses` | `Inventory.WarehouseId` | `Warehouses.Id` | nullable |

**Tables referenced by an enforced FK:** `Category` (2), `Products` (4), `ProductVariants` (2), `Customer` (2), `Warehouses` (1).

## 2. Composite keys

**None.** Every PRIMARY KEY, FOREIGN KEY and UNIQUE constraint has exactly one column (`KeyPosition` = 1 on all 57 rows). Every table uses a single `int` surrogate key.

## 3. Unique constraints (6)

| Table | Column | Constraint | Note |
|---|---|---|---|
| `Coupons` | `CouponCode` | `UQ__Coupons__D3490800DBE8B61B` | |
| `Customer` | `Username` | `UQ__Customer__536C85E439A5B82C` | ⚠ **Duplicate.** Two unique constraints on the same column. |
| `Customer` | `Username` | `UQ__Customer__536C85E4E92BAAD2` | ⚠ **Duplicate.** |
| `Employees` | `EmployeeCode` | `UQ__Employee__1F642548E4F7AD6F` | |
| `Users` | `Username` | `UQ__Users__536C85E4EE7518E0` | |
| `WebsiteLogos` | `LogoType` | `UQ_WebsiteLogos_LogoType` | Allows only one logo per type. |

**Not unique (verified absence):** `Customer.Mobile`, `Customer.Email`, `Users.Email`, `Users.Mobile`, `Employees.Phone`, `Employees.Email`, `Orders.OrderNumber`, `Products.SKU`, `Products.ProductSlug`, `Category.CategorySlug`, `Brands.BrandSlug`, `ProductVariants.SKU`. A filtered unique *index* (not a constraint) could still exist on some of these; Q5 would show it.

---

## 4. Tables without primary keys / foreign keys

### 4.1 Tables without a primary key

**None.** All 40 tables have a single-column PK.

### 4.2 Tables with no foreign key in either direction (27)

These tables have no FK constraint going out and no enforced FK pointing in. Every link they have is application-enforced only.

| Area | Tables |
|---|---|
| Orders & payments | `Orders`, `OrderItems`, `OrderStatusHistory`, `OrderReturns`, `OrderReplacements`, `FailedPayments` |
| Coupons | `Coupons`, `CouponCategories`, `CouponProducts`, `CouponUsers`, `CouponVendors`, `CouponUsage` |
| Catalogue | `Attributes`, `ProductAttributeValues`, `ProductCategories`, `ProductImages`, `ProductSEO`, `ProductTags`, `ProductWholesalePricing` |
| Customers & staff | `CustomerAddress`, `Users`, `Employees`, `EmployeeProductPrice`, `EmployeeWallet` |
| Tracking | `UserCartTracking` |
| Website | `WebsiteLogos`, `WebsiteSliders` |

### 4.3 Tables with incoming FKs only (no outgoing)

`Category`, `Products`, `ProductVariants`, `Customer`, `Warehouses`.

> ⚠ `ProductVariants.ProductId` has **no FK**, so variants aren't tied to products at the database level.
> ⚠ `Products.BrandId` has **no FK**.

### 4.4 Tables with outgoing FKs (8)

`Brands`, `SubCategory`, `BulkCart`, `Cart`, `ProductReviews`, `ProductVariantImages`, `RecentlyViewedProducts`, `Inventory`.

---

## 5. Unenforced relationships (implied by column names, no FK constraint)

These are **unverified**: no constraint backs them. Absence of the FK is verified; the meaning comes only from the name.

### 5.1 Catalogue

| From | → Implied target | Label | Notes |
|---|---|---|---|
| `Products.BrandId` | `Brands.Id` | ⚠ Unenforced | |
| `Products.CategoryId` (nvarchar(MAX)) | `Category.Id` | ✖ Type mismatch | Probably a list stored as text. Overlaps with `ProductCategories`. |
| `Products.SubCategoryId` (nvarchar(500)) | `SubCategory.Id` | ✖ Type mismatch | |
| `Brands.SubCategoryId` (nvarchar(MAX)) | `SubCategory.Id` | ✖ Type mismatch | |
| `ProductVariants.ProductId` | `Products.Id` | ⚠ Unenforced | |
| `ProductCategories.ProductId` / `CategoryId` | `Products.Id` / `Category.Id` | ⚠ Unenforced | Junction table with no UNIQUE(ProductId, CategoryId), so duplicate pairs are allowed. |
| `ProductImages.ProductId` | `Products.Id` | ⚠ Unenforced | |
| `ProductAttributeValues.ProductId` / `AttributeId` | `Products.Id` / `Attributes.Id` | ⚠ Unenforced | |
| `ProductTags.ProductId` | `Products.Id` | ⚠ Unenforced | `Products.Tags` also stores tags. |
| `ProductSEO.ProductId` | `Products.Id` | ⚠ Unenforced | No unique constraint, so it isn't enforced 1:1. |
| `ProductWholesalePricing.ProductId` | `Products.Id` | ⚠ Unenforced | |

### 5.2 Customers, cart & browsing

| From | → Implied target | Label | Notes |
|---|---|---|---|
| `CustomerAddress.CustomerId` | `Customer.Id` | ⚠ Unenforced | |
| `Cart.UserId` | `Users.Id` or `Customer.Id` | ❓ Ambiguous | Cart's product links are enforced but its owner link isn't. |
| `BulkCart.Mobile` | `Customer.Mobile` | ≈ Value match | `Customer.Mobile` isn't unique. |
| `UserCartTracking.CustomerId` / `ProductId` / `VariantId` | `Customer` / `Products` / `ProductVariants` | ⚠ Unenforced | |

### 5.3 Orders, returns & payments

| From | → Implied target | Label | Notes |
|---|---|---|---|
| `Orders.CustomerId` | `Customer.Id` | ⚠ Unenforced | |
| `Orders.AddressId` | `CustomerAddress.Id` | ⚠ Unenforced | |
| `Orders.CouponId` | `Coupons.Id` | ⚠ Unenforced | `CouponCode` is also copied onto the order. |
| `Orders.OrderById` + `OrderByType` | `Customer` / `Employees` / `Users`? | ❓ Ambiguous (polymorphic) | |
| `Orders.OfflineOrderId` | ? | ∅ No target | |
| `OrderItems.OrderId` / `ProductId` / `VariantId` | `Orders` / `Products` / `ProductVariants` | ⚠ Unenforced | `OrderId` is nullable too. |
| `OrderStatusHistory.OrderId` | `Orders.Id` | ⚠ Unenforced | |
| `OrderReturns.OrderId` / `OrderItemId` / `ProductId` / `VariantId` / `AdjustedOrderId` | `Orders` / `OrderItems` / `Products` / `ProductVariants` / `Orders` | ⚠ Unenforced | |
| `OrderReplacements.ReturnId` / `OrderId` / `OldOrderItemId` | `OrderReturns` / `Orders` / `OrderItems` | ⚠ Unenforced | |
| `OrderReplacements.Old/NewProductId`, `Old/NewVariantId` | `Products` / `ProductVariants` | ⚠ Unenforced | |
| `FailedPayments.CustomerId` / `ProductId` / `VariantId` | `Customer` / `Products` / `ProductVariants` | ⚠ Unenforced | |
| `FailedPayments.OrderNumber` (nvarchar(50)) | `Orders.OrderNumber` (nvarchar(100), not unique) | ≈ Value match | |

> **There's no `Payments` table** among the 40 tables. Payment data is on `Orders` (`PaymentMethod`, `PaymentStatus`, `TransactionId`, `RemainAmount`) and in `FailedPayments`.

### 5.4 Coupons

| From | → Implied target | Label |
|---|---|---|
| `CouponCategories.CouponId` / `CategoryId` | `Coupons` / `Category` | ⚠ Unenforced |
| `CouponProducts.CouponId` / `ProductId` | `Coupons` / `Products` | ⚠ Unenforced |
| `CouponUsers.CouponId` | `Coupons` | ⚠ Unenforced |
| `CouponUsers.UserId`, `CouponUsage.UserId` | `Users` or `Customer` | ❓ Ambiguous |
| `CouponVendors.CouponId` | `Coupons` | ⚠ Unenforced |
| `CouponVendors.VendorId` | ? | ∅ No target (no `Vendors` table) |
| `CouponUsage.CouponId` / `OrderId` | `Coupons` / `Orders` | ⚠ Unenforced |
| `CouponUsage.CouponCode` | `Coupons.CouponCode` (UNIQUE) | ≈ Value match (a valid target, since the code is unique) |

### 5.5 Employees & inventory

| From | → Implied target | Label |
|---|---|---|
| `EmployeeProductPrice.EmployeeId` / `ProductId` / `VariantId` | `Employees` / `Products` / `ProductVariants` | ⚠ Unenforced |
| `EmployeeWallet.EmployeeId` / `ProductId` / `OrderId` | `Employees` / `Products` / `Orders` | ⚠ Unenforced |
| `Inventory.ProductId` / `VariantId` | `Products` / `ProductVariants` | ⚠ Unenforced (only `WarehouseId` is enforced) |
| `Inventory.UpdatedById` (nvarchar(100)) | `Users` or `Employees` | ✖ Type mismatch + ❓ Ambiguous |

---

## 6. Entity overview

```
Legend:  ══>  enforced FK (verified column, target inferred from constraint name)
         -->  unenforced, implied by column name only

Brands ══> Category <══ SubCategory
Products --> Brands
Products ..> Category / SubCategory   (text columns, type mismatch)
ProductCategories --> Products, Category

Cart ══> Products            Cart ══> ProductVariants        Cart --> Users|Customer ?
BulkCart ══> Products
ProductReviews ══> Products  ProductReviews ══> Customer
RecentlyViewedProducts ══> Products, Customer
ProductVariantImages ══> ProductVariants
ProductVariants --> Products
Inventory ══> Warehouses     Inventory --> Products, ProductVariants

Orders --> Customer, CustomerAddress, Coupons
OrderItems --> Orders, Products, ProductVariants
OrderStatusHistory --> Orders
OrderReturns --> Orders, OrderItems     OrderReplacements --> OrderReturns, Orders, OrderItems
CouponUsage --> Coupons, Orders, Users|Customer ?
Coupon{Categories,Products,Users,Vendors} --> Coupons (+ Category / Products / ? / Vendors ∅)
EmployeeProductPrice, EmployeeWallet --> Employees
CustomerAddress --> Customer
```

**In short:** the database enforces catalogue-to-cart, review and browsing links. It does **not** enforce any order, payment, coupon, address, employee or variant-to-product link.
