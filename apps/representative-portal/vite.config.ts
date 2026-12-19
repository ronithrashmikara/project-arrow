import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5175,
    host: '127.0.0.1',
    strictPort: true,
    proxy: {
      '/api/v1': {
        target: loadEnv(mode, '.').VITE_OCR_PROXY_TARGET || 'http://127.0.0.1:8020',
        changeOrigin: true,
      },
    },
  },
}));
