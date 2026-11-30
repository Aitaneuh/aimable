/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the Aimable server (server/server.mjs) runs on :8787 and handles /api:
// login, storage and the HenrikDev proxy. `npm run dev` starts both.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
    },
  },
  test: { environment: 'node' },
});
