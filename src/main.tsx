import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRoot } from './ui/AppRoot';
import './ui/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppRoot />
  </StrictMode>,
);

// Offline support for the app shell (production only; the dev server must not be cached).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  });
}
