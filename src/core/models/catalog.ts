import raw from '../recommendedModels.json';

export interface ModelLicense { name: string; url: string; requiresAgreement: boolean }
export interface ProjectorFile { file: string; sizeBytes: number; sha256?: string | null }

export interface RecommendedModel {
  id: string;
  name: string;
  repo: string;
  file: string;
  sizeBytes: number;
  sha256?: string | null;
  quantization: string;
  contextLength: number;
  parameterSize: string;
  minRamGB: number;
  license: ModelLicense;
  chatTemplateHint: string;
  description: string;
  mmproj?: ProjectorFile | null;
}

export const catalog: RecommendedModel[] = (raw as { models: RecommendedModel[] }).models;

export const totalBytes = (m: RecommendedModel) => m.sizeBytes + (m.mmproj?.sizeBytes ?? 0);

/** Models that fit first (smallest first within each verdict), then the rest. */
export function sortedForDevice(models: RecommendedModel[], memoryGB: number): RecommendedModel[] {
  return [...models].sort((a, b) => {
    const fa = a.minRamGB <= memoryGB ? 0 : 1;
    const fb = b.minRamGB <= memoryGB ? 0 : 1;
    return fa - fb || totalBytes(a) - totalBytes(b);
  });
}
