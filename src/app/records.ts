// Shapes of the encrypted records. Every record is AES-GCM sealed in IndexedDB; see core/db.ts.

import type { GenerationStats, RemoteServerConfig, RemoteServerSecrets } from '../core/types';
import type { BenchmarkRun } from '../core/local/engine';

export const T = {
  settings: 'settings',
  secret: 'secret',
  server: 'server',
  conversation: 'conversation',
  message: 'message',
  pal: 'pal',
  benchmark: 'benchmark',
  localModel: 'localModel',
} as const;

export type Theme = 'system' | 'light' | 'dark';

export interface AppSettings {
  id: 'settings';
  displayName: string;
  /** Seconds the app may stay hidden before it locks. 0 = immediately. */
  relockTimeout: number;
  /** Minutes of inactivity before the on-device model is unloaded. 0 = never. */
  autoUnloadMinutes: number;
  showReasoning: boolean;
  /** User-entered RAM, because browsers hide it. null = browser estimate. */
  memoryOverrideGB: number | null;
  defaultModelKey: string | null;
  theme: Theme;
  /** Enter sends (Shift+Enter = newline). */
  enterToSend: boolean;
}

export const RELOCK_OPTIONS: { seconds: number; label: string }[] = [
  { seconds: 0, label: 'Immediately' },
  { seconds: 60, label: 'After 1 minute' },
  { seconds: 300, label: 'After 5 minutes' },
  { seconds: 900, label: 'After 15 minutes' },
  { seconds: 3600, label: 'After 1 hour' },
];

export const defaultSettings = (displayName = ''): AppSettings => ({
  id: 'settings',
  displayName,
  relockTimeout: 0,
  autoUnloadMinutes: 5,
  showReasoning: true,
  memoryOverrideGB: null,
  defaultModelKey: null,
  theme: 'system',
  enterToSend: true,
});

export interface SecretRecord {
  id: 'hfToken';
  value: string;
}

export interface ServerRecord extends RemoteServerConfig {
  enabled: boolean;
  createdAt: number;
  secrets: RemoteServerSecrets;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  lastModelKey: string | null;
  palId: string | null;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  createdAt: number;
  modelKey: string | null;
  modelName: string | null;
  /** Ids of encrypted 'bytes' records (JPEG). */
  imageIds: string[];
  stats: GenerationStats | null;
  error: string | null;
}

export interface Pal {
  id: string;
  name: string;
  emoji: string;
  systemPrompt: string;
  defaultModelKey: string | null;
  createdAt: number;
}

export interface BenchmarkResult extends BenchmarkRun {
  id: string;
  date: number;
  modelName: string;
  quantization: string | null;
  sizeBytes: number;
  contextLength: number;
  threads: number;
  usesGPU: boolean;
  loadMs: number;
  device: string;
  /** JS heap / UA memory when the browser reports it. */
  peakMemoryBytes: number | null;
}
