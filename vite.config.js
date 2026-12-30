import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [viteSingleFile()],
  // every `three` import resolves to the WebGPU build
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
  assetsInclude: ['**/*.bin'], // packed bike models
  server: { fs: { allow: ['..'] } },
  // The finished game goes to the top of the repo, where GitHub Pages serves it. Never empty that folder!
  build: { outDir: '..', emptyOutDir: false, chunkSizeWarningLimit: 8000 },
});
