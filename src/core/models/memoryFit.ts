export type MemoryVerdict = 'fits' | 'tight' | 'wontFit';
export const verdictLabel: Record<MemoryVerdict, string> = { fits: 'Fits', tight: 'Tight', wontFit: "Won't fit" };

export interface MemoryEstimate {
  requiredBytes: number;
  verdict: MemoryVerdict;
  explanation: string;
}

const GB = 1024 ** 3;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

/** Same rule as the iPhone app: (model + mmproj) × 1.1 + KV cache + 300 MB vs 55% / 70% of RAM. */
export function estimateMemory(modelBytes: number, mmprojBytes: number, contextLength: number, memoryGB: number): MemoryEstimate {
  const kv = Math.min(Math.max(modelBytes * 0.1 * (contextLength / 4096), 64e6), 2e9);
  const required = (modelBytes + mmprojBytes) * 1.1 + kv + 300e6;
  const ram = memoryGB * GB;
  const verdict: MemoryVerdict = required <= 0.55 * ram ? 'fits' : required <= 0.7 * ram ? 'tight' : 'wontFit';
  return { requiredBytes: required, verdict, explanation: `Needs about ${formatBytes(required)} of ${memoryGB} GB memory.` };
}
