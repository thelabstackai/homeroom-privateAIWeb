import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Cross-origin isolation lets wllama use multi-threaded WebAssembly (SharedArrayBuffer).
// Production hosts must send the same headers — see public/_headers and README.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react()],
  // wllama ships its own workers and wasm; don't pre-bundle it.
  optimizeDeps: { exclude: ['@wllama/wllama'] },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { target: 'es2022', sourcemap: true },
});
