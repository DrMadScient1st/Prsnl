import express from 'express';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const MAX_PLAYERS = 4;
const PLAYER_COLORS = ['#FF5A4E', '#1ED2C4', '#F5B73B', '#9E7BFF'];
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface ControllerState {
  slot: number;
  deviceId: string;
  name: string;
  color: string;
  connected: boolean;
  rttMs: number;
  ws: WebSocket | null;
  lastSeen: number;
}

interface Room {
  code: string;
  hostWs: WebSocket | null;
  players: (ControllerState | null)[];
  gameContext: {
    mode: 'lobby' | 'solar-drift' | 'core-guardians' | 'sandbox';
    labelA: string;
    labelB: string;
    phase: 'title' | 'playing' | 'paused' | 'gameover';
  };
  createdAt: number;
  lastActivity: number;
}

const rooms = new Map<string, Room>();
const socketMeta = new WeakMap<
  WebSocket,
  { role: 'host' | 'ctrl'; roomCode: string; slot?: number; alive: boolean }
>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function sanitizeName(raw: unknown, fallbackSlot: number): string {
  if (typeof raw !== 'string') return `Player ${fallbackSlot + 1}`;
  const cleaned = raw.trim().replace(/[^\w\s-]/g, '').slice(0, 14);
  return cleaned || `Player ${fallbackSlot + 1}`;
}

function clampAxis(val: unknown): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : 0;
  return Math.max(-1, Math.min(1, Math.round(n * 1000) / 1000));
}

function serializePlayers(room: Room) {
  return room.players.map((p, idx) =>
    p
      ? {
          slot: idx,
          name: p.name,
          color: p.color,
          connected: p.connected,
          rttMs: p.rttMs,
        }
      : null
  );
}

function sendJson(ws: WebSocket | null | undefined, payload: unknown) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Socket may have closed mid-frame
  }
}

function broadcastRoomPlayers(room: Room) {
  const snapshot = serializePlayers(room);
  sendJson(room.hostWs, { t: 'room:players', players: snapshot });
  for (const p of room.players) {
    if (p?.ws && p.connected) {
      sendJson(p.ws, { t: 'room:players', players: snapshot });
    }
  }
}

function broadcastGameContext(room: Room) {
  for (const p of room.players) {
    if (p?.ws && p.connected) {
      sendJson(p.ws, { t: 'ctrl:ctx', ...room.gameContext });
    }
  }
}

