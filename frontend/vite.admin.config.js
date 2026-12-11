import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

function adminEntryFallback() {
  return {
    name: 'admin-entry-fallback',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url || '/';
        const pathname = url.split('?')[0];
        const isViteInternal = pathname.startsWith('/@') || pathname.startsWith('/node_modules/');
        const isApi = pathname === '/api' || pathname.startsWith('/api/');
        const isAsset = /\.[^/]+$/.test(pathname);
        if (!isViteInternal && !isApi && !isAsset) {
          const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
          req.url = `/admin-portal.html${query}`;
        }
        next();
      });
    },
  };
}

// Independent admin frontend. It uses the same API and admin modules as the main
// app, but has its own origin/build so it can be deployed on a separate host.
export default defineConfig({
  plugins: [react(), adminEntryFallback()],
  server: {
    host: '127.0.0.1',
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': process.env.VITE_API_PROXY || 'http://localhost:5001',
    },
  },
  build: {
    outDir: 'dist-admin',
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./admin-portal.html', import.meta.url)),
    },
  },
});
