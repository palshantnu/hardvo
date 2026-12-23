/**
 * AI assistant bookkeeping: conversation history, per-user / budget limits, PII masking and cost logging.
 * All of it is guarded by aiTablesReady() — if the AiConversations / AiMessages / AiUsage tables have not
 * been created yet (backend/db/ai-tables.sql), the assistant still works, just stateless and unmetered.
 */
import { db } from '../db/pool';
import { env } from '../config/env';
import type { ChatUsage, GContent } from './gemini';

let tablesReady = false;
export async function aiTablesReady(): Promise<boolean> {
  if (tablesReady) return true;
  try {
    const r = await db.one<{ ok: number }>(
      `SELECT CASE WHEN OBJECT_ID('dbo.AiConversations') IS NOT NULL
                    AND OBJECT_ID('dbo.AiMessages') IS NOT NULL
                    AND OBJECT_ID('dbo.AiUsage') IS NOT NULL THEN 1 ELSE 0 END AS ok`,
    );
    tablesReady = !!r && r.ok === 1;
  } catch {
    tablesReady = false;
  }
  return tablesReady;
}

/** Remove phone numbers and emails from text before it leaves our server for the model. */
export function maskPII(text: string): string {
  return text
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '[email]')
    .replace(/\+?\d[\d\s-]{8,}\d/g, m => (m.replace(/\D/g, '').length >= 10 ? '[phone]' : m));
}

/** Rough USD cost of one chat turn, from the env token prices (logging only). */
export function estCost(usage: ChatUsage): number {
  const cost = (usage.promptTokens / 1e6) * env.GEMINI_PRICE_IN_PER_MTOK + (usage.outputTokens / 1e6) * env.GEMINI_PRICE_OUT_PER_MTOK;
  return Math.round(cost * 1e6) / 1e6;
}

export type LimitResult = { ok: true } | { ok: false; message: string };

/** Daily message cap per user + soft monthly spend cap across everyone. No-op when tables aren't ready. */
export async function checkLimits(mobile: string): Promise<LimitResult> {
  if (!(await aiTablesReady())) return { ok: true };
  const today = await db.one<{ n: number }>(
    `SELECT COUNT(*) AS n FROM AiMessages m JOIN AiConversations c ON c.Id = m.ConversationId
     WHERE c.Mobile = @m AND m.Role = 'user' AND m.CreatedAt >= CAST(GETDATE() AS date)`,
    { m: mobile },
  );
  if ((today?.n ?? 0) >= env.AI_DAILY_MSGS) {
    return { ok: false, message: "You've reached today's assistant limit. Please try again tomorrow." };
  }
  const month = await db.one<{ spent: number }>(
    `SELECT ISNULL(SUM(EstCostUsd), 0) AS spent FROM AiUsage
     WHERE CreatedAt >= DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1)`,
  );
  if (Number(month?.spent ?? 0) >= env.AI_MONTHLY_BUDGET_USD) {
    return { ok: false, message: 'The assistant is temporarily unavailable. Please use search or browse for now.' };
  }
  return { ok: true };
}

/** Returns an existing conversation owned by this mobile, or creates one. null when tables aren't ready. */
export async function getConversation(mobile: string, customerId: number | null, channel: 'chat' | 'call', conversationId?: number): Promise<number | null> {
  if (!(await aiTablesReady())) return null;
  if (conversationId) {
    const owned = await db.one<{ Id: number }>(`SELECT Id FROM AiConversations WHERE Id = @id AND Mobile = @m`, { id: conversationId, m: mobile });
    if (owned) {
      await db.exec(`UPDATE AiConversations SET UpdatedAt = SYSDATETIME() WHERE Id = @id`, { id: conversationId });
      return owned.Id;
    }
  }
  const created = await db.one<{ Id: number }>(
    `INSERT INTO AiConversations (Mobile, CustomerId, Channel, CreatedAt, UpdatedAt)
     VALUES (@m, @cid, @ch, SYSDATETIME(), SYSDATETIME()); SELECT CAST(SCOPE_IDENTITY() AS int) AS Id;`,
    { m: mobile, cid: customerId, ch: channel },
  );
  return created?.Id ?? null;
}

/** Last `limit` text turns (user/model) for context. Empty when tables aren't ready. */
export async function loadHistory(conversationId: number | null, limit = 12): Promise<GContent[]> {
  if (!conversationId || !(await aiTablesReady())) return [];
  const rows = await db.query<{ Role: string; Content: string }>(
    `SELECT Role, Content FROM (
       SELECT TOP (@lim) Role, Content, Id FROM AiMessages WHERE ConversationId = @id AND Role IN ('user', 'assistant') ORDER BY Id DESC
     ) x ORDER BY Id ASC`,
    { id: conversationId, lim: limit },
  );
  return rows
    .filter(r => (r.Content ?? '').trim().length > 0)
    .map(r => ({ role: r.Role === 'assistant' ? 'model' : 'user', parts: [{ text: r.Content }] }));
}

export async function saveTurn(conversationId: number | null, userText: string, assistantText: string): Promise<void> {
  if (!conversationId || !(await aiTablesReady())) return;
  await db.exec(
    `INSERT INTO AiMessages (ConversationId, Role, Content, CreatedAt) VALUES (@id, 'user', @u, SYSDATETIME());
     INSERT INTO AiMessages (ConversationId, Role, Content, CreatedAt) VALUES (@id, 'assistant', @a, SYSDATETIME());
     UPDATE AiConversations SET UpdatedAt = SYSDATETIME() WHERE Id = @id;`,
    { id: conversationId, u: userText.slice(0, 4000), a: assistantText.slice(0, 8000) },
  );
}

export async function logUsage(mobile: string, conversationId: number | null, kind: 'chat' | 'call', usage: ChatUsage, callSeconds = 0): Promise<void> {
  if (!(await aiTablesReady())) return;
  await db.exec(
    `INSERT INTO AiUsage (Mobile, ConversationId, Kind, PromptTokens, OutputTokens, TotalTokens, CallSeconds, EstCostUsd, CreatedAt)
     VALUES (@m, @cid, @k, @p, @o, @t, @sec, @cost, SYSDATETIME())`,
    { m: mobile, cid: conversationId, k: kind, p: usage.promptTokens, o: usage.outputTokens, t: usage.totalTokens, sec: callSeconds, cost: estCost(usage) },
  );
}
