/**
 * Google Gemini helper for image + voice product search.
 *
 * The API key lives only on the server (config/env). The app never sees it: it
 * uploads a photo or a spoken sentence to our API, and we ask Gemini to name the
 * product, then run the normal text search with that name.
 */
import { env, geminiEnabled } from '../config/env';
import { HttpError } from './errors';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const UNAVAILABLE = new HttpError(502, 'AI_UNAVAILABLE', 'Search is temporarily unavailable. Please try again.');

type Part = { text: string } | { inline_data: { mime_type: string; data: string } };

/** One generateContent call → the model's plain-text answer (trimmed). Never leaks key or upstream detail. */
async function generate(parts: Part[], maxOutputTokens: number): Promise<string> {
  if (!geminiEnabled) throw new HttpError(501, 'NOT_CONFIGURED', 'AI search is not configured.');
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        // A generous ceiling so a little model "thinking" never starves the short answer.
        generationConfig: { maxOutputTokens },
      }),
    });
  } catch {
    throw UNAVAILABLE;
  }
  if (!res.ok) {
    // Log the status only — never the key, the photo or the model's error body.
    console.error(`[gemini] ${env.GEMINI_MODEL} returned ${res.status}`);
    throw UNAVAILABLE;
  }
  const data: any = await res.json().catch(() => null);
  const text: string = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
    .join('');
  return normalize(text);
}

/** Strip quotes/punctuation noise; treat the model's "NONE" sentinel as "nothing found". */
function normalize(text: string): string {
  const q = String(text).replace(/\s+/g, ' ').replace(/^["'`.\s]+|["'`.\s]+$/g, '').trim();
  if (!q || /^none$/i.test(q)) return '';
  return q.slice(0, 120);
}

/**
 * Identify the one product in a photo and return a short search query for it.
 * `crop` (optional) is "x,y,w,h" as fractions of the image — the box the user drew
 * around a single product; we pass it to the model as a spatial hint (no server-side
 * image cropping, so no native image dependency on the host).
 */
export async function captionProduct(imageBase64: string, mimeType: string, crop?: string | null): Promise<string> {
  const prompt =
    'You identify products for a hardware and building-materials store (tools, fittings, pipes, ' +
    'electricals, paints, fasteners, sanitaryware, etc.). Look at the image and reply with ONLY the ' +
    'search term a shopper would type to find this KIND of product in the store — the generic product ' +
    'type in 1 to 4 words (e.g. "one way switch", "ball valve", "wall putty", "pvc pipe", "cordless drill"). ' +
    'Do NOT include the brand name, model number, colour or size — only the product type, so the search ' +
    'returns all matching products. No sentence, no punctuation, no explanation. ' +
    'If no such product is visible, reply with exactly: NONE.' +
    (crop
      ? ` The user drew a box around the product they mean; it is the region x,y,width,height = ${crop} ` +
        '(fractions of the image from the top-left corner). Identify only the product inside that box.'
      : '');
  return generate([{ text: prompt }, { inline_data: { mime_type: mimeType, data: imageBase64 } }], 512);
}

/**
 * Pull the product the customer wants out of a spoken sentence (often Hindi / Hinglish),
 * e.g. "bhaiya tape hain kya" -> "tape", "nal hai kya" -> "tap".
 */
export async function voiceKeyword(transcript: string): Promise<string> {
  const prompt =
    'A customer searched a hardware store by voice, usually speaking Hindi or Hinglish. From their ' +
    'sentence, extract ONLY the product they are looking for, as a short search query of 1 to 4 words. ' +
    'Prefer the common English hardware term when one exists (e.g. nal/nul -> tap, batti -> bulb, ' +
    'taar -> wire, paip -> pipe). Drop filler words (bhaiya, bhai, hai, hain, kya, chahiye, dikhao, dedo). ' +
    'Keep any size or quantity the customer said. Reply with ONLY the query, no punctuation, no explanation. ' +
    'If no product is mentioned, reply with exactly: NONE.\n\n' +
    `Sentence: ${transcript}`;
  return generate([{ text: prompt }], 256);
}

// ---------------------------------------------------------------------------
// Chat with streaming + function calling (AI shopping assistant)
// ---------------------------------------------------------------------------

export type GPart =
  | { text: string }
  | { functionCall: { name: string; args?: Record<string, any> } }
  | { functionResponse: { name: string; response: Record<string, any> } };
export type GContent = { role: 'user' | 'model'; parts: any[] };
/** OpenAPI-subset schema for one tool the model may call. */
export type FunctionDeclaration = { name: string; description: string; parameters: Record<string, any> };
export type ChatUsage = { promptTokens: number; outputTokens: number; totalTokens: number };

/** Low-level: stream one streamGenerateContent call, invoking onChunk for each SSE data line. */
async function streamGemini(body: Record<string, any>, onChunk: (chunk: any) => void): Promise<void> {
  if (!geminiEnabled) throw new HttpError(501, 'NOT_CONFIGURED', 'AI is not configured.');
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/${encodeURIComponent(env.GEMINI_MODEL)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify(body),
    });
  } catch {
    throw UNAVAILABLE;
  }
  if (!res.ok || !res.body) {
    console.error(`[gemini chat] ${env.GEMINI_MODEL} returned ${res?.status}`);
    throw UNAVAILABLE;
  }
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:')) {
        const json = line.slice(5).trim();
        if (json && json !== '[DONE]') {
          try {
            onChunk(JSON.parse(json));
          } catch {
            /* ignore partial/non-JSON keep-alive lines */
          }
        }
      }
    }
  }
}

