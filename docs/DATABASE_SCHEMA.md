# hardvostore — Database Schema

> **Sources:**
> 1. A `INFORMATION_SCHEMA.COLUMNS` export: 434 columns.
> 2. A key-constraint export (`keys.csv`): 57 rows covering PRIMARY KEY, FOREIGN KEY and UNIQUE constraints.
>
> Database `hardvostore` on SQL Server 2022 Express, schema `dbo`.
>
> **Verified:** tables, columns, data types, nullability, defaults, primary keys, unique constraints, and *which columns* carry a foreign key.
> **Not yet verified:** foreign-key *target* tables and columns (the key export doesn't include them), ON DELETE/UPDATE rules, non-constraint indexes, identity flags, decimal precision/scale, check constraints, views, procedures and functions. See [DATABASE_ANALYSIS_REPORT.md](DATABASE_ANALYSIS_REPORT.md) §7.

## Summary

| Item | Value | Verified? |
|---|---|---|
| Schemas | `dbo` only | ✅ |
| Tables | **40** (the brief expected 39) | ✅ Every object has a PRIMARY KEY, so all 40 are base tables, not views. |
| Total columns | 434 | ✅ |
| Primary keys | 40 (one per table, all single-column) | ✅ |
| Composite PKs / FKs / unique keys | **None** (every `KeyPosition` = 1) | ✅ |
| Unique constraints | 6, on 5 tables (`Customer.Username` has two duplicate constraints) | ✅ |
| Foreign keys | 11, on 8 tables | ✅ column. ⚠ target inferred from the constraint name |
| Indexes (non-constraint) | — | ❌ not exported |
| Views / procedures / functions | — | ❌ not exported. The login also lacks `VIEW DEFINITION`. |

## How to read this document

- **Type:** `nvarchar(MAX)` means `CHARACTER_MAXIMUM_LENGTH = -1`. `decimal(p,s) ⚠` means a decimal whose precision and scale weren't in the export.
- **Null:** `✓` means nullable, and `NOT NULL` means required.
- **Default:** copied verbatim from `COLUMN_DEFAULT`.
- **Key:** **PK** is the primary key, **FK** a foreign-key constraint on that column (with its constraint name), and **UQ** a unique constraint.
- **🔒** marks a column holding credentials, personal data or payment references. Only column names are documented here, never values.

## Table index

| Group | Table | Columns | PK | Enforced FKs | Unique |
|---|---|---|---|---|---|
| Catalogue | [Category](#category) | 16 | `Id` | — | — |
| Catalogue | [SubCategory](#subcategory) | 15 | `Id` | `CategoryId` | — |
| Catalogue | [Brands](#brands) | 10 | `Id` | `CategoryId` | — |
| Catalogue | [Products](#products) | 43 | `Id` | — | — |
| Catalogue | [ProductVariants](#productvariants) | 12 | `Id` | — | — |
| Catalogue | [ProductCategories](#productcategories) | 3 | `Id` | — | — |
| Catalogue | [ProductImages](#productimages) | 6 | `Id` | — | — |
| Catalogue | [ProductVariantImages](#productvariantimages) | 3 | `Id` | `VariantId` | — |
| Catalogue | [Attributes](#attributes) | 2 | `Id` | — | — |
| Catalogue | [ProductAttributeValues](#productattributevalues) | 4 | `Id` | — | — |
| Catalogue | [ProductTags](#producttags) | 3 | `Id` | — | — |
| Catalogue | [ProductSEO](#productseo) | 5 | `Id` | — | — |
| Catalogue | [ProductWholesalePricing](#productwholesalepricing) | 5 | `Id` | — | — |
| Catalogue | [ProductReviews](#productreviews) | 8 | `Id` | `CustomerId`, `ProductId` | — |
| Customers & identity | [Customer](#customer) | 17 | `Id` | — | `Username`, `Username` |
| Customers & identity | [CustomerAddress](#customeraddress) | 17 | `Id` | — | — |
| Customers & identity | [Users](#users) | 14 | `Id` | — | `Username` |
| Customers & identity | [Employees](#employees) | 28 | `Id` | — | `EmployeeCode` |
| Cart & browsing | [Cart](#cart) | 7 | `Id` | `ProductId`, `ProductVariantId` | — |
| Cart & browsing | [BulkCart](#bulkcart) | 5 | `Id` | `ProductId` | — |
| Cart & browsing | [UserCartTracking](#usercarttracking) | 16 | `Id` | — | — |
| Cart & browsing | [RecentlyViewedProducts](#recentlyviewedproducts) | 5 | `Id` | `CustomerId`, `ProductId` | — |
| Orders, returns & payments | [Orders](#orders) | 29 | `Id` | — | — |
| Orders, returns & payments | [OrderItems](#orderitems) | 10 | `Id` | — | — |
| Orders, returns & payments | [OrderStatusHistory](#orderstatushistory) | 5 | `Id` | — | — |
| Orders, returns & payments | [OrderReturns](#orderreturns) | 14 | `Id` | — | — |
| Orders, returns & payments | [OrderReplacements](#orderreplacements) | 16 | `Id` | — | — |
| Orders, returns & payments | [FailedPayments](#failedpayments) | 13 | `Id` | — | — |
| Coupons | [Coupons](#coupons) | 21 | `Id` | — | `CouponCode` |
| Coupons | [CouponCategories](#couponcategories) | 3 | `Id` | — | — |
| Coupons | [CouponProducts](#couponproducts) | 3 | `Id` | — | — |
| Coupons | [CouponUsers](#couponusers) | 3 | `Id` | — | — |
| Coupons | [CouponVendors](#couponvendors) | 3 | `Id` | — | — |
| Coupons | [CouponUsage](#couponusage) | 7 | `Id` | — | — |
| Employees / partner pricing & wallet | [EmployeeProductPrice](#employeeproductprice) | 6 | `Id` | — | — |
| Employees / partner pricing & wallet | [EmployeeWallet](#employeewallet) | 10 | `Id` | — | — |
| Inventory & warehouses | [Inventory](#inventory) | 16 | `Id` | `WarehouseId` | — |
| Inventory & warehouses | [Warehouses](#warehouses) | 11 | `Id` | — | — |
| Website content | [WebsiteLogos](#websitelogos) | 9 | `LogoId` | — | `LogoType` |
| Website content | [WebsiteSliders](#websitesliders) | 11 | `SliderId` | — | — |

## Catalogue

### Category

`dbo.Category` · 16 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CategoryName` | nvarchar(200) | ✓ |  |  |  |
| 3 | `CategoryImage` | nvarchar(MAX) | ✓ |  |  |  |
| 4 | `Status` | bit | ✓ | `((1))` |  |  |
| 5 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 6 | `Hoverimage` | nvarchar(MAX) | ✓ |  |  |  |
| 7 | `CategorySlug` | nvarchar(250) | ✓ |  |  |  |
| 8 | `CategoryImageAltTitle` | nvarchar(255) | ✓ |  |  |  |
| 9 | `CategoryShortDescription` | nvarchar(500) | ✓ |  |  |  |
| 10 | `CategoryFullDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 11 | `CategorySearchKeywords` | nvarchar(500) | ✓ |  |  |  |
| 12 | `MetaTitle` | nvarchar(255) | ✓ |  |  |  |
| 13 | `MetaDescription` | nvarchar(500) | ✓ |  |  |  |
| 14 | `MetaKeywords` | nvarchar(500) | ✓ |  |  |  |
| 15 | `CategoryIcon` | nvarchar(255) | ✓ |  |  |  |
| 16 | `ShortName` | nvarchar(100) | ✓ |  |  |  |

### SubCategory

`dbo.SubCategory` · 15 columns · **PK:** `Id` ✅ · **Enforced FKs:** 1

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CategoryId` | int | NOT NULL |  | **FK** `FK_SubCategory_Category` |  |
| 3 | `SubCategoryName` | nvarchar(200) | ✓ |  |  |  |
| 4 | `SubcategoryImage` | nvarchar(MAX) | ✓ |  |  |  |
| 5 | `Hoverimage` | nvarchar(MAX) | ✓ |  |  |  |
| 6 | `Status` | bit | ✓ | `((1))` |  |  |
| 7 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 8 | `SubCategorySlug` | nvarchar(250) | ✓ |  |  |  |
| 9 | `SubCategoryImageAltTitle` | nvarchar(500) | ✓ |  |  |  |
| 10 | `SubCategoryShortDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 11 | `SubCategoryFullDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 12 | `SubCategorySearchKeywords` | nvarchar(MAX) | ✓ |  |  |  |
| 13 | `MetaTitle` | nvarchar(500) | ✓ |  |  |  |
| 14 | `MetaDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 15 | `MetaKeywords` | nvarchar(MAX) | ✓ |  |  |  |

### Brands

`dbo.Brands` · 10 columns · **PK:** `Id` ✅ · **Enforced FKs:** 1

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CategoryId` | int | NOT NULL |  | **FK** `FK_Brands_Category` |  |
| 3 | `SubCategoryId` | nvarchar(MAX) | ✓ |  |  |  |
| 4 | `BrandName` | nvarchar(200) | NOT NULL |  |  |  |
| 5 | `BrandSlug` | nvarchar(200) | ✓ |  |  |  |
| 6 | `BrandLogo` | nvarchar(500) | ✓ |  |  |  |
| 7 | `BrandDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 8 | `WebsiteUrl` | nvarchar(500) | ✓ |  |  |  |
| 9 | `Status` | bit | NOT NULL | `((1))` |  |  |
| 10 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |

### Products

`dbo.Products` · 43 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductName` | nvarchar(500) | ✓ |  |  |  |
| 3 | `ProductSlug` | nvarchar(600) | ✓ |  |  |  |
| 4 | `SKU` | nvarchar(200) | ✓ |  |  |  |
| 5 | `BrandId` | int | ✓ |  |  |  |
| 6 | `ShortDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 7 | `FullDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 8 | `ProductVideoUrl` | nvarchar(MAX) | ✓ |  |  |  |
| 9 | `IsFeatured` | bit | ✓ | `((0))` |  |  |
| 10 | `IsTrending` | bit | ✓ | `((0))` |  |  |
| 11 | `IsNewArrival` | bit | ✓ | `((0))` |  |  |
| 12 | `Status` | bit | ✓ | `((1))` |  |  |
| 13 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 14 | `CostPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 15 | `SalePrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 16 | `OfferPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 17 | `LowStockAlert` | int | ✓ |  |  |  |
| 18 | `commission` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 19 | `MainImage` | nvarchar(500) | ✓ |  |  |  |
| 20 | `SearchKeywords` | nvarchar(MAX) | ✓ |  |  |  |
| 21 | `AISearchLabels` | nvarchar(MAX) | ✓ |  |  |  |
| 22 | `CompatibilityInfo` | nvarchar(MAX) | ✓ |  |  |  |
| 23 | `SearchPriority` | int | ✓ | `((0))` |  |  |
| 24 | `WarrantyInfo` | nvarchar(500) | ✓ |  |  |  |
| 25 | `ProductEmbedding` | nvarchar(MAX) | ✓ |  |  |  |
| 26 | `Material` | nvarchar(100) | ✓ |  |  |  |
| 27 | `FinishType` | nvarchar(100) | ✓ |  |  |  |
| 28 | `Tags` | nvarchar(MAX) | ✓ |  |  |  |
| 29 | `CategoryId` | nvarchar(MAX) | ✓ |  |  |  |
| 30 | `SubCategoryId` | nvarchar(500) | ✓ |  |  |  |
| 31 | `MarketPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 32 | `HSNCode` | nvarchar(20) | ✓ |  |  |  |
| 33 | `productWeight` | nvarchar(50) | ✓ |  |  |  |
| 34 | `GSTPercent` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 35 | `CountryOfOrigin` | nvarchar(100) | ✓ |  |  |  |
| 36 | `ManufacturerName` | nvarchar(200) | ✓ |  |  |  |
| 37 | `ManufacturerAddress` | nvarchar(MAX) | ✓ |  |  |  |
| 38 | `WarrantyPeriod` | nvarchar(100) | ✓ |  |  |  |
| 39 | `EmployeePrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 40 | `ProductsType` | nvarchar(20) | ✓ |  |  |  |
| 41 | `ProductSchema` | nvarchar(MAX) | ✓ |  |  |  |
| 42 | `PartnerPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 43 | `CreatedBy` | nvarchar(250) | ✓ |  |  |  |

### ProductVariants

`dbo.ProductVariants` · 12 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `Color` | nvarchar(200) | ✓ |  |  |  |
| 4 | `Size` | nvarchar(200) | ✓ |  |  |  |
| 5 | `Price` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 6 | `OfferPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 7 | `Quantity` | int | ✓ |  |  |  |
| 8 | `Status` | bit | ✓ | `((1))` |  |  |
| 9 | `VariantName` | nvarchar(MAX) | ✓ |  |  |  |
| 10 | `VariantValue` | nvarchar(MAX) | ✓ |  |  |  |
| 11 | `SKU` | nvarchar(MAX) | ✓ |  |  |  |
| 12 | `EmployeePrice` | decimal(p,s) ⚠ | ✓ |  |  |  |

### ProductCategories

`dbo.ProductCategories` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `CategoryId` | int | ✓ |  |  |  |

### ProductImages

`dbo.ProductImages` · 6 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `ImageUrl` | nvarchar(MAX) | ✓ |  |  |  |
| 4 | `IsDefault` | bit | ✓ | `((0))` |  |  |
| 5 | `AltText` | nvarchar(250) | ✓ |  |  |  |
| 6 | `TitleText` | nvarchar(250) | ✓ |  |  |  |

### ProductVariantImages

`dbo.ProductVariantImages` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** 1

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `VariantId` | int | ✓ |  | **FK** `FK_ProductVariantImages_ProductVariants` |  |
| 3 | `ImageUrl` | nvarchar(MAX) | ✓ |  |  |  |

### Attributes

`dbo.Attributes` · 2 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `AttributeName` | nvarchar(200) | ✓ |  |  |  |

### ProductAttributeValues

`dbo.ProductAttributeValues` · 4 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `AttributeId` | int | ✓ |  |  |  |
| 4 | `AttributeValue` | nvarchar(500) | ✓ |  |  |  |

### ProductTags

`dbo.ProductTags` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `TagName` | nvarchar(200) | ✓ |  |  |  |

### ProductSEO

`dbo.ProductSEO` · 5 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `MetaTitle` | nvarchar(500) | ✓ |  |  |  |
| 4 | `MetaKeywords` | nvarchar(MAX) | ✓ |  |  |  |
| 5 | `MetaDescription` | nvarchar(MAX) | ✓ |  |  |  |

### ProductWholesalePricing

`dbo.ProductWholesalePricing` · 5 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `MinQty` | int | ✓ |  |  |  |
| 4 | `MaxQty` | int | ✓ |  |  |  |
| 5 | `Price` | decimal(p,s) ⚠ | ✓ |  |  |  |

### ProductReviews

`dbo.ProductReviews` · 8 columns · **PK:** `Id` ✅ · **Enforced FKs:** 2

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | NOT NULL |  | **FK** `FK_ProductReviews_Product` |  |
| 3 | `CustomerId` | int | NOT NULL |  | **FK** `FK_ProductReviews_Customer` |  |
| 4 | `Rating` | int | NOT NULL |  |  |  |
| 5 | `ReviewText` | nvarchar(MAX) | NOT NULL |  |  |  |
| 6 | `Status` | bit | NOT NULL | `((1))` |  |  |
| 7 | `ReviewDate` | datetime | NOT NULL | `(getdate())` |  |  |
| 8 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |


## Customers & identity

### Customer

`dbo.Customer` · 17 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `FullName` | nvarchar(200) | ✓ |  |  |  |
| 3 | `Username` | nvarchar(100) | ✓ |  | **UQ** `UQ__Customer__536C85E439A5B82C`<br>**UQ** `UQ__Customer__536C85E4E92BAAD2` |  |
| 4 | `Email` | nvarchar(200) | ✓ |  |  | 🔒 contact PII |
| 5 | `PasswordHash` | nvarchar(MAX) | ✓ |  |  | 🔒 credential hash |
| 6 | `Mobile` | nvarchar(20) | ✓ |  |  | 🔒 contact PII |
| 7 | `Gender` | nvarchar(20) | ✓ |  |  |  |
| 8 | `DOB` | date | ✓ |  |  | 🔒 personal |
| 9 | `ProfileImage` | nvarchar(500) | ✓ |  |  |  |
| 10 | `WalletBalance` | decimal(p,s) ⚠ | ✓ | `((0))` |  | 🔒 financial |
| 11 | `ReferralCode` | nvarchar(50) | ✓ |  |  |  |
| 12 | `Status` | bit | ✓ | `((1))` |  |  |
| 13 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 14 | `CreatedBy` | nvarchar(100) | ✓ |  |  |  |
| 15 | `UpdatedDate` | datetime | ✓ |  |  |  |
| 16 | `UpdatedBy` | nvarchar(100) | ✓ |  |  |  |
| 17 | `Alternatephone` | varchar(15) | ✓ |  |  | 🔒 contact PII |

### CustomerAddress

`dbo.CustomerAddress` · 17 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CustomerId` | int | ✓ |  |  |  |
| 3 | `FullName` | nvarchar(200) | ✓ |  |  |  |
| 4 | `Mobile` | nvarchar(20) | ✓ |  |  | 🔒 contact PII |
| 5 | `HouseNo` | nvarchar(200) | ✓ |  |  | 🔒 address PII |
| 6 | `FloorNo` | nvarchar(200) | ✓ |  |  |  |
| 7 | `Landmark` | nvarchar(300) | ✓ |  |  |  |
| 8 | `AddressType` | nvarchar(50) | ✓ |  |  |  |
| 9 | `FullAddress` | nvarchar(MAX) | ✓ |  |  | 🔒 address PII |
| 10 | `Latitude` | nvarchar(100) | ✓ |  |  | 🔒 location |
| 11 | `Longitude` | nvarchar(100) | ✓ |  |  | 🔒 location |
| 12 | `IsDefault` | bit | NOT NULL | `((0))` |  |  |
| 13 | `Status` | bit | NOT NULL | `((1))` |  |  |
| 14 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |
| 15 | `CreatedBy` | nvarchar(200) | ✓ |  |  |  |
| 16 | `UpdatedDate` | datetime | ✓ |  |  |  |
| 17 | `UpdatedBy` | nvarchar(200) | ✓ |  |  |  |

### Users

`dbo.Users` · 14 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `FullName` | nvarchar(200) | ✓ |  |  |  |
| 3 | `Username` | nvarchar(100) | ✓ |  | **UQ** `UQ__Users__536C85E4EE7518E0` |  |
| 4 | `Email` | nvarchar(200) | ✓ |  |  | 🔒 contact PII |
| 5 | `PasswordHash` | nvarchar(MAX) | ✓ |  |  | 🔒 credential hash |
| 6 | `Role` | nvarchar(50) | ✓ |  |  |  |
| 7 | `Mobile` | nvarchar(20) | ✓ |  |  | 🔒 contact PII |
| 8 | `Status` | bit | ✓ | `((1))` |  |  |
| 9 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 10 | `CreatedBy` | nvarchar(100) | ✓ |  |  |  |
| 11 | `UpdatedDate` | datetime | ✓ |  |  |  |
| 12 | `UpdatedBy` | nvarchar(100) | ✓ |  |  |  |
| 13 | `FailedLoginAttempts` | int | NOT NULL | `((0))` |  |  |
| 14 | `LockoutUntil` | datetime | ✓ |  |  |  |

### Employees

`dbo.Employees` · 28 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `EmployeeCode` | nvarchar(50) | NOT NULL |  | **UQ** `UQ__Employee__1F642548E4F7AD6F` |  |
| 3 | `FullName` | nvarchar(200) | NOT NULL |  |  |  |
| 4 | `Phone` | nvarchar(20) | NOT NULL |  |  | 🔒 contact PII |
| 5 | `Email` | nvarchar(200) | ✓ |  |  | 🔒 contact PII |
| 6 | `Gender` | nvarchar(20) | ✓ |  |  |  |
| 7 | `DateOfBirth` | date | ✓ |  |  | 🔒 personal |
| 8 | `DepartmentType` | nvarchar(50) | NOT NULL |  |  |  |
| 9 | `DepartmentName` | nvarchar(100) | NOT NULL |  |  |  |
| 10 | `Designation` | nvarchar(100) | ✓ |  |  |  |
| 11 | `ManagerName` | nvarchar(150) | ✓ |  |  |  |
| 12 | `Salary` | decimal(p,s) ⚠ | ✓ |  |  | 🔒 payroll |
| 13 | `JoiningDate` | date | ✓ |  |  |  |
| 14 | `AddressLine` | nvarchar(MAX) | ✓ |  |  | 🔒 address PII |
| 15 | `SocietyName` | nvarchar(250) | ✓ |  |  |  |
| 16 | `City` | nvarchar(100) | ✓ |  |  |  |
| 17 | `StateName` | nvarchar(100) | ✓ |  |  |  |
| 18 | `ZipCode` | nvarchar(20) | ✓ |  |  |  |
| 19 | `CountryName` | nvarchar(100) | ✓ |  |  |  |
| 20 | `ProfileImage` | nvarchar(500) | ✓ |  |  |  |
| 21 | `AadharNumber` | nvarchar(50) | ✓ |  |  | 🔒 government ID |
| 22 | `PanNumber` | nvarchar(50) | ✓ |  |  | 🔒 government/tax ID |
| 23 | `EmergencyContactName` | nvarchar(150) | ✓ |  |  | 🔒 PII |
| 24 | `EmergencyContactPhone` | nvarchar(20) | ✓ |  |  | 🔒 contact PII |
| 25 | `Status` | bit | ✓ | `((1))` |  |  |
| 26 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 27 | `PasswordHash` | varchar(255) | ✓ |  |  | 🔒 credential hash |
| 28 | `Alternatephone` | varchar(15) | ✓ |  |  | 🔒 contact PII |


## Cart & browsing

### Cart

`dbo.Cart` · 7 columns · **PK:** `Id` ✅ · **Enforced FKs:** 2

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `UserId` | int | ✓ |  |  |  |
| 3 | `ProductId` | int | NOT NULL |  | **FK** `FK_Cart_Product` |  |
| 4 | `ProductVariantId` | int | ✓ |  | **FK** `FK_Cart_ProductVariant` |  |
| 5 | `Quantity` | int | NOT NULL | `((1))` |  |  |
| 6 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |
| 7 | `UpdatedDate` | datetime | ✓ |  |  |  |

### BulkCart

`dbo.BulkCart` · 5 columns · **PK:** `Id` ✅ · **Enforced FKs:** 1

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `Mobile` | nvarchar(20) | NOT NULL |  |  | 🔒 contact PII |
| 3 | `ProductId` | int | NOT NULL |  | **FK** `FK_BulkCart_Product` |  |
| 4 | `Qty` | int | NOT NULL | `((1))` |  |  |
| 5 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |

### UserCartTracking

`dbo.UserCartTracking` · 16 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CustomerId` | int | ✓ |  |  |  |
| 3 | `ProductId` | int | NOT NULL |  |  |  |
| 4 | `VariantId` | int | ✓ |  |  |  |
| 5 | `Qty` | int | NOT NULL | `((1))` |  |  |
| 6 | `AddedAt` | datetime2 | NOT NULL | `(sysdatetime())` |  |  |
| 7 | `UpdatedAt` | datetime2 | ✓ |  |  |  |
| 8 | `CartStatus` | nvarchar(30) | NOT NULL | `('In Cart')` |  |  |
| 9 | `GuestId` | nvarchar(100) | ✓ |  |  |  |
| 10 | `IPAddress` | nvarchar(50) | ✓ |  |  | 🔒 tracking PII |
| 11 | `Country` | nvarchar(100) | ✓ |  |  |  |
| 12 | `State` | nvarchar(100) | ✓ |  |  |  |
| 13 | `City` | nvarchar(100) | ✓ |  |  |  |
| 14 | `Latitude` | nvarchar(50) | ✓ |  |  | 🔒 location |
| 15 | `Longitude` | nvarchar(50) | ✓ |  |  | 🔒 location |
| 16 | `CustomerType` | nvarchar(20) | NOT NULL | `('Registered')` |  |  |

### RecentlyViewedProducts

`dbo.RecentlyViewedProducts` · 5 columns · **PK:** `Id` ✅ · **Enforced FKs:** 2

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CustomerId` | int | ✓ |  | **FK** `FK_Recent_Customer` |  |
| 3 | `CookieId` | nvarchar(100) | NOT NULL |  |  |  |
| 4 | `ProductId` | int | NOT NULL |  | **FK** `FK_Recent_Product` |  |
| 5 | `ViewedOn` | datetime | ✓ | `(getdate())` |  |  |


## Orders, returns & payments

### Orders

`dbo.Orders` · 29 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `OrderNumber` | nvarchar(100) | ✓ |  |  |  |
| 3 | `CustomerId` | int | ✓ |  |  |  |
| 4 | `TotalAmount` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 5 | `PaymentMethod` | nvarchar(100) | ✓ |  |  |  |
| 6 | `OrderStatus` | nvarchar(100) | ✓ |  |  |  |
| 7 | `OrderDate` | datetime | ✓ | `(getdate())` |  |  |
| 8 | `AddressId` | int | ✓ |  |  |  |
| 9 | `PlatformFee` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 10 | `GSTAmount` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 11 | `DeliveryCharge` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 12 | `DiscountAmount` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 13 | `OrderByType` | nvarchar(20) | ✓ |  |  |  |
| 14 | `OrderById` | int | ✓ |  |  |  |
| 15 | `Subtotal` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 16 | `TotalCommission` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 17 | `CreatedBy` | varchar(255) | ✓ |  |  |  |
| 18 | `CouponId` | int | ✓ |  |  |  |
| 19 | `CouponCode` | nvarchar(50) | ✓ |  |  |  |
| 20 | `CouponDiscount` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 21 | `OrderType` | nvarchar(20) | ✓ |  |  |  |
| 22 | `specialnoteseller` | nvarchar(MAX) | ✓ |  |  |  |
| 23 | `DeliveryTip` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 24 | `DonationAmount` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 25 | `PaymentStatus` | nvarchar(50) | ✓ |  |  |  |
| 26 | `TransactionId` | nvarchar(200) | ✓ |  |  | 🔒 payment reference |
| 27 | `Comment` | nvarchar(MAX) | ✓ |  |  |  |
| 28 | `RemainAmount` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 29 | `OfflineOrderId` | int | ✓ |  |  |  |

### OrderItems

`dbo.OrderItems` · 10 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `OrderId` | int | ✓ |  |  |  |
| 3 | `ProductId` | int | ✓ |  |  |  |
| 4 | `VariantId` | int | ✓ |  |  |  |
| 5 | `Qty` | int | ✓ |  |  |  |
| 6 | `Price` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 7 | `Total` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 8 | `Commission` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 9 | `DiscountAmount` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 10 | `ReturnedQty` | int | NOT NULL | `((0))` |  |  |

### OrderStatusHistory

`dbo.OrderStatusHistory` · 5 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `OrderId` | int | ✓ |  |  |  |
| 3 | `Status` | nvarchar(100) | ✓ |  |  |  |
| 4 | `Remarks` | nvarchar(500) | ✓ |  |  |  |
| 5 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |

### OrderReturns

`dbo.OrderReturns` · 14 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `OrderId` | int | NOT NULL |  |  |  |
| 3 | `OrderItemId` | int | NOT NULL |  |  |  |
| 4 | `ProductId` | int | NOT NULL |  |  |  |
| 5 | `VariantId` | int | ✓ |  |  |  |
| 6 | `ReturnQty` | int | NOT NULL |  |  |  |
| 7 | `ReturnType` | nvarchar(20) | NOT NULL |  |  |  |
| 8 | `Reason` | nvarchar(500) | ✓ |  |  |  |
| 9 | `Status` | nvarchar(30) | NOT NULL |  |  |  |
| 10 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |
| 11 | `CreatedBy` | nvarchar(100) | ✓ |  |  |  |
| 12 | `CompletedDate` | datetime | ✓ |  |  |  |
| 13 | `CompletedBy` | nvarchar(100) | ✓ |  |  |  |
| 14 | `AdjustedOrderId` | int | ✓ |  |  |  |

### OrderReplacements

`dbo.OrderReplacements` · 16 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ReturnId` | int | NOT NULL |  |  |  |
| 3 | `OrderId` | int | NOT NULL |  |  |  |
| 4 | `OldOrderItemId` | int | NOT NULL |  |  |  |
| 5 | `OldProductId` | int | NOT NULL |  |  |  |
| 6 | `OldVariantId` | int | ✓ |  |  |  |
| 7 | `OldQty` | int | NOT NULL |  |  |  |
| 8 | `NewProductId` | int | NOT NULL |  |  |  |
| 9 | `NewVariantId` | int | ✓ |  |  |  |
| 10 | `NewQty` | int | NOT NULL |  |  |  |
| 11 | `PriceDifference` | decimal(p,s) ⚠ | NOT NULL | `((0))` |  |  |
| 12 | `Status` | nvarchar(30) | NOT NULL | `('Pending')` |  |  |
| 13 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |
| 14 | `CreatedBy` | nvarchar(100) | ✓ |  |  |  |
| 15 | `CompletedDate` | datetime | ✓ |  |  |  |
| 16 | `CompletedBy` | nvarchar(100) | ✓ |  |  |  |

### FailedPayments

`dbo.FailedPayments` · 13 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CustomerId` | int | ✓ |  |  |  |
| 3 | `OrderNumber` | nvarchar(50) | ✓ |  |  |  |
| 4 | `ProductId` | int | ✓ |  |  |  |
| 5 | `VariantId` | int | ✓ |  |  |  |
| 6 | `Qty` | int | NOT NULL | `((1))` |  |  |
| 7 | `Amount` | decimal(p,s) ⚠ | NOT NULL | `((0))` |  |  |
| 8 | `PaymentMethod` | nvarchar(50) | ✓ |  |  |  |
| 9 | `TransactionId` | nvarchar(200) | ✓ |  |  | 🔒 payment reference |
| 10 | `FailureReason` | nvarchar(1000) | ✓ |  |  |  |
| 11 | `FailureStatus` | nvarchar(30) | NOT NULL | `('Failed')` |  |  |
| 12 | `CreatedAt` | datetime2 | NOT NULL | `(sysdatetime())` |  |  |
| 13 | `GatewayOrderId` | nvarchar(100) | ✓ |  |  | 🔒 payment reference |


## Coupons

### Coupons

`dbo.Coupons` · 21 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CouponCode` | nvarchar(50) | ✓ |  | **UQ** `UQ__Coupons__D3490800DBE8B61B` |  |
| 3 | `CouponName` | nvarchar(200) | ✓ |  |  |  |
| 4 | `DiscountType` | nvarchar(20) | ✓ |  |  |  |
| 5 | `DiscountValue` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 6 | `MaxDiscountAmount` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 7 | `MinOrderAmount` | decimal(p,s) ⚠ | ✓ | `((0))` |  |  |
| 8 | `StartDate` | datetime | ✓ |  |  |  |
| 9 | `EndDate` | datetime | ✓ |  |  |  |
| 10 | `UsageLimit` | int | ✓ |  |  |  |
| 11 | `UsagePerUser` | int | ✓ | `((1))` |  |  |
| 12 | `MonthlyUsagePerUser` | int | ✓ |  |  |  |
| 13 | `IsFirstOrderOnly` | bit | ✓ | `((0))` |  |  |
| 14 | `IsNewUserOnly` | bit | ✓ | `((0))` |  |  |
| 15 | `NewUserDays` | int | ✓ |  |  |  |
| 16 | `IsFreeDelivery` | bit | ✓ | `((0))` |  |  |
| 17 | `IsAutoApply` | bit | ✓ | `((0))` |  |  |
| 18 | `IsHidden` | bit | ✓ | `((0))` |  |  |
| 19 | `Priority` | int | ✓ | `((1))` |  |  |
| 20 | `Status` | bit | ✓ | `((1))` |  |  |
| 21 | `CreatedOn` | datetime | ✓ | `(getdate())` |  |  |

### CouponCategories

`dbo.CouponCategories` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CouponId` | int | ✓ |  |  |  |
| 3 | `CategoryId` | int | ✓ |  |  |  |

### CouponProducts

`dbo.CouponProducts` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CouponId` | int | ✓ |  |  |  |
| 3 | `ProductId` | int | ✓ |  |  |  |

### CouponUsers

`dbo.CouponUsers` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CouponId` | int | ✓ |  |  |  |
| 3 | `UserId` | int | ✓ |  |  |  |

### CouponVendors

`dbo.CouponVendors` · 3 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CouponId` | int | ✓ |  |  |  |
| 3 | `VendorId` | int | ✓ |  |  |  |

### CouponUsage

`dbo.CouponUsage` · 7 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `CouponId` | int | NOT NULL |  |  |  |
| 3 | `UserId` | int | NOT NULL |  |  |  |
| 4 | `OrderId` | int | NOT NULL |  |  |  |
| 5 | `CouponCode` | nvarchar(50) | ✓ |  |  |  |
| 6 | `DiscountAmount` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 7 | `UsedOn` | datetime | ✓ | `(getdate())` |  |  |


## Employees / partner pricing & wallet

### EmployeeProductPrice

`dbo.EmployeeProductPrice` · 6 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `EmployeeId` | int | ✓ |  |  |  |
| 3 | `ProductId` | int | ✓ |  |  |  |
| 4 | `VariantId` | int | ✓ |  |  |  |
| 5 | `EmployeePrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 6 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |

### EmployeeWallet

`dbo.EmployeeWallet` · 10 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `EmployeeId` | int | NOT NULL |  |  |  |
| 3 | `ProductId` | int | ✓ |  |  |  |
| 4 | `OrderId` | int | ✓ |  |  |  |
| 5 | `EntryType` | nvarchar(50) | ✓ |  |  |  |
| 6 | `Amount` | decimal(p,s) ⚠ | NOT NULL |  |  |  |
| 7 | `Description` | nvarchar(MAX) | ✓ |  |  |  |
| 8 | `CreatedDate` | datetime | ✓ | `(getdate())` |  |  |
| 9 | `CreatedBy` | nvarchar(100) | ✓ |  |  |  |
| 10 | `Status` | bit | ✓ | `((1))` |  |  |


## Inventory & warehouses

### Inventory

`dbo.Inventory` · 16 columns · **PK:** `Id` ✅ · **Enforced FKs:** 1

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `ProductId` | int | ✓ |  |  |  |
| 3 | `VariantId` | int | ✓ |  |  |  |
| 4 | `StockIn` | int | ✓ |  |  |  |
| 5 | `StockOut` | int | ✓ |  |  |  |
| 6 | `BalanceQty` | int | ✓ |  |  |  |
| 7 | `TransactionDate` | datetime | ✓ | `(getdate())` |  |  |
| 8 | `Remark` | nvarchar(500) | ✓ |  |  |  |
| 9 | `UpdatedById` | nvarchar(100) | ✓ |  |  |  |
| 10 | `UpdatedByName` | nvarchar(200) | ✓ |  |  |  |
| 11 | `WarehouseId` | int | ✓ |  | **FK** `FK_Inventory_Warehouses` |  |
| 12 | `TransactionType` | varchar(30) | ✓ |  |  |  |
| 13 | `UnitCostPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 14 | `UnitSalePrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 15 | `UnitOfferPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |
| 16 | `UnitPartnerPrice` | decimal(p,s) ⚠ | ✓ |  |  |  |

### Warehouses

`dbo.Warehouses` · 11 columns · **PK:** `Id` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `Id` | int | NOT NULL |  | **PK** |  |
| 2 | `WarehouseName` | nvarchar(150) | NOT NULL |  |  |  |
| 3 | `WarehouseCode` | nvarchar(50) | ✓ |  |  |  |
| 4 | `Address` | nvarchar(500) | ✓ |  |  |  |
| 5 | `City` | nvarchar(100) | ✓ |  |  |  |
| 6 | `State` | nvarchar(100) | ✓ |  |  |  |
| 7 | `ContactPerson` | nvarchar(150) | ✓ |  |  |  |
| 8 | `Phone` | nvarchar(20) | ✓ |  |  | 🔒 contact PII |
| 9 | `Status` | bit | NOT NULL | `((1))` |  |  |
| 10 | `CreatedDate` | datetime | NOT NULL | `(getdate())` |  |  |
| 11 | `CreatedBy` | nvarchar(100) | ✓ |  |  |  |


## Website content

### WebsiteLogos

`dbo.WebsiteLogos` · 9 columns · **PK:** `LogoId` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `LogoId` | int | NOT NULL |  | **PK** |  |
| 2 | `LogoType` | varchar(50) | NOT NULL |  | **UQ** `UQ_WebsiteLogos_LogoType` |  |
| 3 | `LogoName` | nvarchar(255) | NOT NULL |  |  |  |
| 4 | `LogoPath` | nvarchar(500) | NOT NULL |  |  |  |
| 5 | `FileExtension` | varchar(20) | NOT NULL |  |  |  |
| 6 | `FileSize` | bigint | NOT NULL |  |  |  |
| 7 | `IsActive` | bit | NOT NULL | `((1))` |  |  |
| 8 | `CreatedOn` | datetime | NOT NULL | `(getdate())` |  |  |
| 9 | `UpdatedOn` | datetime | ✓ |  |  |  |

### WebsiteSliders

`dbo.WebsiteSliders` · 11 columns · **PK:** `SliderId` ✅ · **Enforced FKs:** none

| # | Column | Type | Null | Default | Key | Notes |
|---|---|---|---|---|---|---|
| 1 | `SliderId` | int | NOT NULL |  | **PK** |  |
| 2 | `SliderTitle` | nvarchar(200) | NOT NULL |  |  |  |
| 3 | `SliderSubtitle` | nvarchar(500) | ✓ |  |  |  |
| 4 | `SliderDescription` | nvarchar(MAX) | ✓ |  |  |  |
| 5 | `SliderImage` | nvarchar(500) | NOT NULL |  |  |  |
| 6 | `ButtonText` | nvarchar(100) | ✓ |  |  |  |
| 7 | `ButtonLink` | nvarchar(500) | ✓ |  |  |  |
| 8 | `DisplayOrder` | int | NOT NULL | `((0))` |  |  |
| 9 | `IsActive` | bit | NOT NULL | `((1))` |  |  |
| 10 | `CreatedOn` | datetime | NOT NULL | `(getdate())` |  |  |
| 11 | `UpdatedOn` | datetime | ✓ |  |  |  |
