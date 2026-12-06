// The on-device engine: llama.cpp compiled to WebAssembly (wllama), WebGPU when available.
// One model is loaded at a time; one generation runs at a time.

import type { ChatCompletionMessage, ChatCompletionMessageContent, Wllama as WllamaType } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';
import { LLMError, type ChatDelta, type ChatMessage, type GenerationOptions, type GenerationStats } from '../types';
import { ThinkTagParser } from '../providers/stream';
import type { LocalModelSettings } from '../models/localModel';
import { fitToContext } from './contextFit';

export interface EngineLoadSpec {
  id: string;
  name: string;
  model: Blob;
  mmproj?: Blob;
  settings: LocalModelSettings;
}

export interface LoadedModelInfo {
  id: string;
  name: string;
  contextLength: number;
  supportsVision: boolean;
  usesGPU: boolean;
  threads: number;
  loadMs: number;
}

export interface EngineState {
  loaded: LoadedModelInfo | null;
  loadingId: string | null;
  generating: boolean;
}

export interface BenchmarkRun {
  ppTokensPerSecond: number;
  tgTokensPerSecond: number;
  ppTokens: number;
  tgTokens: number;
}

function hasWebGPU(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

function defaultThreads(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(8, cores - 1));
}

function friendlyLoadError(e: unknown): LLMError {
  const msg = e instanceof Error ? e.message : String(e);
  if (/memory|OOM|allocate|RangeError/i.test(msg)) {
    return new LLMError('modelLoadFailed', 'The model doesn’t fit in this browser’s memory. Try a smaller model, a smaller context size, or close other tabs.');
  }
  return new LLMError('modelLoadFailed', `The model couldn’t be loaded: ${msg}`);
}

export class LocalEngine {
  private wllama: WllamaType | null = null;
  private loadedInfo: LoadedModelInfo | null = null;
  private loadingId: string | null = null;
  private loadPromise: Promise<LoadedModelInfo> | null = null;
  private generating = false;
  private queue: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();
  private snapshot: EngineState = { loaded: null, loadingId: null, generating: false };

  // ---- observable state (useSyncExternalStore-compatible) ----

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = (): EngineState => this.snapshot;

  private emit() {
    this.snapshot = { loaded: this.loadedInfo, loadingId: this.loadingId, generating: this.generating };
    this.listeners.forEach((fn) => fn());
  }

  get loaded(): LoadedModelInfo | null {
    return this.loadedInfo;
  }

  // ---- load / unload ----

  /** Loads a model (replacing the current one). Concurrent calls for the same id share one load. */
  async load(spec: EngineLoadSpec): Promise<LoadedModelInfo> {
    if (this.loadedInfo?.id === spec.id) return this.loadedInfo;
    if (this.loadPromise && this.loadingId === spec.id) return this.loadPromise;
    if (this.loadPromise) await this.loadPromise.catch(() => undefined);
    this.loadPromise = this.doLoad(spec);
    try {
      return await this.loadPromise;
    } finally {
      this.loadPromise = null;
    }
  }

  private async doLoad(spec: EngineLoadSpec): Promise<LoadedModelInfo> {
    await this.waitIdle();
    await this.unload();
    this.loadingId = spec.id;
    this.emit();
    const started = performance.now();
    try {
      const { Wllama, LogLevel } = await import('@wllama/wllama');
      // No setCompat(): the compat build would be fetched from a CDN. Browsers without JSPI run the
      // standard build on the CPU, which is slower but keeps everything on this origin.
      const w = new Wllama({ default: wasmUrl }, { suppressNativeLog: true });
      const s = spec.settings;
      const threads = s.threads ?? defaultThreads();
      const useGPU = s.gpuLayers !== 0 && hasWebGPU();
      await w.loadModel(spec.mmproj ? [spec.model, spec.mmproj] : [spec.model], {
        n_ctx: s.contextLength,
        n_gpu_layers: s.gpuLayers === null ? undefined : s.gpuLayers,
        n_threads: threads,
        chat_template: s.chatTemplateOverride ?? undefined,
        jinja: true,
        // Keep <think>…</think> in the content; ThinkTagParser splits it out like for remote servers.
        reasoning_format: 'none',
        log_level: LogLevel.ERROR,
      });
      this.wllama = w;
      const ctx = w.getLoadedContextInfo();
      this.loadedInfo = {
        id: spec.id,
        name: spec.name,
        contextLength: ctx.n_ctx,
        supportsVision: !!spec.mmproj && w.supportInputModality('image'),
        usesGPU: useGPU,
        threads,
        loadMs: performance.now() - started,
      };
      return this.loadedInfo;
    } catch (e) {
      await this.unload();
      throw friendlyLoadError(e);
    } finally {
      this.loadingId = null;
      this.emit();
    }
  }

  /** Frees the model and its memory. Abort any running generation first. */
  async unload(): Promise<void> {
    const w = this.wllama;
    this.wllama = null;
    this.loadedInfo = null;
    this.emit();
    if (w) await w.exit().catch(() => undefined);
  }

