// Shared contracts — the web twin of HomeroomCore/LLM/LLMProvider.swift.

export type ProviderKind = 'local' | 'ollama' | 'openai';
export const providerKindLabel: Record<ProviderKind, string> = {
  local: 'On this device',
  ollama: 'Ollama',
  openai: 'vLLM / OpenAI-compatible',
};

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatImage {
  /** JPEG bytes */
  data: Uint8Array;
  mimeType: string;
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  images?: ChatImage[];
}

export interface GenerationStats {
  promptTokens?: number;
  completionTokens?: number;
  promptTokensPerSecond?: number;
  tokensPerSecond?: number;
  finishReason?: string;
}

export type ChatDelta =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'done'; stats: GenerationStats };

export interface GenerationOptions {
  temperature?: number;
  topP?: number;
  topK?: number;
  minP?: number;
  repeatPenalty?: number;
  maxTokens?: number;
  contextLength?: number;
  stop?: string[];
}

export interface ModelDescriptor {
  /** `${providerId}::${modelId}` */
  key: string;
  providerId: string;
  modelId: string;
  displayName: string;
  kind: ProviderKind;
  supportsVision: boolean;
  sizeBytes?: number;
  quantization?: string;
  contextLength?: number;
  parameterSize?: string;
}

export function modelKey(providerId: string, modelId: string): string {
  return `${providerId}::${modelId}`;
}

export interface LLMProvider {
  /** 'local' or the server id */
  readonly id: string;
  readonly displayName: string;
  readonly kind: ProviderKind;
  listModels(signal?: AbortSignal): Promise<ModelDescriptor[]>;
  /** Streams the reply. Abort `signal` to cancel. Ends after a 'done' delta, or throws LLMError. */
  streamChat(messages: ChatMessage[], model: ModelDescriptor, options: GenerationOptions, signal: AbortSignal): AsyncIterable<ChatDelta>;
}

export type LLMErrorCode =
  | 'invalidURL' | 'insecureURL' | 'unauthorized' | 'notFound' | 'server' | 'network' | 'cors'
  | 'decoding' | 'modelNotFound' | 'visionNotSupported' | 'modelLoadFailed' | 'contextOverflow' | 'cancelled';

export class LLMError extends Error {
  constructor(public readonly code: LLMErrorCode, message: string) {
    super(message);
    this.name = 'LLMError';
  }
}

export type ServerAuth = 'none' | 'bearer' | 'cloudflareAccess';

export interface RemoteServerConfig {
  id: string;
  name: string;
  baseURL: string;
  kind: 'ollama' | 'openai';
  auth: ServerAuth;
}

export interface RemoteServerSecrets {
  bearerToken?: string;
  cfAccessClientId?: string;
  cfAccessClientSecret?: string;
}
