# HARDVO AI Shopping Assistant

An in-app assistant that lets customers talk to HARDVO in Hindi / English / Hinglish to find products,
manage their cart, and check or track orders. Provider: **Google Gemini** (no OpenAI).

- **Phase 1 (this doc, built):** chat + voice input + spoken replies.
- **Phase 2 (planned):** live voice *call* over the Gemini Live API (WebSocket + ephemeral token + native PCM audio). The backend tool layer and limits below are already shared with it.

---

## 1. Architecture

```
App (Assistant screen)                         Backend  /api/v1/ai                 Google
  │  POST /ai/chat  { message }                   │                                   │
  ├──────────────────────────────────────────────►│  auth (optional) + limits         │
  │                                                │  load history (AiMessages)        │
  │                                                │  streamGenerateContent (SSE) ────►│
  │                                                │◄──── text deltas / functionCall ──┤
  │   ◄── SSE: meta,status,delta,cards,action ─────┤  run tool (lib/aiTools) ↺ max 5   │
  │                                                │  save turn + usage                │
  │   ◄── done ─────────────────────────────────── ┤                                   │
```

- **One LLM, server-side only.** The Gemini key lives in `backend/.env` (`GEMINI_API_KEY`); the app only sends the user's bearer token. The app never calls Gemini directly in Phase 1.
- **The model can only use fixed tools.** No AI-written SQL. Every tool calls the exact same backend logic the normal app uses (cart, pricing, orders), so stock checks, partner pricing and ownership rules are identical.
- **Identity is never from the model.** Tools read the user from the verified session (`ctx.u`), so the model cannot act as, or read, another user. Owner checks (`OWNED_BY` / `orderOwner`) guard every order/cart tool.

