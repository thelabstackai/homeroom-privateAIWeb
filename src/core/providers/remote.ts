import { toBase64 } from '../crypto';
import { LLMError, modelKey, type ChatDelta, type ChatMessage, type GenerationOptions, type GenerationStats, type LLMProvider, type ModelDescriptor, type RemoteServerConfig, type RemoteServerSecrets } from '../types';
import { mapFetchError, request } from './remoteHttp';
import { lines, sseData, ThinkTagParser } from './stream';

const VISION_HINTS = ['llava', 'vision', 'vl', 'gemma3', 'gemma-3', 'minicpm-v', 'moondream', 'pixtral', 'qwen2.5vl', 'qwen2.5-vl', 'llama3.2-vision', 'smolvlm', 'mistral-small3'];
export const looksVision = (id: string) => VISION_HINTS.some((h) => id.toLowerCase().includes(h));

function emitText(parser: ThinkTagParser, text: string): ChatDelta[] {
  return parser.feed(text).map((p) => ({ type: p.type, text: p.text }));
}

/** Ollama native API: /api/tags, /api/chat (NDJSON), base64 `images`. */
export class OllamaProvider implements LLMProvider {
  readonly kind = 'ollama' as const;
  constructor(private config: RemoteServerConfig, private secrets?: RemoteServerSecrets) {}
  get id() { return this.config.id; }
  get displayName() { return this.config.name; }

  async listModels(signal?: AbortSignal): Promise<ModelDescriptor[]> {
    const res = await request(this.config, this.secrets, 'api/tags', { signal, timeoutMs: 15_000 });
    const json = (await res.json()) as { models?: Array<{ name: string; size?: number; details?: { quantization_level?: string; parameter_size?: string; families?: string[] } }> };
    return (json.models ?? []).map((m) => ({
      key: modelKey(this.id, m.name),
      providerId: this.id,
      modelId: m.name,
      displayName: m.name,
      kind: 'ollama',
      supportsVision: looksVision(m.name) || (m.details?.families ?? []).some((f) => f === 'clip' || f === 'mllama'),
      sizeBytes: m.size,
      quantization: m.details?.quantization_level,
      parameterSize: m.details?.parameter_size,
    }));
  }

  async *streamChat(messages: ChatMessage[], model: ModelDescriptor, o: GenerationOptions, signal: AbortSignal): AsyncGenerator<ChatDelta> {
    const options: Record<string, unknown> = {};
    if (o.temperature !== undefined) options.temperature = o.temperature;
    if (o.topP !== undefined) options.top_p = o.topP;
    if (o.topK !== undefined) options.top_k = o.topK;
    if (o.minP !== undefined) options.min_p = o.minP;
    if (o.repeatPenalty !== undefined) options.repeat_penalty = o.repeatPenalty;
    if (o.maxTokens !== undefined) options.num_predict = o.maxTokens;
    if (o.contextLength !== undefined) options.num_ctx = o.contextLength;
    if (o.stop?.length) options.stop = o.stop;
    const body = {
      model: model.modelId,
      stream: true,
      options,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.images?.length ? { images: m.images.map((i) => toBase64(i.data)) } : {}),
      })),
    };
    const res = await request(this.config, this.secrets, 'api/chat', { body, signal });
    if (!res.body) throw new LLMError('decoding', 'Empty response from server.');
    const parser = new ThinkTagParser();
    try {
      for await (const line of lines(res.body, signal)) {
        if (!line.trim()) continue;
        let chunk: { message?: { content?: string; thinking?: string }; done?: boolean; error?: string; done_reason?: string;
          prompt_eval_count?: number; prompt_eval_duration?: number; eval_count?: number; eval_duration?: number };
        try { chunk = JSON.parse(line); } catch { throw new LLMError('decoding', 'The server sent an unreadable response.'); }
        if (chunk.error) throw new LLMError('server', chunk.error);
        if (chunk.message?.thinking) yield { type: 'reasoning', text: chunk.message.thinking };
        if (chunk.message?.content) yield* emitText(parser, chunk.message.content);
        if (chunk.done) {
          yield* parser.flush();
          const stats: GenerationStats = {
            promptTokens: chunk.prompt_eval_count,
            completionTokens: chunk.eval_count,
            promptTokensPerSecond: chunk.prompt_eval_count && chunk.prompt_eval_duration ? chunk.prompt_eval_count / (chunk.prompt_eval_duration / 1e9) : undefined,
            tokensPerSecond: chunk.eval_count && chunk.eval_duration ? chunk.eval_count / (chunk.eval_duration / 1e9) : undefined,
            finishReason: chunk.done_reason,
          };
          yield { type: 'done', stats };
          return;
        }
      }
    } catch (e) {
      throw mapFetchError(e, signal);
    }
    if (signal.aborted) throw new LLMError('cancelled', 'Cancelled.');
    yield* parser.flush();
    yield { type: 'done', stats: {} };
  }
}

