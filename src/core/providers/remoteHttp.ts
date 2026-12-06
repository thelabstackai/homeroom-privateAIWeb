import { LLMError, type RemoteServerConfig, type RemoteServerSecrets } from '../types';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/**
 * Browser rules: an HTTPS page may only call HTTPS servers (plus localhost). When the app itself is served over
 * plain HTTP (local development), HTTP servers are allowed too.
 */
export function validateBaseURL(raw: string, pageProtocol: string = globalThis.location?.protocol ?? 'https:'): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new LLMError('invalidURL', 'That address is not a valid URL.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new LLMError('invalidURL', 'Use an http:// or https:// address.');
  if (url.username || url.password) throw new LLMError('invalidURL', "Don't put credentials in the URL; use the authentication fields.");
  if (url.protocol === 'http:' && !LOOPBACK.has(url.hostname) && pageProtocol === 'https:') {
    throw new LLMError('insecureURL',
      'Browsers block plain HTTP servers from an HTTPS page. Expose your server over HTTPS (for example Cloudflare Tunnel or Tailscale Serve).');
  }
  return url;
}

/** Joins the server base URL (which may contain a path prefix) with an API path. */
export function endpoint(base: string, path: string): string {
  const b = base.replace(/\/+$/, '');
  return `${b}/${path.replace(/^\/+/, '')}`;
}

export function authHeaders(config: RemoteServerConfig, secrets: RemoteServerSecrets | undefined): Record<string, string> {
  const h: Record<string, string> = {};
  if (config.auth === 'bearer' && secrets?.bearerToken) h['Authorization'] = `Bearer ${secrets.bearerToken}`;
  if (config.auth === 'cloudflareAccess' && secrets?.cfAccessClientId && secrets.cfAccessClientSecret) {
    h['CF-Access-Client-Id'] = secrets.cfAccessClientId;
    h['CF-Access-Client-Secret'] = secrets.cfAccessClientSecret;
  }
  return h;
}

export async function request(
  config: RemoteServerConfig, secrets: RemoteServerSecrets | undefined, path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Response> {
  const url = endpoint(validateBaseURL(config.baseURL).toString(), path);
  const headers: Record<string, string> = { Accept: 'application/json, text/event-stream, application/x-ndjson', ...authHeaders(config, secrets) };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const signals = [init.signal, init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined].filter((s): s is AbortSignal => !!s);
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: signals.length ? AbortSignal.any(signals) : undefined,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  } catch (e) {
    throw mapFetchError(e, init.signal);
  }
  if (!res.ok) throw await httpError(res);
  return res;
}

export function mapFetchError(e: unknown, signal?: AbortSignal): LLMError {
  if (e instanceof LLMError) return e;
  if (signal?.aborted) return new LLMError('cancelled', 'Cancelled.');
  if (e instanceof DOMException && e.name === 'TimeoutError') return new LLMError('network', 'The server took too long to respond.');
  if (e instanceof DOMException && e.name === 'AbortError') return new LLMError('cancelled', 'Cancelled.');
  // fetch hides CORS failures behind a generic TypeError.
  return new LLMError('cors',
    "Couldn't reach the server. Check the address, that it's online, and that it allows this site (CORS). " +
    'For Ollama set OLLAMA_ORIGINS to this site\'s address; for vLLM use --allowed-origins.');
}

async function httpError(res: Response): Promise<LLMError> {
  let detail = '';
  try {
    const text = await res.text();
    try {
      const j = JSON.parse(text) as { error?: string | { message?: string }; message?: string; detail?: string };
      detail = typeof j.error === 'string' ? j.error : j.error?.message ?? j.message ?? j.detail ?? '';
    } catch {
      detail = text.slice(0, 200);
    }
  } catch { /* ignore */ }
  if (res.status === 401 || res.status === 403) return new LLMError('unauthorized', 'The server rejected the credentials. Check the API key or Cloudflare Access token.');
  if (res.status === 404) return new LLMError('notFound', detail || 'Not found on the server. Check the server type and address.');
  return new LLMError('server', `Server error ${res.status}${detail ? `: ${detail}` : ''}`);
}
