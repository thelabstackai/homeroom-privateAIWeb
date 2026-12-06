// Hugging Face Hub client. The user's token is attached ONLY to requests whose host is huggingface.co.

export interface HFModelSummary { id: string; downloads: number; likes: number; gated: boolean }
export interface HFFile { path: string; size: number; sha256?: string; quantization?: string; isProjector: boolean; isSplitPart: boolean }
export interface HFRepoDetail { summary: HFModelSummary; licenseName?: string; licenseURL?: string; files: HFFile[] }

const HOST = 'https://huggingface.co';

export const isValidRepoId = (repo: string) => /^[A-Za-z0-9][\w.-]*\/[\w.-]+$/.test(repo) && !repo.includes('..');
export const isHuggingFaceHost = (url: string) => { try { return new URL(url).hostname === 'huggingface.co'; } catch { return false; } };

export function resolveURL(repo: string, file: string): string {
  if (!isValidRepoId(repo)) throw new Error('Invalid repository id.');
  const path = file.split('/').map(encodeURIComponent).join('/');
  return `${HOST}/${repo}/resolve/main/${path}`;
}

const QUANT_RE = /(IQ\d_[A-Z]+|Q\d_K_[SML]|Q\d_K|Q\d_\d|Q\d_[01]|F16|BF16|F32|MXFP4)/i;
export function quantFromName(name: string): string | undefined {
  return name.match(QUANT_RE)?.[1]?.toUpperCase();
}

export class HuggingFaceClient {
  constructor(private token: () => string | undefined) {}

  /** Headers for a URL: the token only for huggingface.co. */
  headersFor(url: string): Record<string, string> {
    const t = this.token();
    return t && isHuggingFaceHost(url) ? { Authorization: `Bearer ${t}` } : {};
  }

  private async get<T>(url: string, signal?: AbortSignal): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url, { headers: this.headersFor(url), signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new Error("Couldn't reach huggingface.co. Check your connection.");
    }
    if (res.status === 401) throw new Error('Your Hugging Face token was rejected.');
    if (res.status === 403) throw new Error('This repository is gated. Accept its license on huggingface.co with your account first.');
    if (res.status === 404) throw new Error('Repository not found.');
    if (!res.ok) throw new Error(`Hugging Face error ${res.status}.`);
    return (await res.json()) as T;
  }

  async search(query: string, signal?: AbortSignal): Promise<HFModelSummary[]> {
    const q = encodeURIComponent(query.trim());
    const rows = await this.get<Array<{ id: string; downloads?: number; likes?: number; gated?: boolean | string }>>(
      `${HOST}/api/models?search=${q}&filter=gguf&sort=downloads&direction=-1&limit=40`, signal);
    return rows.filter((r) => isValidRepoId(r.id)).map((r) => ({ id: r.id, downloads: r.downloads ?? 0, likes: r.likes ?? 0, gated: !!r.gated && r.gated !== 'false' }));
  }

  async repoDetail(repo: string, signal?: AbortSignal): Promise<HFRepoDetail> {
    if (!isValidRepoId(repo)) throw new Error('Invalid repository id.');
    const j = await this.get<{ id: string; downloads?: number; likes?: number; gated?: boolean | string; cardData?: { license?: string; license_name?: string; license_link?: string };
      siblings?: Array<{ rfilename: string; size?: number; lfs?: { sha256?: string; size?: number } }> }>(`${HOST}/api/models/${repo}?blobs=true`, signal);
    const license = j.cardData?.license_name ?? j.cardData?.license;
    const licenseURL = j.cardData?.license_link?.startsWith('http') ? j.cardData.license_link
      : license ? `${HOST}/${repo}/blob/main/${j.cardData?.license_link ?? 'README.md'}` : undefined;
    const files: HFFile[] = (j.siblings ?? [])
      .filter((s) => s.rfilename.toLowerCase().endsWith('.gguf'))
      .map((s) => ({
        path: s.rfilename,
        size: s.lfs?.size ?? s.size ?? 0,
        sha256: s.lfs?.sha256,
        quantization: quantFromName(s.rfilename),
        isProjector: s.rfilename.toLowerCase().includes('mmproj'),
        isSplitPart: /-\d{5}-of-\d{5}\.gguf$/i.test(s.rfilename),
      }));
    return { summary: { id: j.id, downloads: j.downloads ?? 0, likes: j.likes ?? 0, gated: !!j.gated && j.gated !== 'false' }, licenseName: license, licenseURL, files };
  }

  /** Returns the HF username for a token (validation). */
  async whoAmI(token: string): Promise<string> {
    const res = await fetch(`${HOST}/api/whoami-v2`, { headers: { Authorization: `Bearer ${token}` }, credentials: 'omit' });
    if (!res.ok) throw new Error('That token was rejected by Hugging Face.');
    const j = (await res.json()) as { name?: string };
    return j.name ?? 'Hugging Face user';
  }
}
