// On-device model records (stored encrypted, type 'localModel') and their per-model settings.

import type { RecommendedModel } from './catalog';
import type { HFFile, HFRepoDetail } from './hf';
import { resolveURL } from './hf';

export interface LocalModelSettings {
  contextLength: number;
  /** null = automatic (WebGPU when available). 0 = CPU only. */
  gpuLayers: number | null;
  /** null = automatic (hardware concurrency, capped). */
  threads: number | null;
  temperature: number;
  topP: number;
  topK: number;
  minP: number;
  repeatPenalty: number;
  maxTokens: number;
  chatTemplateOverride: string | null;
  systemPrompt: string | null;
}

export const DEFAULT_MODEL_SETTINGS: Readonly<LocalModelSettings> = Object.freeze({
  contextLength: 4096,
  gpuLayers: null,
  threads: null,
  temperature: 0.7,
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.1,
  maxTokens: 1024,
  chatTemplateOverride: null,
  systemPrompt: null,
});

/** Clamps every field into a safe range (values come from a form). */
export function sanitizeSettings(s: LocalModelSettings, trainedContext?: number): LocalModelSettings {
  const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const d = DEFAULT_MODEL_SETTINGS;
  const maxCtx = trainedContext && trainedContext > 0 ? Math.min(trainedContext, 131_072) : 32_768;
  const text = (v: string | null) => (v && v.trim() ? v : null);
  return {
    contextLength: Math.round(clamp(s.contextLength, 512, maxCtx, d.contextLength)),
    gpuLayers: s.gpuLayers === null ? null : Math.round(clamp(s.gpuLayers, 0, 999, 0)),
    threads: s.threads === null ? null : Math.round(clamp(s.threads, 1, 32, 4)),
    temperature: clamp(s.temperature, 0, 2, d.temperature),
    topP: clamp(s.topP, 0, 1, d.topP),
    topK: Math.round(clamp(s.topK, 0, 200, d.topK)),
    minP: clamp(s.minP, 0, 1, d.minP),
    repeatPenalty: clamp(s.repeatPenalty, 0.5, 2, d.repeatPenalty),
    maxTokens: Math.round(clamp(s.maxTokens, 16, 32_768, d.maxTokens)),
    chatTemplateOverride: text(s.chatTemplateOverride),
    systemPrompt: text(s.systemPrompt),
  };
}

export interface ModelPart {
  /** Download URL (empty for imported files). */
  url: string;
  /** Opaque OPFS file name. */
  fileName: string;
  /** Repo path, for display. */
  sourcePath: string;
  sizeBytes: number;
  sha256?: string;
}

export type LocalModelStatus = 'downloading' | 'ready' | 'failed';

export interface LocalModelRecord {
  id: string;
  name: string;
  source: 'catalog' | 'huggingFace' | 'import';
  catalogId?: string;
  repo?: string;
  licenseName?: string;
  licenseURL?: string;
  quantization?: string;
  parameterSize?: string;
  /** Trained context length from GGUF/catalog. */
  trainedContext?: number;
  architecture?: string;
  model: ModelPart;
  mmproj?: ModelPart;
  status: LocalModelStatus;
  error?: string;
  settings: LocalModelSettings;
  addedAt: number;
}

export const totalModelBytes = (r: Pick<LocalModelRecord, 'model' | 'mmproj'>) => r.model.sizeBytes + (r.mmproj?.sizeBytes ?? 0);

/** What the download sheet shows and confirms. */
export interface DownloadRequest {
  name: string;
  source: 'catalog' | 'huggingFace';
  catalogId?: string;
  repo: string;
  licenseName?: string;
  licenseURL?: string;
  gated: boolean;
  /** True when the user must tick "I agree" before downloading. */
  requiresAgreement: boolean;
  quantization?: string;
  parameterSize?: string;
  trainedContext?: number;
  description?: string;
  file: { path: string; sizeBytes: number; sha256?: string };
  mmproj?: { path: string; sizeBytes: number; sha256?: string };
}

export const requestBytes = (r: DownloadRequest) => r.file.sizeBytes + (r.mmproj?.sizeBytes ?? 0);

/** The context length a download is planned (and its memory estimated) with. */
export const plannedContext = (r: { trainedContext?: number }) =>
  Math.min(r.trainedContext ?? DEFAULT_MODEL_SETTINGS.contextLength, DEFAULT_MODEL_SETTINGS.contextLength);

const OPEN_LICENSES = ['apache-2.0', 'apache 2.0', 'mit', 'bsd-3-clause', 'bsd-2-clause', 'cc-by-4.0', 'cc0-1.0', 'unlicense'];

export function isOpenLicense(name: string | undefined): boolean {
  return !!name && OPEN_LICENSES.includes(name.trim().toLowerCase());
}

export function requestFromCatalog(m: RecommendedModel): DownloadRequest {
  return {
    name: m.name,
    source: 'catalog',
    catalogId: m.id,
    repo: m.repo,
    licenseName: m.license.name,
    licenseURL: m.license.url,
    gated: false,
    requiresAgreement: m.license.requiresAgreement,
    quantization: m.quantization,
    parameterSize: m.parameterSize,
    trainedContext: m.contextLength,
    description: m.description,
    file: { path: m.file, sizeBytes: m.sizeBytes, sha256: m.sha256 ?? undefined },
    mmproj: m.mmproj ? { path: m.mmproj.file, sizeBytes: m.mmproj.sizeBytes, sha256: m.mmproj.sha256 ?? undefined } : undefined,
  };
}

export function requestFromHF(detail: HFRepoDetail, file: HFFile, projector?: HFFile): DownloadRequest {
  const repo = detail.summary.id;
  const base = file.path.split('/').pop() ?? file.path;
  return {
    name: `${repo.split('/').pop() ?? repo} (${file.quantization ?? base})`,
    source: 'huggingFace',
    repo,
    licenseName: detail.licenseName,
    licenseURL: detail.licenseURL,
    gated: detail.summary.gated,
    // Unknown or non-open licenses and gated repos need an explicit agreement.
    requiresAgreement: detail.summary.gated || !isOpenLicense(detail.licenseName),
    quantization: file.quantization,
    file: { path: file.path, sizeBytes: file.size, sha256: file.sha256 },
    mmproj: projector ? { path: projector.path, sizeBytes: projector.size, sha256: projector.sha256 } : undefined,
  };
}

/** Builds the record saved when a download starts. */
export function recordForRequest(r: DownloadRequest, id: string, now: number): LocalModelRecord {
  const part = (p: { path: string; sizeBytes: number; sha256?: string }, suffix: string): ModelPart => ({
    url: resolveURL(r.repo, p.path),
    fileName: `${id}-${suffix}.gguf`,
    sourcePath: p.path,
    sizeBytes: p.sizeBytes,
    sha256: p.sha256?.toLowerCase(),
  });
  return {
    id,
    name: r.name,
    source: r.source,
    catalogId: r.catalogId,
    repo: r.repo,
    licenseName: r.licenseName,
    licenseURL: r.licenseURL,
    quantization: r.quantization,
    parameterSize: r.parameterSize,
    trainedContext: r.trainedContext,
    model: part(r.file, 'model'),
    mmproj: r.mmproj ? part(r.mmproj, 'mmproj') : undefined,
    status: 'downloading',
    settings: { ...DEFAULT_MODEL_SETTINGS, contextLength: plannedContext(r) },
    addedAt: now,
  };
}
