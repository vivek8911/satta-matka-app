import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API is proxied, so the browser talks to one origin.
// Set VITE_API_PROXY if the backend is not on http://localhost:5001.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': process.env.VITE_API_PROXY || 'http://localhost:5001',
    },
  },
});