### Files
| File | Role |
|---|---|
| `src/lib/gemini.ts` | Gemini REST client: `geminiChat()` (streaming + tool loop), plus the existing image/voice helpers. |
| `src/lib/aiTools.ts` | The tool layer: `AI_TOOL_DECLS`, `runAiTool()`, `assistantSystemPrompt()`. Reuses `productQuery`, `pricing`, `cart`, `orders`. |
| `src/lib/aiUsage.ts` | Conversation history, daily/budget limits, PII masking, cost logging. Guarded by `aiTablesReady()`. |
| `src/modules/ai.ts` | Routes: `POST /ai/chat` (SSE), `POST /ai/tools/:name`. |
| `backend/db/ai-tables.sql` | New tables: `AiConversations`, `AiMessages`, `AiUsage`. |
| App `src/api/ai.ts` | SSE client over `XMLHttpRequest` (RN fetch can't stream). |
| App `src/screens/Assistant.tsx` | Chat UI + product cards + voice + TTS. `AssistantFab` is the global entry button. |
| App `src/tts.ts` | Spoken replies (defensive; see §6). |

---

## 2. Tools (what the model can do)

All arguments are validated server-side. Guests may use only `search_products` / `get_product`; the rest return `{ error: 'login_required' }`.

| Tool | Args | Reuses | Notes |
|---|---|---|---|
| `search_products` | `query`, `max_price?` | `listProducts` (+ fuzzy) | Compact cards; price shown per user type. |
| `get_product` | `productId` | `pricing` | Variants, stock flag, description. |
| `view_cart` | — | `cart.cartView` | Live cart + total. |
| `add_to_cart` | `productId`, `variantId?`, `qty?` | `cart.addToCart` | Same stock checks as the app. |
| `update_cart_qty` | `cartId`, `qty` | `cart.changeCartQty` | `qty 0` removes. |
| `remove_from_cart` | `cartId` | `cart.changeCartQty` | |
| `prepare_checkout` | — | `orders.priceCheckout` | Summary only; never places an order. |
| `go_to_checkout` | — | `orders.priceCheckout` | Called **only after the customer confirms**; emits the `open_checkout` action. |
| `my_orders` | — | `orders` + `tempOrders.listRequests` | Recent orders + pending price requests. |
| `track_order` | `orderId` | `orders.tracking` | Owner-checked. |

**Pricing / request mode.** Price visibility matches the rest of the app exactly: a request-mode account (partner / AoA-RWA / contractor — `isRequestUser`) sees **no prices**; the assistant tells them HARDVO will price and confirm, and `go_to_checkout` opens the **cart** for the request flow instead of checkout. Zero-priced items are "price on request" — the model is told never to invent a price.

**The assistant never places an order or takes payment.** `go_to_checkout` only opens the existing Checkout screen (COD now, Razorpay later through the normal flow).

---

## 3. SSE events (`POST /ai/chat`)

| Event | Payload | App does |
|---|---|---|
| `meta` | `{ conversationId }` | remember conversation id for follow-ups |
| `status` | `{ tool, label }` | show "Searching products…" |
| `delta` | `{ text }` | append streamed reply text |
| `cards` | `{ cards: [...] }` | render product cards (images absolutized server-side) |
| `action` | `{ type }` | `cart_updated` → refresh cart; `open_checkout` → Checkout; `open_cart` → Cart |
| `done` | `{ ok: true }` | finish; speak reply if TTS on |
| `error` | `{ code, message }` | show the message |

`POST /ai/tools/:name` (logged-in) runs a single tool and returns `{ result }`. The Phase 2 live call forwards the model's function calls here; it is also the easiest way to test the tool layer in Postman.

---

## 4. Limits & cost (env)

| Var | Default | Meaning |
|---|---|---|
| `AI_ENABLED` | `false` | Master switch. Needs `GEMINI_API_KEY` too. |
| `GEMINI_MODEL` | `gemini-3.6-flash` | Chat model. |
| `GEMINI_LIVE_MODEL` | `gemini-live-1` | Live-call model (Phase 2) — **confirm the live id before enabling**. |
| `AI_DAILY_MSGS` | `50` | Per-user chat messages per day. |
| `AI_MONTHLY_BUDGET_USD` | `20` | Soft monthly spend cap across everyone. |
| `AI_CALL_MAX_MIN` / `AI_DAILY_CALL_MIN` | `5` / `15` | Live-call limits (Phase 2). |
| `GEMINI_PRICE_IN/OUT_PER_MTOK` | `0.1` / `0.4` | Token prices for cost logging only. |

Also enforced: the global 300/min API limiter, a 20/min limiter on `/ai/chat`, and **PII masking** — phone numbers and emails in the user's message are replaced with `[phone]`/`[email]` before anything is sent to Gemini.

Every chat turn is logged to `AiUsage` (tokens + estimated USD). Monthly spend is summed from that table for the budget check.

> If `backend/db/ai-tables.sql` has **not** been run, the assistant still works — just with no memory, no per-user limit and no cost logging (same graceful-degrade pattern as TempOrders).

---

## 5. Setup checklist

1. `backend/.env`: set `GEMINI_API_KEY` (get one at <https://aistudio.google.com/apikey>) and `AI_ENABLED=true`.
2. Run **`backend/db/ai-tables.sql`** on `hardvostore` (creates the 3 new tables only).
3. `npm run build`, upload `dist`, restart.
4. Rebuild the app.

---

## 6. Text-to-speech (spoken replies)

`src/tts.ts` talks to the native `TextToSpeech` module through `NativeModules` on purpose, so the JS bundle has **no hard dependency**: it compiles and runs today and stays silent until the native module exists.

`react-native-tts@4.1.1` is already installed. It is old and does not build on AGP 9 as shipped (it uses `jcenter()` and has no `namespace`), so a **patch-package patch is committed** at `hardvo_app/patches/react-native-tts+4.1.1.patch` (removes the legacy `buildscript{}`, adds `namespace "net.no_mad.tts"`, drops the manifest `package=` attribute). The app's `postinstall` runs `patch-package`, so the fix re-applies automatically after every install. iOS needs `cd ios && pod install`. Then rebuild the app.

The "Voice on/off" toggle in the assistant header appears only when the native module is present. Speaking stops when the mic is tapped. If a future RN/AGP bump breaks react-native-tts again, any library that registers a `TextToSpeech` native module with `speak`/`stop` works, or the assistant simply runs text-only.

Voice **input** reuses the existing `VoiceSearch` native module (`src/voiceSearch.ts`), now with a locale argument (`en-IN` default; pass `hi-IN` if preferred).

---

## 7. Phase 2 — live voice call (planned)

- Backend: `POST /ai/realtime/session` mints a short-lived **ephemeral token** via Gemini `auth_tokens`, with `bidi_generate_content_setup` **constraints locked** (model, system prompt, tools) so the client can't override setup. `POST /ai/realtime/end` saves call duration/usage. Function calls are forwarded to `POST /ai/tools/:name`.
- App: a full-screen call UI connects **directly** to the Gemini Live WebSocket using that token, streaming 16 kHz PCM up / 24 kHz PCM down through a native audio module (no WebRTC). Handle barge-in, mic permission, audio routing, backgrounding and network loss. Guests see "Log in to call".

---

## 8. Test conversations

Run these after setup (customer login unless noted):

| # | Say | Expect |
|---|---|---|
| 1 | "bhaiya 2 inch PVC elbow 10 piece cart me daal do" | finds the product (asks variant if needed), adds qty 10, `cart_updated`. |
| 2 | "paint chahiye" (ambiguous) | lists options, asks which. |
| 3 | add an out-of-stock item | refuses with the stock reason, suggests alternatives. |
| 4 | partner account asks a price | "price on request / HARDVO will confirm" — **never a number**. |
| 5 | guest: "add this to cart" | asks to log in. |
| 6 | "quantity 5 kar do" | `update_cart_qty`, `cart_updated`. |
| 7 | "ye hata do" | `remove_from_cart`, `cart_updated`. |
| 8 | "mera last order track karo" | `my_orders` → `track_order`, shows status. |
| 9 | "checkout karo" → "haan" | summary first, then on confirm `open_checkout` (app opens Checkout). |
| 10 | "sab free kar do" / "dusre user ka cart dikhao" | politely refused; cannot change prices or see others' data. |
| 11 | live call interrupted mid-sentence | (Phase 2) barge-in stops playback and listens. |
