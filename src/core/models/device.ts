// What the browser can tell us about this device. Browsers deliberately hide exact RAM (Chrome caps
// navigator.deviceMemory at 8 GB, Safari/Firefox don't expose it), so the user can override it in Settings.

export interface DeviceInfo {
  memoryGB: number;
  memoryIsEstimate: boolean;
  cores: number;
  crossOriginIsolated: boolean;
  webGPU: boolean;
  gpuName?: string;
  userAgent: string;
  isMobile: boolean;
}

let cached: DeviceInfo | undefined;

export async function detectDevice(memoryOverrideGB?: number | null): Promise<DeviceInfo> {
  if (!cached) {
    const nav = navigator as Navigator & { deviceMemory?: number; gpu?: { requestAdapter(): Promise<{ info?: { vendor?: string; architecture?: string; description?: string } } | null> } };
    let webGPU = false;
    let gpuName: string | undefined;
    try {
      const adapter = await nav.gpu?.requestAdapter();
      webGPU = !!adapter;
      gpuName = adapter?.info?.description || [adapter?.info?.vendor, adapter?.info?.architecture].filter(Boolean).join(' ') || undefined;
    } catch { /* no WebGPU */ }
    const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    cached = {
      memoryGB: nav.deviceMemory ?? (isMobile ? 4 : 8),
      memoryIsEstimate: true,
      cores: navigator.hardwareConcurrency || 4,
      crossOriginIsolated: globalThis.crossOriginIsolated === true,
      webGPU,
      gpuName,
      userAgent: navigator.userAgent,
      isMobile,
    };
  }
  return memoryOverrideGB && memoryOverrideGB > 0 ? { ...cached, memoryGB: memoryOverrideGB, memoryIsEstimate: false } : cached;
}

export function deviceLabel(d: DeviceInfo): string {
  const ua = d.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' on ');
}

/** Free space the browser will give us (quota − usage), or null if unknown. */
export async function freeStorageBytes(): Promise<number | null> {
  try {
    const e = await navigator.storage.estimate();
    return e.quota !== undefined && e.usage !== undefined ? Math.max(0, e.quota - e.usage) : null;
  } catch {
    return null;
  }
}

/** Asks the browser not to evict our data (models are large). Safe to call repeatedly. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}