function getLocalLanUrls(): string[] {
  const urls: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const iface of Object.values(ifaces)) {
    if (!iface) continue;
    for (const addr of iface) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${PORT}`);
      }
    }
  }
  return urls;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/network-info', (req, res) => {
    const appUrl = process.env.APP_URL?.replace(/\/$/, '') || null;
    const protocol = req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol;
    const host = req.headers['x-forwarded-host']?.toString().split(',')[0] || req.get('host');
    const requestOrigin = host ? `${protocol}://${host}` : null;
    res.json({
      appUrl,
      requestOrigin,
      lanUrls: getLocalLanUrls(),
      maxPlayers: MAX_PLAYERS,
    });
  });

  const server = http.createServer(app);

  // Disable Nagle's algorithm on every TCP socket for minimal controller latency
  server.on('connection', (socket: net.Socket) => {
    socket.setNoDelay(true);
  });

  // Mount low-latency WebSocket server on the exact same HTTP port (no compression overhead)
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false,
    maxPayload: 8 * 1024,
  });

  wss.on('connection', (ws: WebSocket, req) => {
    const rawSocket = req.socket as net.Socket;
    rawSocket?.setNoDelay?.(true);

    socketMeta.set(ws, { role: 'host', roomCode: '', alive: true });

    ws.on('pong', () => {
      const meta = socketMeta.get(ws);
      if (meta) meta.alive = true;
    });

    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }

      const type = msg.t;

      // Ultra-fast ping/pong for real RTT readout
      if (type === 'ping') {
        const ts = typeof msg.ts === 'number' ? msg.ts : Date.now();
        sendJson(ws, { t: 'pong', ts });
        const meta = socketMeta.get(ws);
        if (meta?.role === 'ctrl' && typeof msg.rtt === 'number' && Number.isFinite(msg.rtt)) {
          const room = rooms.get(meta.roomCode);
          const p = room && typeof meta.slot === 'number' ? room.players[meta.slot] : null;
          if (p) {
            p.rttMs = Math.max(0, Math.min(999, Math.round(msg.rtt)));
            p.lastSeen = Date.now();
          }
        }
        return;
      }

      // Ultra-fast controller input relay (zero unnecessary allocations)
      if (type === 'in') {
        const meta = socketMeta.get(ws);
        if (!meta || meta.role !== 'ctrl' || typeof meta.slot !== 'number') return;
        const room = rooms.get(meta.roomCode);
        if (!room || !room.hostWs || room.hostWs.readyState !== WebSocket.OPEN) return;
        room.lastActivity = Date.now();
        room.hostWs.send(
          JSON.stringify({
            t: 'in',
            slot: meta.slot,
            x: clampAxis(msg.x),
            y: clampAxis(msg.y),
            a: Boolean(msg.a),
            b: Boolean(msg.b),
            s: Boolean(msg.s),
            q: typeof msg.q === 'number' ? msg.q : 0,
          })
        );
        return;
      }

      // TV / Laptop host creates or reclaims a room
      if (type === 'host:create') {
        const requested =
          typeof msg.room === 'string' ? msg.room.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
        let code = requested.length === 4 ? requested : generateRoomCode();
        let room = rooms.get(code);
        if (!room) {
          room = {
            code,
            hostWs: ws,
            players: [null, null, null, null],
            gameContext: {
              mode: 'lobby',
              labelA: 'SELECT',
              labelB: 'BACK',
              phase: 'title',
            },
            createdAt: Date.now(),
            lastActivity: Date.now(),
          };
          rooms.set(code, room);
        } else {
          room.hostWs = ws;
          room.lastActivity = Date.now();
        }
        socketMeta.set(ws, { role: 'host', roomCode: code, alive: true });
        sendJson(ws, {
          t: 'host:ready',
          room: code,
          players: serializePlayers(room),
        });
        return;
      }

      // Host updates game context so phones dynamically adapt button labels & layouts
      if (type === 'host:ctx') {
        const meta = socketMeta.get(ws);
        if (!meta || meta.role !== 'host') return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;
        const validModes = ['lobby', 'solar-drift', 'core-guardians', 'sandbox'];
        const mode =
          typeof msg.mode === 'string' && validModes.includes(msg.mode)
            ? (msg.mode as Room['gameContext']['mode'])
            : room.gameContext.mode;
        const validPhases = ['title', 'playing', 'paused', 'gameover'];
        const phase =
          typeof msg.phase === 'string' && validPhases.includes(msg.phase)
            ? (msg.phase as Room['gameContext']['phase'])
            : room.gameContext.phase;
        room.gameContext = {
          mode,
          labelA: typeof msg.labelA === 'string' ? msg.labelA.slice(0, 10) : 'A',
          labelB: typeof msg.labelB === 'string' ? msg.labelB.slice(0, 10) : 'B',
          phase,
        };
        room.lastActivity = Date.now();
        broadcastGameContext(room);
        return;
      }

      // Host sends haptic feedback / event alert to one or all controllers
      if (type === 'host:fx') {
        const meta = socketMeta.get(ws);
        if (!meta || meta.role !== 'host') return;
        const room = rooms.get(meta.roomCode);
        if (!room) return;
        const targetSlot = typeof msg.slot === 'number' ? msg.slot : -1;
        const vib = msg.v;
        const payload = { t: 'fx', v: vib };
        if (targetSlot >= 0 && targetSlot < MAX_PLAYERS) {
          const p = room.players[targetSlot];
          if (p?.connected) sendJson(p.ws, payload);
        } else {
          for (const p of room.players) {
            if (p?.connected) sendJson(p.ws, payload);
          }
        }
        return;
      }

      // Host kicks/disconnects a player slot
      if (type === 'host:kick') {
        const meta = socketMeta.get(ws);
        if (!meta || meta.role !== 'host') return;
        const room = rooms.get(meta.roomCode);
        if (!room || typeof msg.slot !== 'number') return;
        const p = room.players[msg.slot];
        if (p) {
          sendJson(p.ws, { t: 'ctrl:kicked' });
          try {
            p.ws?.close();
          } catch {
            // ignore
          }
          room.players[msg.slot] = null;
          broadcastRoomPlayers(room);
        }
        return;
      }

      // Phone controller joins a room
      if (type === 'ctrl:join') {
        const code =
          typeof msg.room === 'string' ? msg.room.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, {
            t: 'ctrl:error',
            message: 'Room not found. Check the 4-letter code on your TV screen.',
          });
          return;
        }

        const deviceId =
          typeof msg.deviceId === 'string' && msg.deviceId.length >= 4
            ? msg.deviceId.slice(0, 48)
            : `dev_${Math.random().toString(36).slice(2, 10)}`;

        // Reclaim existing slot if same phone reconnected
        let slot = room.players.findIndex((p) => p && p.deviceId === deviceId);
        if (slot === -1) {
          // Find first empty slot or disconnected slot
          slot = room.players.findIndex((p) => p === null);
        }
        if (slot === -1) {
          sendJson(ws, {
            t: 'ctrl:error',
            message: 'This room is full (4 of 4 controllers connected).',
          });
          return;
        }

        const existing = room.players[slot];
        if (existing?.ws && existing.ws !== ws) {
          try {
            existing.ws.close();
          } catch {
            // ignore
          }
        }

        const player: ControllerState = {
          slot,
          deviceId,
          name: sanitizeName(msg.name ?? existing?.name, slot),
          color: PLAYER_COLORS[slot],
          connected: true,
          rttMs: existing?.rttMs ?? 0,
          ws,
          lastSeen: Date.now(),
        };
        room.players[slot] = player;
        room.lastActivity = Date.now();
        socketMeta.set(ws, { role: 'ctrl', roomCode: code, slot, alive: true });

        sendJson(ws, {
          t: 'ctrl:joined',
          room: code,
          slot,
          color: player.color,
          name: player.name,
          ctx: room.gameContext,
        });
        broadcastRoomPlayers(room);
        return;
      }

      // Phone updates its display name
      if (type === 'ctrl:name') {
        const meta = socketMeta.get(ws);
        if (!meta || meta.role !== 'ctrl' || typeof meta.slot !== 'number') return;
        const room = rooms.get(meta.roomCode);
        const p = room?.players[meta.slot];
        if (!room || !p) return;
        p.name = sanitizeName(msg.name, meta.slot);
        broadcastRoomPlayers(room);
        return;
      }

      // Phone sends a one-shot quick action (e.g. start/pause button from phone)
      if (type === 'ctrl:cmd') {
        const meta = socketMeta.get(ws);
        if (!meta || meta.role !== 'ctrl' || typeof meta.slot !== 'number') return;
        const room = rooms.get(meta.roomCode);
        if (!room?.hostWs) return;
        if (msg.cmd === 'pause' || msg.cmd === 'start' || msg.cmd === 'back' || msg.cmd === 'restart') {
          sendJson(room.hostWs, { t: 'cmd', slot: meta.slot, cmd: msg.cmd });
        }
        return;
      }
    });

    ws.on('close', () => {
      const meta = socketMeta.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;

      if (meta.role === 'host') {
        if (room.hostWs === ws) {
          room.hostWs = null;
          room.lastActivity = Date.now();
        }
      } else if (typeof meta.slot === 'number') {
        const p = room.players[meta.slot];
        if (p && p.ws === ws) {
          // Immediately clear input on host so character doesn't get stuck moving
          sendJson(room.hostWs, {
            t: 'in',
            slot: meta.slot,
            x: 0,
            y: 0,
            a: false,
            b: false,
            s: false,
            q: 0,
          });
          p.connected = false;
          p.ws = null;
          p.lastSeen = Date.now();
          broadcastRoomPlayers(room);
        }
      }
    });
  });

  // Periodic keep-alive ping & stale room/disconnected slot cleanup
  const heartbeat = setInterval(() => {
    const now = Date.now();
    wss.clients.forEach((ws) => {
      const meta = socketMeta.get(ws);
      if (!meta) return;
      if (!meta.alive) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        return;
      }
      meta.alive = false;
      try {
        ws.ping();
      } catch {
        // ignore
      }
    });

    // Release disconnected controller slots after 90s; delete empty idle rooms after 15m
    for (const [code, room] of rooms.entries()) {
      let changed = false;
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const p = room.players[i];
        if (p && !p.connected && now - p.lastSeen > 90_000) {
          room.players[i] = null;
          changed = true;
        }
      }
      if (changed) broadcastRoomPlayers(room);

      const hasAnyConnected =
        (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) ||
        room.players.some((p) => p?.connected);
      if (!hasAnyConnected && now - room.lastActivity > 15 * 60_000) {
        rooms.delete(code);
      }
    }
  }, 15_000);

  wss.on('close', () => clearInterval(heartbeat));

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Couchbox server ready on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
