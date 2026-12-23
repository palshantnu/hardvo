/**
 * AI shopping assistant (chat). Mounted at /api/v1/ai.
 *  - POST /ai/chat        Server-Sent Events: meta, status, delta, cards, action, done, error. Optional login.
 *  - POST /ai/tools/:name Runs one tool (logged-in). Used by the Phase 2 live call to execute the model's
 *                         function calls, and handy for testing the tool layer.
 * The model only ever reaches the fixed tool layer (lib/aiTools) — never the database directly.
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { optionalApp, requireApp, appUser } from '../lib/auth';
import { badRequest, HttpError, notConfigured, notFound } from '../lib/errors';
import { absolutizeMedia } from '../lib/media';
import { parse } from '../lib/validate';
import { aiEnabled } from '../config/env';
import { geminiChat, type GContent } from '../lib/gemini';
import { AI_TOOL_DECLS, CART_TOOLS, assistantSystemPrompt, runAiTool, type ToolCtx } from '../lib/aiTools';
import { checkLimits, getConversation, loadHistory, logUsage, maskPII, saveTurn } from '../lib/aiUsage';
import { isRequestUser } from '../lib/tempOrders';

export const aiRouter = Router();

// Steady a little tighter than the global limiter — the model loop can be several upstream calls per message.
const chatLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });

const STATUS_LABEL: Record<string, string> = {
  search_products: 'Searching products…',
  get_product: 'Checking the product…',
  view_cart: 'Opening your cart…',
  add_to_cart: 'Adding to cart…',
  update_cart_qty: 'Updating your cart…',
  remove_from_cart: 'Updating your cart…',
  prepare_checkout: 'Building your order summary…',
  go_to_checkout: 'Opening checkout…',
  my_orders: 'Looking up your orders…',
  track_order: 'Tracking your order…',
};

const chatBody = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: z.number().int().positive().optional(),
});

aiRouter.post('/chat', chatLimiter, optionalApp, async (req, res) => {
  if (!aiEnabled) throw notConfigured('The HARDVO assistant is not available right now.');
  const u = req.user?.kind === 'app' ? req.user : undefined;
  const body = parse(chatBody, req.body);

  // Daily + budget limits (logged-in users; a no-op until the AI tables exist).
  if (u) {
    const lim = await checkLimits(u.mobile);
    if (!lim.ok) throw new HttpError(429, 'AI_LIMIT', lim.message);
  }

  const showPrices = u ? !(await isRequestUser(u.mobile)) : true;
  const ctx: ToolCtx = { u, req, showPrices };

  const conversationId = u ? await getConversation(u.mobile, u.customerId, 'chat', body.conversationId) : null;
  const history = await loadHistory(conversationId);
  const userText = maskPII(body.message);
  const contents: GContent[] = [...history, { role: 'user', parts: [{ text: userText }] }];

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // don't let nginx/iisnode buffer the stream
  res.flushHeaders?.();
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send('meta', { conversationId });

  try {
    const result = await geminiChat({
      system: assistantSystemPrompt(ctx),
      contents,
      tools: AI_TOOL_DECLS,
      runTool: (name, args) => runAiTool(name, args, ctx),
      onDelta: text => send('delta', { text }),
      onToolStart: name => send('status', { tool: name, label: STATUS_LABEL[name] ?? 'Working…' }),
    });

    // Product cards + navigation actions, derived from the tools that actually ran.
    const cards: any[] = [];
    const actions: { type: string }[] = [];
    for (const t of result.toolsUsed) {
      if (t.name === 'search_products' && Array.isArray(t.result?.products)) cards.push(...t.result.products);
      else if (t.name === 'get_product' && t.result?.id) {
        cards.push({ id: t.result.id, name: t.result.name, brand: t.result.brand, image: t.result.image, hasVariants: t.result.hasVariants, inStock: t.result.inStock, price: t.result.price, mrp: t.result.mrp, priceOnRequest: t.result.priceOnRequest });
      }
      if (CART_TOOLS.has(t.name) && t.result?.ok) actions.push({ type: 'cart_updated' });
      if (t.name === 'go_to_checkout' && t.result?.ok) actions.push({ type: t.result.target === 'cart' ? 'open_cart' : 'open_checkout' });
    }
    const seen = new Set<number>();
    const uniqueCards = cards.filter(c => c && typeof c.id === 'number' && !seen.has(c.id) && !!seen.add(c.id));
    if (uniqueCards.length) send('cards', absolutizeMedia({ cards: uniqueCards }));
    const actionSeen = new Set<string>();
    for (const a of actions) if (!actionSeen.has(a.type)) (actionSeen.add(a.type), send('action', a));

    // Persistence / metering must never turn a finished reply into an error for the user.
    try {
      await saveTurn(conversationId, userText, result.text);
      if (u) await logUsage(u.mobile, conversationId, 'chat', result.usage);
    } catch (e) {
      console.error('[ai/chat] bookkeeping failed:', (e as Error)?.message);
    }
    send('done', { ok: true });
  } catch (e) {
    send('error', { code: e instanceof HttpError ? e.code : 'AI_ERROR', message: e instanceof Error ? e.message : 'Something went wrong. Please try again.' });
  } finally {
    res.end();
  }
});

// One tool call (live call forwards the model's function calls here; also useful for testing).
aiRouter.post('/tools/:name', requireApp, async (req, res) => {
  if (!aiEnabled) throw notConfigured('The HARDVO assistant is not available right now.');
  const name = String(req.params.name);
  if (!AI_TOOL_DECLS.some(d => d.name === name)) throw notFound('Unknown tool');
  const u = appUser(req);
  const showPrices = !(await isRequestUser(u.mobile));
  const args = (req.body && typeof req.body === 'object' && req.body.args && typeof req.body.args === 'object' ? req.body.args : req.body) ?? {};
  const result = await runAiTool(name, args, { u, req, showPrices });
  res.json(absolutizeMedia({ result }));
});
