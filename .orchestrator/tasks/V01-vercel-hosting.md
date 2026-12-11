# V01: Vercel hosting config

Homeroom moves from Cloudflare Workers to Vercel. Code stays on GitHub; Vercel builds on every push to `main`.
Canonical address: `https://homeroom.thelabstack.ai`. Second address `chat.thelabstack.ai` must PERMANENTLY
REDIRECT to the canonical one (browser storage is per-origin, so serving the app on two origins would give users two
separate, empty vaults).

## Files to create / replace

### 1. `vercel.json` (new, valid JSON, no comments)
- `"$schema": "https://openapi.vercel.sh/vercel.json"`
- `"framework": "vite"`, `"installCommand": "npm ci"`, `"buildCommand": "npm run build"`, `"outputDirectory": "dist"`
- `"cleanUrls": false`, `"trailingSlash": false`
- `redirects`: one entry, source `"/:path*"`, with `"has": [{ "type": "host", "value": "chat.thelabstack.ai" }]`,
  destination `"https://homeroom.thelabstack.ai/:path*"`, `"permanent": true`.
- `rewrites`: SPA fallback — source `"/((?!assets/).*)"` destination `"/index.html"`. (Static files are served before
  rewrites on Vercel, so this only applies to unknown paths.)
- `headers`:
  a) source `"/(.*)"` — exactly these headers, values copied verbatim from the read-only `public/_headers` context
     file: Cross-Origin-Opener-Policy, Cross-Origin-Embedder-Policy, Content-Security-Policy, Referrer-Policy,
     X-Content-Type-Options, Permissions-Policy. Also add `Strict-Transport-Security: max-age=63072000; includeSubDomains`.
  b) source `"/assets/(.*)"` — `Cache-Control: public, max-age=31536000, immutable`
  c) source `"/sw.js"` — `Cache-Control: no-cache` and `Service-Worker-Allowed: /`
  d) source `"/index.html"` and `"/manifest.webmanifest"` (two entries) — `Cache-Control: no-cache`

### 2. `package.json` (replace)
Same as the read-only context except in `scripts`: REMOVE the `deploy` script (Vercel deploys from Git). Everything
else byte-identical (same key order, same versions, 2-space indent, trailing newline).

Output exactly these two files.
