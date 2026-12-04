import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const config = loadEnv(mode, process.cwd(), '');
  const target = config.API_TARGET || 'http://localhost:4000';
  const proxy = {
    '/uploads': { target, changeOrigin: false },
    '/api': { target, changeOrigin: false },
    '/socket.io': { target, ws: true, changeOrigin: false },
  };
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    // The React plugin can resolve the newer Vite installed by Vitest.
    esbuild: { jsx: 'automatic' },
    server: { host: '0.0.0.0', port: 5173, strictPort: true, proxy },
    preview: { proxy },
  };
});
