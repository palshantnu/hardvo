/* ============================================================================
   HARDVO — ALL NEW TABLES for the hardvostore database (one consolidated script)
   ============================================================================

   This is the single file to run on the live `hardvostore` DB to create every
   NEW object the HARDVO apps/backend need. It NEVER alters or drops any existing
   table — it only adds objects, and every one is guarded, so the whole script is
   SAFE TO RE-RUN (already-present objects are skipped).

   What it creates (6 tables + 1 procedure):
     AI assistant (Gemini):  AiConversations, AiMessages, AiUsage
     Push notifications:     DeviceTokens
     Request orders:         TempOrders, TempOrderItems, sp_ConfirmTempOrder

   What it does NOT need (confirmed against the code + docs):
     - Delivery flow:  rides on the existing OrderStatusHistory + disk files.
                       No delivery table is required. (The per-item-pickup design
                       in docs/DATABASE_CHANGES_DELIVERY_FLOW.md was NOT built;
                       OrderItems.PickedQty / OrderDeliveryImages are unused.)
     - Internet calling:  no DB table (WebRTC + Socket.IO only).
     - Everything else (Orders, Customer, Employees, Coupons, Cart,
       UserCartTracking, FailedPayments, RecentlyViewedProducts, …) already
       exists in the live DB — see docs/DATABASE_SCHEMA.md.

   DB: hardvostore · SQL Server · schema dbo.
   Run once (whole script). Re-running is harmless.
   ============================================================================ */


/* ============================================================================
   SECTION 1 — AI SHOPPING ASSISTANT (Gemini)
   Keyed by Mobile (the verified login number), like TempOrders, so a partner's
   Customer and Employees rows map to the same history. The assistant works even
   without these tables, but then it has no memory, no per-user limit and no cost
   logging.
   ============================================================================ */

