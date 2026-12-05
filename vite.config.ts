import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The UI is served by the organizer server from dist/; in dev, Vite proxies GET /state to it.
export default defineConfig({
  root: '.',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { proxy: { '/state': 'http://127.0.0.1:4317' } },
});
