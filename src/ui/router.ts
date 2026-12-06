// Tiny hash router: #/chats, #/chat/<id>, #/models, #/models/hf/<owner>/<repo>, #/settings/...
// Hash routing works on any static host without rewrite rules.

import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'chats' }
  | { name: 'chat'; id: string }
  | { name: 'models'; tab: 'downloaded' | 'recommended' | 'huggingFace' }
  | { name: 'hfRepo'; repo: string }
  | { name: 'settings' }
  | { name: 'servers' }
  | { name: 'pals' }
  | { name: 'benchmark' }
  | { name: 'privacy' }
  | { name: 'about' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  switch (parts[0]) {
    case 'chat': return parts[1] ? { name: 'chat', id: parts[1] } : { name: 'chats' };
    case 'models':
      if (parts[1] === 'hf' && parts[2] && parts[3]) return { name: 'hfRepo', repo: `${parts[2]}/${parts[3]}` };
      if (parts[1] === 'recommended') return { name: 'models', tab: 'recommended' };
      if (parts[1] === 'search') return { name: 'models', tab: 'huggingFace' };
      return { name: 'models', tab: 'downloaded' };
    case 'settings':
      switch (parts[1]) {
        case 'servers': return { name: 'servers' };
        case 'pals': return { name: 'pals' };
        case 'benchmark': return { name: 'benchmark' };
        case 'privacy': return { name: 'privacy' };
        case 'about': return { name: 'about' };
        default: return { name: 'settings' };
      }
    default: return { name: 'chats' };
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'chats': return '#/chats';
    case 'chat': return `#/chat/${encodeURIComponent(r.id)}`;
    case 'models': return r.tab === 'recommended' ? '#/models/recommended' : r.tab === 'huggingFace' ? '#/models/search' : '#/models';
    case 'hfRepo': return `#/models/hf/${r.repo.split('/').map(encodeURIComponent).join('/')}`;
    case 'settings': return '#/settings';
    default: return `#/settings/${r.name}`;
  }
}

export function navigate(r: Route, replace = false): void {
  const h = href(r);
  if (replace) history.replaceState(null, '', h);
  else location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

const subscribe = (fn: () => void) => {
  window.addEventListener('hashchange', fn);
  return () => window.removeEventListener('hashchange', fn);
};
const snapshot = () => location.hash;

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot, snapshot);
  return parseRoute(hash);
}
