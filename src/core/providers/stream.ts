// Byte-safe line splitting for NDJSON (Ollama) and Server-Sent Events (OpenAI-compatible).

export async function* lines(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      if (signal?.aborted) return;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        yield line;
      }
    }
    buffer += decoder.decode();
    if (buffer.length > 0) yield buffer.replace(/\r$/, '');
  } finally {
    reader.releaseLock();
    if (signal?.aborted) await body.cancel().catch(() => {});
  }
}

/** Yields the `data:` payload of each SSE event (multi-line data joined with \n). */
export async function* sseData(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string> {
  let data: string[] = [];
  for await (const line of lines(body, signal)) {
    if (line === '') {
      if (data.length) { yield data.join('\n'); data = []; }
    } else if (line.startsWith('data:')) {
      data.push(line.slice(5).replace(/^ /, ''));
    }
  }
  if (data.length) yield data.join('\n');
}

/** Splits `<think>…</think>` reasoning out of streamed text, even when tags are split across chunks. */
export class ThinkTagParser {
  private buffer = '';
  private inThink = false;

  feed(chunk: string): Array<{ type: 'text' | 'reasoning'; text: string }> {
    this.buffer += chunk;
    const out: Array<{ type: 'text' | 'reasoning'; text: string }> = [];
    while (true) {
      const tag = this.inThink ? '</think>' : '<think>';
      const idx = this.buffer.indexOf(tag);
      if (idx >= 0) {
        if (idx > 0) out.push({ type: this.inThink ? 'reasoning' : 'text', text: this.buffer.slice(0, idx) });
        this.buffer = this.buffer.slice(idx + tag.length);
        this.inThink = !this.inThink;
        continue;
      }
      // Hold back a possible partial tag at the end.
      let keep = 0;
      for (let k = Math.min(tag.length - 1, this.buffer.length); k > 0; k--) {
        if (tag.startsWith(this.buffer.slice(-k))) { keep = k; break; }
      }
      const emit = this.buffer.slice(0, this.buffer.length - keep);
      if (emit) out.push({ type: this.inThink ? 'reasoning' : 'text', text: emit });
      this.buffer = this.buffer.slice(this.buffer.length - keep);
      return out;
    }
  }

  flush(): Array<{ type: 'text' | 'reasoning'; text: string }> {
    const rest = this.buffer;
    this.buffer = '';
    return rest ? [{ type: this.inThink ? 'reasoning' : 'text', text: rest }] : [];
  }
}
