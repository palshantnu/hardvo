-- HARDVO push notifications — one NEW table (never alters existing tables).
-- Run once on the hardvostore database. The backend degrades gracefully if this table is absent.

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
