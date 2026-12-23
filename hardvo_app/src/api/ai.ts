/**
 * AI assistant chat over Server-Sent Events. React Native's fetch can't stream a response body, so we
 * read XMLHttpRequest.responseText as it grows and parse the SSE events out of it. The provider key stays
 * on the server; we only send the user's bearer token.
 */
import { API_BASE } from './config';
import { getSession } from './client';

export type AiCard = {
  id: number;
  name: string;
  brand?: string | null;
  image?: string | null;
  price?: number | null;
  mrp?: number | null;
  priceOnRequest?: boolean;
  hasVariants?: boolean;
  inStock?: boolean;
  priceShown?: boolean;
};
export type AiAction = { type: 'cart_updated' | 'open_checkout' | 'open_cart' | string };

export type AiHandlers = {
  onMeta?: (m: { conversationId: number | null }) => void;
  onStatus?: (s: { tool: string; label: string }) => void;
  onDelta?: (text: string) => void;
  onCards?: (cards: AiCard[]) => void;
  onAction?: (a: AiAction) => void;
  onDone?: () => void;
  onError?: (e: { code: string; message: string }) => void;
};

export function aiChat(message: string, conversationId: number | null, h: AiHandlers): { abort: () => void } {
  const xhr = new XMLHttpRequest();
  xhr.open('POST', `${API_BASE}/ai/chat`);
  xhr.setRequestHeader('Content-Type', 'application/json');
  xhr.setRequestHeader('Accept', 'text/event-stream');
  const token = getSession()?.accessToken;
  if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    h.onDone?.();
  };

  const dispatch = (event: string, d: any) => {
    switch (event) {
      case 'meta': h.onMeta?.(d); break;
      case 'status': h.onStatus?.(d); break;
      case 'delta': h.onDelta?.(d.text ?? ''); break;
      case 'cards': h.onCards?.(d.cards ?? []); break;
      case 'action': h.onAction?.(d); break;
      case 'done': finish(); break;
      case 'error': h.onError?.(d); finish(); break;
    }
  };

  let buffer = '';
  const handleChunk = (text: string) => {
    buffer += text;
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const rawEvent = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let event = 'message';
      let data = '';
      for (const line of rawEvent.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) continue;
      try {
        dispatch(event, JSON.parse(data));
      } catch {
        /* ignore a partial/non-JSON line */
      }
    }
  };

  let offset = 0;
  const consume = () => {
    const text = xhr.responseText.slice(offset);
    offset = xhr.responseText.length;
    if (text) handleChunk(text);
  };

  xhr.onprogress = () => {
    if (xhr.status === 200) consume();
  };
  xhr.onload = () => {
    if (xhr.status === 200) {
      consume();
      finish();
      return;
    }
    // Pre-stream failure (limit, not configured, bad request): the body is a JSON error, not SSE.
    let err = { code: 'AI_ERROR', message: 'The assistant is unavailable right now.' };
    try {
      const j = JSON.parse(xhr.responseText);
      if (j?.error) err = { code: j.error.code ?? 'AI_ERROR', message: j.error.message ?? err.message };
    } catch {
      /* keep default */
    }
    h.onError?.(err);
    finish();
  };
  xhr.onerror = () => {
    h.onError?.({ code: 'NETWORK', message: 'Cannot reach HARDVO. Check your internet connection.' });
    finish();
  };

  xhr.send(JSON.stringify({ message, ...(conversationId ? { conversationId } : {}) }));
  return { abort: () => xhr.abort() };
}
