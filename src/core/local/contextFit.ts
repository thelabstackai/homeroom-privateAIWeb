import { LLMError, type ChatMessage } from '../types';

/** Conservative token estimate (≈3 chars/token, plus per-message and per-image overhead). */
export function estimateTokens(m: ChatMessage): number {
  return Math.ceil(m.content.length / 3) + 8 + (m.images?.length ?? 0) * 768;
}

/**
 * Drops the oldest non-system turns until the prompt fits `nCtx - reserve` tokens.
 * The system message and the latest message are always kept; if they alone don't fit → contextOverflow.
 */
export function fitToContext(messages: ChatMessage[], nCtx: number, reserve: number): ChatMessage[] {
  const budget = nCtx - reserve;
  const system = messages[0]?.role === 'system' ? messages[0] : undefined;
  const rest = system ? messages.slice(1) : messages.slice();
  const last = rest.pop();
  if (!last) return messages;
  let used = (system ? estimateTokens(system) : 0) + estimateTokens(last);
  if (used > budget) {
    throw new LLMError('contextOverflow', 'This message is longer than the model’s context window. Shorten it, or increase the context size in the model settings.');
  }
  const kept: ChatMessage[] = [];
  for (let i = rest.length - 1; i >= 0; i--) {
    const m = rest[i]!;
    const t = estimateTokens(m);
    if (used + t > budget) break;
    used += t;
    kept.unshift(m);
  }
  // Don't start the history with an orphaned assistant reply.
  while (kept[0]?.role === 'assistant') kept.shift();
  return [...(system ? [system] : []), ...kept, last];
}
