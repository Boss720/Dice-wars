import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { GAME_CONFIG } from './src/engine/config.ts';
import type { ClientToServerMessage, ServerToClientMessage } from './src/engine/types.ts';
import { RoomManager, type ClientConnection } from './src/server/rooms.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  const server = http.createServer(app);
  const rooms = new RoomManager();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.getRoomCount() });
  });

  // Authoritative WebSocket endpoint on /ws (noServer avoids hijacking unrelated upgrade paths)
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
      if (url.pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
        return;
      }
    } catch {
      // Fall through to destroy invalid upgrade requests
    }
    socket.destroy();
  });

  wss.on('connection', (ws: WebSocket) => {
    const clientConn: ClientConnection = {
      send: (msg: ServerToClientMessage) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      },
    };

    ws.on('message', (raw) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientToServerMessage;
      } catch {
        clientConn.send({ type: 'error', message: 'Invalid JSON message' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'create_room':
          rooms.createRoom(clientConn, {
            playerName: String(msg.playerName ?? 'Pilot'),
            mode: msg.mode === 'online_coop' ? 'online_coop' : 'online_versus',
            durationSec:
              typeof msg.durationSec === 'number'
                ? Math.max(15, Math.min(600, Math.round(msg.durationSec)))
                : undefined,
            coopTargetScore:
              typeof msg.coopTargetScore === 'number'
                ? Math.max(200, Math.min(50000, Math.round(msg.coopTargetScore)))
                : undefined,
            reconnectGraceMs:
              typeof msg.reconnectGraceMs === 'number'
                ? Math.max(1000, Math.min(60000, Math.round(msg.reconnectGraceMs)))
                : undefined,
            seed: typeof msg.seed === 'number' ? msg.seed : undefined,
          });
          break;
        case 'join_room':
          rooms.joinRoom(clientConn, String(msg.roomCode ?? ''), String(msg.playerName ?? 'Pilot'));
          break;
        case 'reconnect':
          rooms.reconnect(clientConn, String(msg.roomCode ?? ''), String(msg.token ?? ''));
          break;
        case 'set_ready':
          rooms.setReady(clientConn, Boolean(msg.ready));
          break;
        case 'set_mode':
          rooms.setMode(
            clientConn,
            msg.mode === 'online_coop' ? 'online_coop' : 'online_versus',
          );
          break;
        case 'add_bot':
          rooms.addBot(
            clientConn,
            msg.difficulty === 'cadet' || msg.difficulty === 'chief' ? msg.difficulty : 'operator',
          );
          break;
        case 'remove_bot':
          if (typeof msg.seatIndex === 'number') {
            rooms.removeBot(clientConn, msg.seatIndex);
          }
          break;
        case 'start_match':
          rooms.startMatch(clientConn);
          break;
        case 'rematch':
          rooms.rematch(clientConn);
          break;
        case 'input':
          if (
            msg.direction === 'up' ||
            msg.direction === 'down' ||
            msg.direction === 'left' ||
            msg.direction === 'right'
          ) {
            rooms.submitInput(clientConn, msg.direction);
          }
          break;
        case 'leave_room':
          rooms.leaveRoom(clientConn);
          break;
      }
    });

    ws.on('close', () => {
      rooms.handleDisconnect(clientConn);
    });

    ws.on('error', () => {
      rooms.handleDisconnect(clientConn);
    });
  });

  // Authoritative 20Hz simulation loop for active rooms
  setInterval(() => {
    rooms.tickAll(GAME_CONFIG.tickMs);
  }, GAME_CONFIG.tickMs);

  if (!isProduction) {
    // Vite 8 in middlewareMode with hmr: false still injects /@vite/client which tries to connect
    // to port 24678 and throws an unhandled WebSocket error behind Cloud Run proxies.
    // Serve a clean no-WebSocket /@vite/client shim that preserves CSS injection and HMR context APIs.
    const noHmrViteClientStub = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) {}
`;

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(noHmrViteClientStub);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Orbital Pips server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
