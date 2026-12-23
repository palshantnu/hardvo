/*
 * HARDVO AI shopping assistant — new tables only (no changes to existing tables).
 * Run once on the `hardvostore` database. Safe to re-run: every object is guarded.
 *
 * Keyed by Mobile (the verified login number), like TempOrders, so a partner's Customer and
 * Employees rows map to the same history. The assistant works without these tables too, but
 * then it has no memory, no per-user limit and no cost logging.
 */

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
