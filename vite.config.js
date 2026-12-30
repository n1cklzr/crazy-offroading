import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [viteSingleFile()],
  // every `three` import resolves to the WebGPU build
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  assetsInclude: ['**/*.bin'], // packed bike models
  build: { chunkSizeWarningLimit: 8000 },
});