IF OBJECT_ID('dbo.AiConversations', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.AiConversations (
    Id          INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiConversations PRIMARY KEY,
    Mobile      NVARCHAR(20)  NOT NULL,                       -- verified login number (list key)
    CustomerId  INT           NULL,                           -- Customer.Id when known
    Channel     NVARCHAR(10)  NOT NULL CONSTRAINT DF_AiConversations_Channel DEFAULT ('chat'), -- 'chat' | 'call'
    CreatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_AiConversations_Created DEFAULT (SYSDATETIME()),
    UpdatedAt   DATETIME2(0)  NOT NULL CONSTRAINT DF_AiConversations_Updated DEFAULT (SYSDATETIME())
  );
  CREATE INDEX IX_AiConversations_Mobile ON dbo.AiConversations (Mobile, UpdatedAt DESC);
END
GO

IF OBJECT_ID('dbo.AiMessages', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.AiMessages (
    Id             INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiMessages PRIMARY KEY,
    ConversationId INT           NOT NULL,
    Role           NVARCHAR(12)  NOT NULL,                    -- 'user' | 'assistant' | 'tool'
    Content        NVARCHAR(MAX) NULL,                        -- PII already masked before storage
    CreatedAt      DATETIME2(0)  NOT NULL CONSTRAINT DF_AiMessages_Created DEFAULT (SYSDATETIME()),
    CONSTRAINT FK_AiMessages_Conversation FOREIGN KEY (ConversationId)
      REFERENCES dbo.AiConversations (Id) ON DELETE CASCADE
  );
  CREATE INDEX IX_AiMessages_Conversation ON dbo.AiMessages (ConversationId, Id);
END
GO

IF OBJECT_ID('dbo.AiUsage', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.AiUsage (
    Id             INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AiUsage PRIMARY KEY,
    Mobile         NVARCHAR(20)  NOT NULL,
    ConversationId INT           NULL,
    Kind           NVARCHAR(10)  NOT NULL,                    -- 'chat' | 'call'
    PromptTokens   INT           NOT NULL CONSTRAINT DF_AiUsage_Prompt DEFAULT (0),
    OutputTokens   INT           NOT NULL CONSTRAINT DF_AiUsage_Output DEFAULT (0),
    TotalTokens    INT           NOT NULL CONSTRAINT DF_AiUsage_Total  DEFAULT (0),
    CallSeconds    INT           NOT NULL CONSTRAINT DF_AiUsage_Seconds DEFAULT (0),
    EstCostUsd     DECIMAL(10,6) NOT NULL CONSTRAINT DF_AiUsage_Cost   DEFAULT (0),
    CreatedAt      DATETIME2(0)  NOT NULL CONSTRAINT DF_AiUsage_Created DEFAULT (SYSDATETIME())
  );
  CREATE INDEX IX_AiUsage_Month ON dbo.AiUsage (CreatedAt);
  CREATE INDEX IX_AiUsage_Mobile ON dbo.AiUsage (Mobile, CreatedAt);
END
GO


/* ============================================================================
   SECTION 2 — PUSH NOTIFICATIONS (FCM)
   One row per device/token. The backend degrades gracefully if this is absent.
   ============================================================================ */

IF OBJECT_ID('dbo.DeviceTokens', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.DeviceTokens (
    Id        INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_DeviceTokens PRIMARY KEY,
    Mobile    VARCHAR(10)   NOT NULL,              -- 10-digit login mobile the token belongs to
    Token     NVARCHAR(512) NOT NULL,              -- FCM registration token
    Platform  VARCHAR(16)   NULL,                  -- 'android' | 'ios'
    UpdatedOn DATETIME      NOT NULL CONSTRAINT DF_DeviceTokens_UpdatedOn DEFAULT (GETDATE())
  );
  CREATE UNIQUE INDEX UX_DeviceTokens_Token ON dbo.DeviceTokens (Token);
  CREATE INDEX IX_DeviceTokens_Mobile ON dbo.DeviceTokens (Mobile);
END
GO


/* ============================================================================
   SECTION 3 — TEMPORARY (REQUEST) ORDERS for non-customer roles
   Partner / AoA-RWA / Contractor place an order WITHOUT seeing any price. It
   lands here as a "Placed Order" request; the Admin CRM fills prices and
   confirms; on confirm, a normal row is written into Orders + OrderItems and the
   request is marked 'Confirmed' with a link back (ConfirmedOrderId).
   Keyed by Mobile; CustomerId / EmployeeId link the eventual real order + address.
   ============================================================================ */

/* 3a) TempOrders — one row per request (the "temporary order" header) */
IF OBJECT_ID(N'dbo.TempOrders', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TempOrders (
        Id              INT            IDENTITY(1,1) NOT NULL,
        RequestNumber   NVARCHAR(30)   NOT NULL,          -- e.g. REQ20261202153000-4821
        Mobile          NVARCHAR(20)   NOT NULL,          -- app user's phone (the list/lookup key)
        CustomerId      INT            NULL,              -- Customer.Id (for the eventual order + address)
        EmployeeId      INT            NULL,              -- Employees.Id of the partner (owner of the confirmed order)
        AddressId       INT            NULL,              -- CustomerAddress.Id
        ContactName     NVARCHAR(200)  NULL,
        ContactPhone    NVARCHAR(20)   NULL,
        Note            NVARCHAR(1000) NULL,              -- partner's note to the seller
        Status          NVARCHAR(30)   NOT NULL
                          CONSTRAINT DF_TempOrders_Status DEFAULT (N'Placed Order'),
                          -- 'Placed Order' | 'Confirmed' | 'Rejected' | 'Cancelled'
        ItemCount       INT            NULL,
        ConfirmedOrderId INT           NULL,              -- Orders.Id, set when admin confirms
        AdminRemark     NVARCHAR(500)  NULL,
        CreatedBy       VARCHAR(100)   NULL,
        CreatedDate     DATETIME       NOT NULL
                          CONSTRAINT DF_TempOrders_CreatedDate DEFAULT (GETDATE()),
        UpdatedBy       VARCHAR(100)   NULL,
        UpdatedDate     DATETIME       NULL,
        CONSTRAINT PK_TempOrders PRIMARY KEY CLUSTERED (Id),
        CONSTRAINT UQ_TempOrders_RequestNumber UNIQUE (RequestNumber)
    );
    CREATE INDEX IX_TempOrders_Mobile ON dbo.TempOrders (Mobile, Status) INCLUDE (CreatedDate);
END
GO

/* 3b) TempOrderItems — the requested lines. UnitPrice is NULL until the admin
       prices it (the partner never sees or sends a price). */
IF OBJECT_ID(N'dbo.TempOrderItems', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TempOrderItems (
        Id           INT           IDENTITY(1,1) NOT NULL,
        TempOrderId  INT           NOT NULL,
        ProductId    INT           NOT NULL,
        VariantId    INT           NULL,
        Qty          INT           NOT NULL,
        UnitPrice    DECIMAL(18,2) NULL,                 -- admin fills at confirm time
        LineTotal    DECIMAL(18,2) NULL,                 -- Qty * UnitPrice (CRM computes)
        CreatedDate  DATETIME      NOT NULL
                       CONSTRAINT DF_TempOrderItems_CreatedDate DEFAULT (GETDATE()),
        CONSTRAINT PK_TempOrderItems PRIMARY KEY CLUSTERED (Id),
        CONSTRAINT FK_TempOrderItems_TempOrders
            FOREIGN KEY (TempOrderId) REFERENCES dbo.TempOrders (Id) ON DELETE CASCADE
    );
    CREATE INDEX IX_TempOrderItems_TempOrderId ON dbo.TempOrderItems (TempOrderId);
END
GO

/* 3c) sp_ConfirmTempOrder — admin "Confirm" procedure. Copies a priced request
       into Orders + OrderItems (OrderType = 'Offline', OrderStatus = 'Order Placed',
       OrderByType = 'Employee', CustomerId = EmployeeId — the live convention for
       partner orders) and marks the request Confirmed. Prices must already be set
       on TempOrderItems.UnitPrice before calling. */
IF OBJECT_ID(N'dbo.sp_ConfirmTempOrder', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ConfirmTempOrder;
GO
CREATE PROCEDURE dbo.sp_ConfirmTempOrder
    @TempOrderId INT,
    @AdminUser   VARCHAR(100) = NULL,
    @NewOrderId  INT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRAN;

    DECLARE @CustomerId INT, @EmployeeId INT, @AddressId INT, @Note NVARCHAR(1000),
            @Contact NVARCHAR(250), @RequestNumber NVARCHAR(30), @Status NVARCHAR(30);

    SELECT @CustomerId = CustomerId, @EmployeeId = EmployeeId, @AddressId = AddressId,
           @Note = Note, @RequestNumber = RequestNumber, @Status = Status,
           @Contact = NULLIF(CONCAT(ContactName,
                        CASE WHEN ContactPhone IS NOT NULL THEN N', ' + ContactPhone ELSE N'' END), N'')
    FROM dbo.TempOrders WITH (UPDLOCK, HOLDLOCK) WHERE Id = @TempOrderId;

    IF @RequestNumber IS NULL BEGIN RAISERROR('Temp order not found', 16, 1); ROLLBACK TRAN; RETURN; END
    IF @Status <> N'Placed Order' BEGIN RAISERROR('Temp order is not in Placed Order state', 16, 1); ROLLBACK TRAN; RETURN; END
    IF EXISTS (SELECT 1 FROM dbo.TempOrderItems WHERE TempOrderId = @TempOrderId AND (UnitPrice IS NULL OR UnitPrice < 0))
        BEGIN RAISERROR('Set a price on every item before confirming', 16, 1); ROLLBACK TRAN; RETURN; END

    DECLARE @OwnerId INT = COALESCE(@EmployeeId, @CustomerId);
    DECLARE @OwnerType NVARCHAR(20) = CASE WHEN @EmployeeId IS NOT NULL THEN N'Employee' ELSE N'Customer' END;
    DECLARE @Subtotal DECIMAL(18,2) =
        (SELECT ISNULL(SUM(ISNULL(LineTotal, Qty * UnitPrice)), 0) FROM dbo.TempOrderItems WHERE TempOrderId = @TempOrderId);
    DECLARE @OrderNumber NVARCHAR(30) =
        N'HVO' + FORMAT(GETDATE(), 'yyyyMMddHHmmss') + RIGHT('000' + CAST(ABS(CHECKSUM(NEWID())) % 10000 AS VARCHAR(4)), 4);

    INSERT INTO dbo.Orders
        (OrderNumber, CustomerId, TotalAmount, PaymentMethod, OrderStatus, OrderDate, AddressId,
         PlatformFee, GSTAmount, DeliveryCharge, DiscountAmount, OrderByType, OrderById, Subtotal,
         CreatedBy, OrderType, specialnoteseller, DeliveryTip, DonationAmount, PaymentStatus, Comment, RemainAmount)
    VALUES
        (@OrderNumber, @OwnerId, @Subtotal, N'Cash', N'Order Placed', GETDATE(), @AddressId,
         0, 0, 0, 0, @OwnerType, @OwnerId, @Subtotal,
         ISNULL(@AdminUser, N'CRM'), N'Offline', @Note, 0, 0, N'Unpaid',
         CASE WHEN @Contact IS NOT NULL THEN N'Contact: ' + @Contact ELSE NULL END, @Subtotal);

    SET @NewOrderId = CAST(SCOPE_IDENTITY() AS INT);

    INSERT INTO dbo.OrderItems (OrderId, ProductId, VariantId, Qty, Price, Total, DiscountAmount, ReturnedQty)
    SELECT @NewOrderId, ProductId, VariantId, Qty, UnitPrice, ISNULL(LineTotal, Qty * UnitPrice), 0, 0
    FROM dbo.TempOrderItems WHERE TempOrderId = @TempOrderId;

    INSERT INTO dbo.OrderStatusHistory (OrderId, Status, Remarks, CreatedDate)
    VALUES (@NewOrderId, N'Order Placed', N'Confirmed from request ' + @RequestNumber, GETDATE());

    UPDATE dbo.TempOrders
       SET Status = N'Confirmed', ConfirmedOrderId = @NewOrderId, UpdatedBy = @AdminUser, UpdatedDate = GETDATE()
     WHERE Id = @TempOrderId;

    COMMIT TRAN;
END
GO


/* ============================================================================
   SECTION 4 — VERIFY (read-only). Run after the script to confirm all 6 tables
   and the procedure now exist. Each row should show 'OK'.
   ============================================================================ */
SELECT want.ObjName AS [Object], want.ObjType AS [Type],
       CASE WHEN chk.id IS NOT NULL THEN 'OK' ELSE 'MISSING' END AS [Status]
FROM (VALUES
    ('dbo.AiConversations','table'),
    ('dbo.AiMessages','table'),
    ('dbo.AiUsage','table'),
    ('dbo.DeviceTokens','table'),
    ('dbo.TempOrders','table'),
    ('dbo.TempOrderItems','table'),
    ('dbo.sp_ConfirmTempOrder','procedure')
) AS want(ObjName, ObjType)
OUTER APPLY (SELECT OBJECT_ID(want.ObjName) AS id) chk;
GO