  private async waitIdle() {
    await this.queue.catch(() => undefined);
  }

  /** Serializes work on the single model context. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  // ---- generation ----

  async *generate(messages: ChatMessage[], options: GenerationOptions, signal: AbortSignal): AsyncGenerator<ChatDelta> {
    const info = this.loadedInfo;
    const w = this.wllama;
    if (!info || !w) throw new LLMError('modelNotFound', 'No on-device model is loaded.');
    if (messages.some((m) => m.images?.length) && !info.supportsVision) {
      throw new LLMError('visionNotSupported', 'This model can’t read images. Download a vision model (with its projector) to attach photos.');
    }
    const maxTokens = options.maxTokens ?? 1024;
    const fitted = fitToContext(messages, info.contextLength, Math.min(maxTokens, Math.floor(info.contextLength / 2)) + 16);

    const chunks: ChatDelta[] = [];
    let wake: (() => void) | null = null;
    let finished = false;
    let failure: unknown = null;
    const push = (d: ChatDelta) => { chunks.push(d); wake?.(); };

    const run = this.exclusive(async () => {
      if (this.wllama !== w) throw new LLMError('modelNotFound', 'The model was unloaded.');
      this.generating = true;
      this.emit();
      const parser = new ThinkTagParser();
      const stats: GenerationStats = {};
      try {
        const stream = await w.createChatCompletion({
          messages: fitted.map(toWllamaMessage),
          stream: true,
          abortSignal: signal,
          temperature: options.temperature,
          top_p: options.topP,
          top_k: options.topK,
          min_p: options.minP,
          penalty_repeat: options.repeatPenalty,
          max_tokens: maxTokens,
        });
        for await (const chunk of stream) {
          if (signal.aborted) break;
          const choice = chunk.choices[0];
          const text = choice?.delta.content;
          if (text) parser.feed(text).forEach((p) => push(p));
          if (choice?.finish_reason) stats.finishReason = choice.finish_reason;
          if (chunk.timings) {
            stats.promptTokens = chunk.timings.prompt_n;
            stats.completionTokens = chunk.timings.predicted_n;
            stats.promptTokensPerSecond = chunk.timings.prompt_per_second;
            stats.tokensPerSecond = chunk.timings.predicted_per_second;
          }
        }
        parser.flush().forEach((p) => push(p));
        push({ type: 'done', stats });
      } finally {
        this.generating = false;
        this.emit();
      }
    });
    run.then(() => { finished = true; wake?.(); }, (e) => { failure = e; finished = true; wake?.(); });

    while (true) {
      if (chunks.length) {
        yield chunks.shift()!;
        continue;
      }
      if (finished) break;
      await new Promise<void>((r) => { wake = r; });
      wake = null;
    }
    if (failure) {
      if (signal.aborted) throw new LLMError('cancelled', 'Stopped.');
      throw mapGenerationError(failure);
    }
  }

  /** llama-bench-style run: prompt processing over ~ppTokens, then tgTokens generated. */
  async benchmark(ppTokens: number, tgTokens: number, signal?: AbortSignal): Promise<BenchmarkRun> {
    const w = this.wllama;
    if (!w) throw new LLMError('modelNotFound', 'No on-device model is loaded.');
    return this.exclusive(async () => {
      this.generating = true;
      this.emit();
      try {
        // Roughly one token per word for this filler text.
        const prompt = Array.from({ length: ppTokens }, (_, i) => ['the', 'quick', 'brown', 'fox', 'jumps', 'over', 'a', 'lazy', 'dog'][i % 9]).join(' ');
        const res = await w.createCompletion({ prompt, max_tokens: tgTokens, temperature: 0, abortSignal: signal, cache_prompt: false } as Parameters<WllamaType['createCompletion']>[0] & { stream?: false });
        const t = res.timings;
        if (!t) throw new Error('No timings returned');
        return { ppTokensPerSecond: t.prompt_per_second, tgTokensPerSecond: t.predicted_per_second, ppTokens: t.prompt_n, tgTokens: t.predicted_n };
      } finally {
        this.generating = false;
        this.emit();
      }
    });
  }
}

function toWllamaMessage(m: ChatMessage): ChatCompletionMessage {
  if (m.role === 'user' && m.images?.length) {
    const parts: ChatCompletionMessageContent[] = m.images.map((img) => ({ type: 'image', data: img.data.slice().buffer as ArrayBuffer }));
    parts.push({ type: 'text', text: m.content });
    return { role: 'user', content: parts };
  }
  return { role: m.role, content: m.content } as ChatCompletionMessage;
}

function mapGenerationError(e: unknown): LLMError {
  if (e instanceof LLMError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  if (/context|n_ctx|kv cache/i.test(msg)) {
    return new LLMError('contextOverflow', 'The conversation is longer than the model’s context window. Start a new chat or increase the context size.');
  }
  return new LLMError('server', `On-device generation failed: ${msg}`);
}
