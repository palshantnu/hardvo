/* ============================================================================
   HARDVO — Temporary (Request) Orders for non-customer roles
   Partner / AoA-RWA / Contractor etc. place an order WITHOUT seeing any price.
   It lands here as a "Placed Order" request. The Admin CRM fills prices and
   confirms; on confirm, a normal row is written into Orders + OrderItems and
   the request is marked 'Confirmed' with a link back (ConfirmedOrderId).

   SQL Server. Run once on the hardvostore database.
   Safe to re-run: each CREATE is guarded with IF NOT EXISTS.
   ============================================================================ */

/* ---------------------------------------------------------------------------
   1) TempOrders — one row per request (the "temporary order" header)
   --------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.TempOrders', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TempOrders (
        Id              INT            IDENTITY(1,1) NOT NULL,
        RequestNumber   NVARCHAR(30)   NOT NULL,          -- e.g. REQ20261202153000-4821
        /* Owner — polymorphic exactly like Orders: for a partner this is Employees.Id */
        CustomerId      INT            NOT NULL,
        OrderByType     NVARCHAR(20)   NOT NULL,          -- 'Employee' (partner). Matches Orders.OrderByType
        EmployeeId      INT            NULL,              -- partner's Employees.Id (= CustomerId); kept explicit
        AppCustomerId   INT            NULL,              -- partner's Customer.Id (used for the delivery address)
        AddressId       INT            NULL,              -- CustomerAddress.Id
        ContactName     NVARCHAR(200)  NULL,
        ContactPhone    NVARCHAR(20)   NULL,
        Note            NVARCHAR(1000) NULL,              -- partner's note to the seller
        Status          NVARCHAR(30)   NOT NULL
                          CONSTRAINT DF_TempOrders_Status DEFAULT (N'Placed Order'),
                          -- 'Placed Order' | 'Confirmed' | 'Rejected' | 'Cancelled'
        ItemCount       INT            NULL,              -- denormalised, for fast lists (optional)
        ConfirmedOrderId INT           NULL,              -- Orders.Id, set when admin confirms
        AdminRemark     NVARCHAR(500)  NULL,              -- reject reason / note
        CreatedBy       VARCHAR(100)   NULL,              -- 'App | <ownerId>'
        CreatedDate     DATETIME       NOT NULL
                          CONSTRAINT DF_TempOrders_CreatedDate DEFAULT (GETDATE()),
        UpdatedBy       VARCHAR(100)   NULL,
        UpdatedDate     DATETIME       NULL,
        CONSTRAINT PK_TempOrders PRIMARY KEY CLUSTERED (Id),
        CONSTRAINT UQ_TempOrders_RequestNumber UNIQUE (RequestNumber)
    );

    /* The app lists a partner's requests by owner + status */
    CREATE INDEX IX_TempOrders_Owner
        ON dbo.TempOrders (CustomerId, OrderByType, Status) INCLUDE (CreatedDate);
END
GO

/* ---------------------------------------------------------------------------
   2) TempOrderItems — the requested lines. UnitPrice is NULL until the admin
      prices it (the partner never sees or sends a price).
   --------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.TempOrderItems', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.TempOrderItems (
        Id           INT           IDENTITY(1,1) NOT NULL,
        TempOrderId  INT           NOT NULL,
        ProductId    INT           NOT NULL,
        VariantId    INT           NULL,
        Qty          INT           NOT NULL,
        UnitPrice    DECIMAL(18,2) NULL,                 -- admin fills at confirm time
        LineTotal    DECIMAL(18,2) NULL,                 -- Qty * UnitPrice (admin/CRM computes)
        CreatedDate  DATETIME      NOT NULL
                       CONSTRAINT DF_TempOrderItems_CreatedDate DEFAULT (GETDATE()),
        CONSTRAINT PK_TempOrderItems PRIMARY KEY CLUSTERED (Id),
        CONSTRAINT FK_TempOrderItems_TempOrders
            FOREIGN KEY (TempOrderId) REFERENCES dbo.TempOrders (Id) ON DELETE CASCADE
    );

    CREATE INDEX IX_TempOrderItems_TempOrderId
        ON dbo.TempOrderItems (TempOrderId);
END
GO

/* ============================================================================
   3) OPTIONAL — admin "Confirm" procedure.
      Copies a priced request into Orders + OrderItems (OrderType = 'Offline',
      OrderStatus = 'Order Placed') and marks the request Confirmed.
      The CRM can call this, or implement the same copy in its own code.
      Prices must already be set on TempOrderItems.UnitPrice before calling.
   ============================================================================ */
