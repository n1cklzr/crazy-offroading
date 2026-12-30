import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [viteSingleFile()],
  // every `three` import resolves to the WebGPU build
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  build: { chunkSizeWarningLimit: 2000 },
});
