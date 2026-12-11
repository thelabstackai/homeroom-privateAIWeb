# Homeroom Private AI — Web

**Try it: https://homeroom.thelabstack.ai**  (also at https://chat.thelabstack.ai, which redirects there)

A private AI chat that runs inside your browser:

- **Your chats stay private.** The AI model runs on your own device, so nothing is sent to ChatGPT, Gemini or any other AI company.
- **Nothing to install.** Open the link, set a passcode and pick a model.
- **Encrypted.** Your chats are encrypted and stay in your browser.
- **Works offline.** After the one-time model download, you don't need an internet connection.

It works best in Chrome or Edge on a laptop. Start with a small model (about 0.5–1 GB).

---

The browser edition of Homeroom Private AI. It is a private AI chat that works as a static web app (an installable PWA):

- **On-device models.** GGUF models run inside the browser with llama.cpp compiled to WebAssembly ([wllama](https://github.com/ngxson/wllama)). WebGPU is used when available. Messages never leave the device.
- **Your own servers.** Connect self-hosted Ollama or OpenAI-compatible servers such as vLLM.
- **Private by design.**
  - There is no backend, no accounts and no analytics.
  - Everything is stored encrypted in the browser and unlocked with a passcode or biometrics.

It has the same features as the iPhone app (`../HomeroomPrivateAI`):

- App lock: passcode, biometrics, lockout, auto-lock, privacy blur, reset.
- Model picker across all sources.
- Downloaded, recommended and Hugging Face search models, with a license step, RAM verdict, disk check, resumable SHA-256-verified downloads, per-model settings and automatic unloading.
- Pals.
- Benchmark.

## Stack

| | |
|---|---|
| UI | React 19 + TypeScript (strict) + Vite |
| On-device inference | `@wllama/wllama` 4.0.0 (MIT), the only runtime dependency besides React |
| Storage | IndexedDB (encrypted records) + Origin Private File System (model files) |
| Crypto | WebCrypto: PBKDF2-SHA256 (310,000 iterations), AES-256-GCM, HKDF; WebAuthn PRF for biometrics |
| Tests | Vitest (unit tests, plus live suites against a real Ollama server, real GGUF files and huggingface.co) |

There is no router, UI kit, Markdown, icon or date library. Those are small in-house modules, written so model output is rendered as React nodes and never as HTML.

## Repository layout

| Path | What it is |
|---|---|
| `src/core/` | Logic with no UI. Crypto and the vault (`vault.ts`), encrypted storage (`db.ts`), lockout rules, providers (`providers/`: Ollama, OpenAI-compatible, streaming parsers), model files (`models/`: Hugging Face client, GGUF reader, memory fit, OPFS, resumable transfer), and the wllama engine (`local/`). |
| `src/app/` | Observable stores and controllers: `AppLock`, `Session` (exists only while unlocked), library, downloads, registry, chat, pals, benchmarks, settings. |
| `src/ui/` | React screens. `kit.tsx` holds the shared components and `router.ts` the hash router. |
| `public/` | Manifest, icons, service worker. |
| `vercel.json` | Hosting config: security headers, caching, SPA fallback and the `chat.` → `homeroom.` redirect. |
| `.orchestrator/`, `tools/` | Task specs and scripts for the local coding model used during development. |

## Security model

- **Passcode and data key.**
  - The passcode never leaves the browser and is never stored.
  - The passcode derives a key-encryption key (PBKDF2-SHA256, 310,000 iterations, random salt). That key wraps a random AES-256 data key.
  - A wrong passcode fails AES-GCM authentication. No passcode hash exists that could be attacked offline more cheaply.
- **Everything is encrypted.**
  - Conversations, messages, images, servers (including API keys), the Hugging Face token, pals, benchmarks, settings and model metadata are all AES-GCM records.
  - Each record has its own IV and is bound to its type and id (AAD).
  - Only ids, record types and sort keys are stored in the clear.
- **The data key lives only in memory while unlocked.**
  - Locking, a reload or closing the tab drops it.
  - Auto-lock is immediate by default, configurable up to 1 hour.
  - A privacy blur covers the app while the tab is hidden or unfocused.
- **Lockout.** After 5 wrong attempts the delays are 30 s, 1 min, 2 min … up to 1 h. They persist across reloads and apply to "change passcode" too.
- **Biometrics.**
  - Biometric unlock uses a platform passkey with the WebAuthn PRF extension: Face ID, Touch ID, Windows Hello or Android.
  - The PRF output is turned into a second key (HKDF) that wraps the same data key.
  - There is no server, and the passkey's user handle is random.
- **Network.**
  - The Hugging Face token is sent only to `huggingface.co`, and browsers strip it on the redirect to the CDN.
  - Server credentials go only to that server.
  - Requests use `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`.
- **Reset** deletes the IndexedDB database, the model files, caches and local storage.
- **What this doesn't protect against.**
  - Malware or a malicious browser extension running while Homeroom is unlocked.
  - Someone who can watch you type your passcode.
  - As with every web app, the code is served by your host, so serve it from a host you trust over HTTPS.

## Development

```sh
npm install
npm run dev          # http://localhost:5173 (sends COOP/COEP so multi-threaded WASM works)
npm run typecheck
npm test             # unit tests
npm run build        # production build in dist/
npm run preview      # serve dist/ with the same headers
```

Live test suites run only when these environment variables are set:

```sh
HOMEROOM_TEST_OLLAMA=http://localhost:11434 HOMEROOM_TEST_OLLAMA_MODEL=llama3.2:latest \
HOMEROOM_TEST_MODEL=/path/qwen2.5-0.5b-instruct-q4_k_m.gguf HOMEROOM_TEST_MMPROJ=/path/mmproj.gguf \
HOMEROOM_TEST_NETWORK=1 npm test
```

## Deploying

Homeroom is a static site. Any HTTPS static host works if it can send custom response headers.

### Required headers

Production sets them in `vercel.json` (see below). On any other host, send the same headers on every response:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'self'; form-action 'none'
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
```

- **COOP/COEP:** these make the page cross-origin isolated, which wllama needs for multi-threaded WebAssembly. Without them, models still run, single-threaded and much slower. Settings → Benchmark shows whether isolation is on.
- **CSP `connect-src`:** this allows any HTTPS server because users add their own servers. Plain HTTP is allowed only for localhost.

nginx example:

```nginx
location / {
  try_files $uri /index.html;
  add_header Cross-Origin-Opener-Policy same-origin always;
  add_header Cross-Origin-Embedder-Policy require-corp always;
  add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'self'; form-action 'none'" always;
  add_header Referrer-Policy no-referrer always;
  add_header X-Content-Type-Options nosniff always;
}
types { application/wasm wasm; }
```

### Before you deploy

- [ ] Set `supportEmail` and `privacyPolicyURL` in `src/ui/appInfo.ts`. They are used by Report response, Contact support and Privacy policy.
- [ ] Publish a privacy policy page stating that Homeroom collects no data.
- [ ] Serve over HTTPS only. WebCrypto, OPFS, WebAuthn and service workers all require a secure context.
- [ ] Check the headers with your browser's devtools: `crossOriginIsolated` should be `true` in the console.
- [ ] Test the full flow on the smallest device you support:
  1. Onboarding.
  2. Download Qwen2.5 0.5B.
  3. Chat offline.
  4. Lock and unlock.
  5. Reset.
- [ ] Biometrics are bound to your domain (the WebAuthn RP ID). Moving to a new domain means users re-enable biometrics, and their data stays behind on the old origin.

## Connecting your own server

A web page can only reach a model server if the server allows the page's origin (CORS). Homeroom's origin is `https://homeroom.thelabstack.ai`; `chat.thelabstack.ai` redirects there, so it is the only origin you need to allow. When the page is on HTTPS, the server must also be on HTTPS, unless it runs on `localhost`.

| Server | Allow Homeroom's origin |
|---|---|
| Ollama | `OLLAMA_ORIGINS=https://homeroom.thelabstack.ai ollama serve` (or set it in the Ollama service environment). On macOS app installs: `launchctl setenv OLLAMA_ORIGINS https://homeroom.thelabstack.ai`, then restart Ollama. |
| vLLM | `vllm serve <model> --allowed-origins '["https://homeroom.thelabstack.ai"]'` |

To get HTTPS for a home server without opening ports, use Cloudflare Tunnel (optionally with Cloudflare Access service tokens, which Homeroom supports) or Tailscale Serve. If something is wrong, Homeroom explains what failed: CORS, mixed content, 401/403 or 404.

## Browser support

| Browser | On-device models | Notes |
|---|---|---|
| Chrome / Edge 120+ (desktop, Android) | WebGPU + multi-threaded WASM | Best performance. `deviceMemory` is capped at 8 GB, so set your real RAM in Settings → Device memory. |
| Safari 18+ (macOS, iOS) | Multi-threaded WASM (CPU) | WebGPU and models over 4 GB are off without JSPI support. Use small models (0.5–3B) on iPhone. |
| Firefox 128+ | WASM (CPU); WebGPU where enabled | |

- **Storage.** Homeroom calls `navigator.storage.persist()` before the first download. Browsers can still evict data from sites that haven't been used for a long time, and private windows don't keep storage.
- **Dictation isn't included.** Browser speech recognition sends audio to the browser vendor's servers on most platforms, which conflicts with Homeroom's privacy promise. Use your keyboard's on-device dictation instead.
- **Safari compatibility build.** wllama's Safari "compat" build is downloaded from a CDN by default. Homeroom doesn't enable it, so no third-party requests are made. Safari runs the standard build on the CPU.

## Licenses

| Component | License | Notes |
|---|---|---|
| llama.cpp | MIT, © 2023-2026 The ggml authors | |
| wllama | MIT, © 2024 Xuan Son NGUYEN | |
| React | MIT, © Meta Platforms, Inc. and affiliates | |
| PocketPal AI | MIT, © 2024 Asghar Ghorbani | The model-management design is inspired by it. No code was copied or ported. |

All notices are shown in the app under **Settings → About and acknowledgements**. Each model has its own license, which the app shows before every download; gated and non-open licenses need an explicit "I agree".

## Build and hosting (production)

Production runs at **https://homeroom.thelabstack.ai** on Vercel. The code lives at [`thelabstackai/homeroom-privateAIWeb`](https://github.com/thelabstackai/homeroom-privateAIWeb), and Vercel builds and deploys every push to `main`. Pull requests get preview deployments.

```
 GitHub (main) ──push──▶ Vercel: npm ci + npm run build ──▶ dist/ ──▶ Vercel edge ──▶ homeroom.thelabstack.ai
                                                                                  chat.thelabstack.ai ─308─┘
                                       on-device models: browser ⇄ huggingface.co (direct, never via Vercel)
```

### How the build works

`npm run build` runs `tsc -b` (type check) and then `vite build`. The output in `dist/` contains:

- `index.html` plus hashed JS and CSS bundles in `assets/`.
- `assets/wllama-*.wasm`: llama.cpp compiled to WebAssembly, about 10.8 MB (3.2 MB compressed). It is bundled and served from the same domain, so no CDN is used.
- `assets/opfsWorker-*.js`: a fallback writer for model files on browsers without `createWritable`.
- Files copied from `public/`: `sw.js` (offline app-shell cache), the manifest and icons.

### How it is hosted

- **Service:** Vercel, static output only. No serverless functions run.
- **Config:** [`vercel.json`](vercel.json).
  - Build: `npm ci`, then `npm run build`; output `dist/`.
  - Headers on every response: COOP/COEP (multi-threaded WASM), the CSP, HSTS, `Referrer-Policy`, `nosniff` and `Permissions-Policy`.
  - Caching: `/assets/*` is immutable for a year; `sw.js`, `index.html` and the manifest are `no-cache`, so new deploys are picked up straight away.
  - Unknown paths return `index.html`. The app uses hash routes, so this is a safety net.
  - `chat.thelabstack.ai` permanently redirects to `homeroom.thelabstack.ai`. Browser storage is tied to the address, so serving the app on two addresses would give users two separate, empty vaults.
- **Domains:** DNS for `thelabstack.ai` is on Cloudflare. Both subdomains are CNAME records to Vercel, set to **DNS only** (grey cloud).
- **Other deployments:** `llm.gulshadansari.in` is a separate, older deployment from a different repository. Its vault is separate from this one.

### How to set it up (once)

1. In Vercel: **Add New → Project → Import** `thelabstackai/homeroom-privateAIWeb`. Vercel reads `vercel.json`; set **Settings → General → Node.js Version** to 22.x.
2. In **Settings → Domains**, add `homeroom.thelabstack.ai` and `chat.thelabstack.ai`. For `chat`, you can leave it as a normal domain (the redirect in `vercel.json` handles it) or pick "Redirect to homeroom.thelabstack.ai (308)".
3. In Cloudflare **DNS → Records**, add for each:

   | Type | Name | Content | Proxy status |
   |---|---|---|---|
   | CNAME | `homeroom` | `cname.vercel-dns.com` (or the value Vercel shows) | DNS only |
   | CNAME | `chat` | `cname.vercel-dns.com` (or the value Vercel shows) | DNS only |

To verify after a deploy:

```sh
curl -sI https://homeroom.thelabstack.ai/ | grep -i cross-origin          # COOP + COEP must be present
curl -sI https://chat.thelabstack.ai/ | grep -i location   # → https://homeroom.thelabstack.ai/
```

### What runs where

| Piece | Where it runs |
|---|---|
| Website files | Vercel edge network (static) |
| Passcode, encryption, chats | The user's browser (IndexedDB, encrypted) |
| On-device model files | The user's browser storage (OPFS), downloaded directly from huggingface.co |
| Model inference | The user's device (WebAssembly or WebGPU) |
| Remote servers (optional) | Wherever the user's Ollama or vLLM server runs. It must allow `https://homeroom.thelabstack.ai` (CORS) and use HTTPS unless it's on localhost. |
