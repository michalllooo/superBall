import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import type { Server as HttpServer } from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import { WsHub } from './server/WsHub';

function superballWsPlugin(): Plugin {
  const attach = (httpServer: HttpServer | null) => {
    if (!httpServer) return;
    const hub = new WsHub();
    hub.attach(httpServer, '/ws');
  };
  return {
    name: 'superball-ws-hub',
    configureServer(server) {
      attach(server.httpServer as HttpServer | null);
    },
    configurePreviewServer(server) {
      attach(server.httpServer as HttpServer | null);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), superballWsPlugin()],
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
    },
  },
  server: { port: 5173, host: true },
});
