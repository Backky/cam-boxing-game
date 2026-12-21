import { defineConfig } from 'vite';
import { cpSync, mkdirSync } from 'node:fs';

// Serve MediaPipe's wasm runtime locally so no video or model request leaves the machine.
const from = 'node_modules/@mediapipe/tasks-vision/wasm/';
mkdirSync('public/mediapipe', { recursive: true });
for (const f of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
  cpSync(from + f, 'public/mediapipe/' + f);
}

export default defineConfig({
  base: './',
  server: { port: 5199, strictPort: true },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1200 },
});
