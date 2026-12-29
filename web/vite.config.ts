import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: { assetsInlineLimit: 0 }, // La política de seguridad no admite recursos incrustados.
  server: {
    host: '127.0.0.1',
    // changeOrigin en false conserva el Host del navegador, que la API compara con Origin.
    proxy: { '/api': { target: process.env.API_URL || 'http://127.0.0.1:8080', changeOrigin: false } },
  },
});