/** OpenAI-compatible (vLLM, llama-server, LM Studio…): /v1/models, /v1/chat/completions (SSE). */
export class OpenAICompatibleProvider implements LLMProvider {
  readonly kind = 'openai' as const;
  constructor(private config: RemoteServerConfig, private secrets?: RemoteServerSecrets) {}
  get id() { return this.config.id; }
  get displayName() { return this.config.name; }

  async listModels(signal?: AbortSignal): Promise<ModelDescriptor[]> {
    const res = await request(this.config, this.secrets, 'v1/models', { signal, timeoutMs: 15_000 });
    const json = (await res.json()) as { data?: Array<{ id: string; max_model_len?: number }> };
    return (json.data ?? []).map((m) => ({
      key: modelKey(this.id, m.id),
      providerId: this.id,
      modelId: m.id,
      displayName: m.id.split('/').pop() ?? m.id,
      kind: 'openai',
      supportsVision: looksVision(m.id),
      contextLength: m.max_model_len,
    }));
  }

  async *streamChat(messages: ChatMessage[], model: ModelDescriptor, o: GenerationOptions, signal: AbortSignal): AsyncGenerator<ChatDelta> {
    const body: Record<string, unknown> = {
      model: model.modelId,
      stream: true,
      stream_options: { include_usage: true },
      messages: messages.map((m) => m.images?.length
        ? { role: m.role, content: [{ type: 'text', text: m.content }, ...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mimeType};base64,${toBase64(i.data)}` } }))] }
        : { role: m.role, content: m.content }),
    };
    if (o.temperature !== undefined) body.temperature = o.temperature;
    if (o.topP !== undefined) body.top_p = o.topP;
    if (o.maxTokens !== undefined) body.max_tokens = o.maxTokens;
    if (o.stop?.length) body.stop = o.stop;
    const res = await request(this.config, this.secrets, 'v1/chat/completions', { body, signal });
    if (!res.body) throw new LLMError('decoding', 'Empty response from server.');
    const parser = new ThinkTagParser();
    let finishReason: string | undefined;
    let usage: { prompt_tokens?: number; completion_tokens?: number } | undefined;
    let firstToken: number | undefined;
    try {
      for await (const data of sseData(res.body, signal)) {
        if (data === '[DONE]') break;
        let chunk: { choices?: Array<{ delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null }; finish_reason?: string | null }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } };
        try { chunk = JSON.parse(data); } catch { continue; }
        if (chunk.error) throw new LLMError('server', chunk.error.message ?? 'Server error');
        if (chunk.usage) usage = chunk.usage;
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        const reasoning = choice.delta?.reasoning_content ?? choice.delta?.reasoning;
        if (reasoning) yield { type: 'reasoning', text: reasoning };
        if (choice.delta?.content) {
          firstToken ??= performance.now();
          yield* emitText(parser, choice.delta.content);
        }
        if (choice.finish_reason) finishReason = choice.finish_reason;
      }
    } catch (e) {
      throw mapFetchError(e, signal);
    }
    if (signal.aborted) throw new LLMError('cancelled', 'Cancelled.');
    yield* parser.flush();
    const genSeconds = firstToken !== undefined ? (performance.now() - firstToken) / 1000 : undefined;
    yield {
      type: 'done',
      stats: {
        promptTokens: usage?.prompt_tokens,
        completionTokens: usage?.completion_tokens,
        tokensPerSecond: usage?.completion_tokens && genSeconds ? usage.completion_tokens / Math.max(genSeconds, 0.001) : undefined,
        finishReason,
      },
    };
  }
}

export function makeRemoteProvider(config: RemoteServerConfig, secrets?: RemoteServerSecrets): LLMProvider {
  return config.kind === 'ollama' ? new OllamaProvider(config, secrets) : new OpenAICompatibleProvider(config, secrets);
}