/** functionResponse.response must be a JSON object. */
const wrapResponse = (r: any): Record<string, any> => (r && typeof r === 'object' && !Array.isArray(r) ? r : { result: r });

/**
 * Run a chat turn with tool calling. Streams assistant text through `onDelta`, runs any tool the model
 * requests via `runTool`, and loops (max 5 rounds) until the model answers with no more tool calls.
 */
export async function geminiChat(opts: {
  system: string;
  /** Full conversation so far, ending with the new user message. */
  contents: GContent[];
  tools: FunctionDeclaration[];
  runTool: (name: string, args: Record<string, any>) => Promise<any>;
  onDelta: (text: string) => void;
  onToolStart?: (name: string, args: Record<string, any>) => void;
  maxRounds?: number;
}): Promise<{ text: string; usage: ChatUsage; toolsUsed: { name: string; args: Record<string, any>; result: any }[] }> {
  const { system, tools, runTool, onDelta, onToolStart } = opts;
  const maxRounds = opts.maxRounds ?? 5;
  const working: GContent[] = opts.contents.map(c => ({ role: c.role, parts: [...c.parts] }));
  const usage: ChatUsage = { promptTokens: 0, outputTokens: 0, totalTokens: 0 };
  const toolsUsed: { name: string; args: Record<string, any>; result: any }[] = [];
  let fullText = '';

  for (let round = 0; round < maxRounds; round++) {
    const parts: any[] = [];
    await streamGemini(
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: working,
        ...(tools.length ? { tools: [{ functionDeclarations: tools }], toolConfig: { functionCallingConfig: { mode: 'AUTO' } } } : {}),
        generationConfig: { maxOutputTokens: 2048 },
      },
      chunk => {
        for (const p of chunk?.candidates?.[0]?.content?.parts ?? []) {
          if (typeof p?.text === 'string' && p.text && !p.thought) {
            fullText += p.text;
            onDelta(p.text);
          }
          // Keep each part verbatim — this preserves the Gemini-3 thoughtSignature on functionCall/thought
          // parts; echoing the model turn back without it 400s the next request.
          parts.push(p);
        }
        const m = chunk?.usageMetadata;
        if (m) {
          usage.promptTokens = m.promptTokenCount ?? usage.promptTokens;
          usage.outputTokens = m.candidatesTokenCount ?? usage.outputTokens;
          usage.totalTokens = m.totalTokenCount ?? usage.totalTokens;
        }
      },
    );

    const calls = parts.filter(p => p && p.functionCall).map(p => p.functionCall as { name: string; args?: Record<string, any> });
    if (calls.length === 0) return { text: fullText, usage, toolsUsed };

    working.push({ role: 'model', parts });
    const responseParts: any[] = [];
    for (const fc of calls) {
      const args = fc.args ?? {};
      onToolStart?.(fc.name, args);
      let result: any;
      try {
        result = await runTool(fc.name, args);
      } catch (e) {
        result = { error: e instanceof HttpError ? e.code : 'TOOL_ERROR', message: e instanceof Error ? e.message : 'Tool failed' };
      }
      toolsUsed.push({ name: fc.name, args, result });
      responseParts.push({ functionResponse: { name: fc.name, response: wrapResponse(result) } });
    }
    working.push({ role: 'user', parts: responseParts });
  }
  return { text: fullText || 'Sorry, I could not finish that just now. Please try again.', usage, toolsUsed };
}
