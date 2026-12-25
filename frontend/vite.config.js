import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  // In dev the browser calls /api on the Vite origin and Vite forwards it to the backend,
  // so CORS, localhost IPv4/IPv6 and LAN-IP access all just work.
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        // Backend down: answer 503 with a readable message instead of a bare 500 + stack trace
        configure: (proxy) => {
          proxy.removeAllListeners('error');
          proxy.on('error', (err, _req, res) => {
            if (res.headersSent || res.writableEnded) return;
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              detail: 'Backend is not running on port 8000. Start it with "npm run backend" from the QuickDine folder.',
            }));
          });
        },
      },
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        menu: resolve(__dirname, 'menu.html'),
        contact: resolve(__dirname, 'contact.html'),
        reservations: resolve(__dirname, 'reservations.html'),
        kitchen: resolve(__dirname, 'kitchen.html'),
        owner: resolve(__dirname, 'owner.html'),
        qrcodes: resolve(__dirname, 'qrcodes.html'),
      },
    },
  },
});