IF OBJECT_ID(N'dbo.sp_ConfirmTempOrder', N'P') IS NOT NULL
    DROP PROCEDURE dbo.sp_ConfirmTempOrder;
GO
CREATE PROCEDURE dbo.sp_ConfirmTempOrder
    @TempOrderId   INT,
    @AdminUser     VARCHAR(100) = NULL,
    @NewOrderId    INT OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @t dbo.TempOrders;  -- placeholder; real columns read below

    BEGIN TRAN;

    DECLARE @CustomerId INT, @OrderByType NVARCHAR(20), @AddressId INT,
            @Note NVARCHAR(1000), @Contact NVARCHAR(250), @RequestNumber NVARCHAR(30),
            @Status NVARCHAR(30);

    SELECT @CustomerId   = CustomerId,
           @OrderByType  = OrderByType,
           @AddressId    = AddressId,
           @Note         = Note,
           @RequestNumber= RequestNumber,
           @Status       = Status,
           @Contact      = NULLIF(CONCAT(ContactName,
                               CASE WHEN ContactPhone IS NOT NULL THEN N', ' + ContactPhone ELSE N'' END), N'')
    FROM dbo.TempOrders WITH (UPDLOCK, HOLDLOCK)
    WHERE Id = @TempOrderId;

    IF @CustomerId IS NULL
    BEGIN
        RAISERROR('Temp order not found', 16, 1); ROLLBACK TRAN; RETURN;
    END
    IF @Status <> N'Placed Order'
    BEGIN
        RAISERROR('Temp order is not in Placed Order state', 16, 1); ROLLBACK TRAN; RETURN;
    END
    IF EXISTS (SELECT 1 FROM dbo.TempOrderItems WHERE TempOrderId = @TempOrderId AND (UnitPrice IS NULL OR UnitPrice < 0))
    BEGIN
        RAISERROR('Set a price on every item before confirming', 16, 1); ROLLBACK TRAN; RETURN;
    END

    DECLARE @Subtotal DECIMAL(18,2) =
        (SELECT ISNULL(SUM(ISNULL(LineTotal, Qty * UnitPrice)), 0)
         FROM dbo.TempOrderItems WHERE TempOrderId = @TempOrderId);

    /* Order number in the website's shape (HVO + yyyyMMddHHmmss + 4 digits) */
    DECLARE @OrderNumber NVARCHAR(30) =
        N'HVO' + FORMAT(GETDATE(), 'yyyyMMddHHmmss') + RIGHT('000' + CAST(ABS(CHECKSUM(NEWID())) % 10000 AS VARCHAR(4)), 4);

    INSERT INTO dbo.Orders
        (OrderNumber, CustomerId, TotalAmount, PaymentMethod, OrderStatus, OrderDate, AddressId,
         PlatformFee, GSTAmount, DeliveryCharge, DiscountAmount, OrderByType, OrderById, Subtotal,
         CreatedBy, OrderType, specialnoteseller, DeliveryTip, DonationAmount, PaymentStatus, Comment, RemainAmount)
    VALUES
        (@OrderNumber, @CustomerId, @Subtotal, N'Cash', N'Order Placed', GETDATE(), @AddressId,
         0, 0, 0, 0, @OrderByType, @CustomerId, @Subtotal,
         ISNULL(@AdminUser, N'CRM'), N'Offline', @Note, 0, 0, N'Unpaid',
         CASE WHEN @Contact IS NOT NULL THEN N'Contact: ' + @Contact ELSE NULL END, @Subtotal);

    SET @NewOrderId = CAST(SCOPE_IDENTITY() AS INT);

    INSERT INTO dbo.OrderItems (OrderId, ProductId, VariantId, Qty, Price, Total, DiscountAmount, ReturnedQty)
    SELECT @NewOrderId, ProductId, VariantId, Qty, UnitPrice, ISNULL(LineTotal, Qty * UnitPrice), 0, 0
    FROM dbo.TempOrderItems WHERE TempOrderId = @TempOrderId;

    INSERT INTO dbo.OrderStatusHistory (OrderId, Status, Remarks, CreatedDate)
    VALUES (@NewOrderId, N'Order Placed', N'Confirmed from request ' + @RequestNumber, GETDATE());

    UPDATE dbo.TempOrders
       SET Status = N'Confirmed', ConfirmedOrderId = @NewOrderId,
           UpdatedBy = @AdminUser, UpdatedDate = GETDATE()
     WHERE Id = @TempOrderId;

    COMMIT TRAN;
END
GO
