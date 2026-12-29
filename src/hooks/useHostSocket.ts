import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import type { ControllerContext, ControllerInput, PlayerSlot } from '../types';
import { EMPTY_INPUT, PLAYER_COLORS } from '../types';
import { sfx } from '../lib/audio';
import {
  detectTransport,
  generateRoomCode,
  getOrCreateHostRoomCode,
  roomToPeerId,
  saveHostRoomCode,
  type TransportKind,
} from '../lib/roomCode';

export type HostCommand = 'start' | 'pause' | 'back' | 'restart';

interface UseHostSocketOptions {
  onCommand?: (slot: number, cmd: HostCommand) => void;
}

interface P2PPlayerRecord {
  slot: number;
  deviceId: string;
  name: string;
  color: string;
  connected: boolean;
  rttMs: number;
  conn: DataConnection | null;
}

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function createEmptyInputs(): ControllerInput[] {
  return [
    { ...EMPTY_INPUT },
    { ...EMPTY_INPUT },
    { ...EMPTY_INPUT },
    { ...EMPTY_INPUT },
  ];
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

export function useHostSocket(options?: UseHostSocketOptions) {
  // Generate room code synchronously so the QR code renders immediately on frame 1
  const [roomCode, setRoomCode] = useState<string>(() => getOrCreateHostRoomCode());
  const [transport, setTransport] = useState<TransportKind | 'connecting'>('connecting');
  const [connected, setConnected] = useState(false);
  const [players, setPlayers] = useState<(PlayerSlot | null)[]>([null, null, null, null]);
  const [networkInfo, setNetworkInfo] = useState<{
    appUrl: string | null;
    requestOrigin: string | null;
    lanUrls: string[];
  }>({ appUrl: null, requestOrigin: null, lanUrls: [] });

  // Zero-re-render mutable ref read directly by the 60fps requestAnimationFrame loop
  const inputsRef = useRef<ControllerInput[]>(createEmptyInputs());
  const wsRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const p2pPlayersRef = useRef<(P2PPlayerRecord | null)[]>([null, null, null, null]);
  const transportRef = useRef<TransportKind | 'connecting'>('connecting');
  const roomRef = useRef<string>(roomCode);
  const lastCtxRef = useRef<ControllerContext>({
    mode: 'lobby',
    labelA: 'SELECT',
    labelB: 'BACK',
    phase: 'title',
  });
  const onCmdRef = useRef(options?.onCommand);
  const prevConnectedSlotsRef = useRef<boolean[]>([false, false, false, false]);

  useEffect(() => {
    onCmdRef.current = options?.onCommand;
  }, [options?.onCommand]);

  const applyPlayersSnapshot = useCallback((next: (PlayerSlot | null)[]) => {
    for (let i = 0; i < 4; i++) {
      const isNow = Boolean(next[i]?.connected);
      const was = prevConnectedSlotsRef.current[i];
      if (isNow && !was) {
        sfx.playerJoin(i);
      }
      prevConnectedSlotsRef.current[i] = isNow;
      if (!isNow) {
        inputsRef.current[i] = { ...EMPTY_INPUT };
      }
    }
    setPlayers(next);
  }, []);

  const broadcastP2PPlayers = useCallback(() => {
    const snapshot: (PlayerSlot | null)[] = p2pPlayersRef.current.map((p, idx) =>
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
    applyPlayersSnapshot(snapshot);
    for (const p of p2pPlayersRef.current) {
      if (p?.connected && p.conn?.open) {
        try {
          p.conn.send({ t: 'room:players', players: snapshot });
        } catch {
          // ignore
        }
      }
    }
  }, [applyPlayersSnapshot]);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;
    let retryDelay = 400;

    const startWebSocket = () => {
      if (!active) return;
      transportRef.current = 'ws';
      setTransport('ws');

      // Fetch optional LAN / server origin info when running our Express backend
      fetch('/api/network-info')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data) {
            setNetworkInfo({
              appUrl: data.appUrl ?? null,
              requestOrigin: data.requestOrigin ?? null,
              lanUrls: Array.isArray(data.lanUrls) ? data.lanUrls : [],
            });
          }
        })
        .catch(() => {});

      const connectWs = () => {
        if (!active) return;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/ws`;
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          if (!active) return;
          retryDelay = 400;
          setConnected(true);
          ws.send(JSON.stringify({ t: 'host:create', room: roomRef.current }));
        };

        ws.onmessage = (event) => {
          if (!active) return;
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }

          const type = msg.t;
          if (type === 'in') {
            const slot = msg.slot as number;
            if (slot >= 0 && slot < 4) {
              const target = inputsRef.current[slot];
              target.x = clampAxis(msg.x);
              target.y = clampAxis(msg.y);
              target.a = Boolean(msg.a);
              target.b = Boolean(msg.b);
              target.s = Boolean(msg.s);
              target.q = typeof msg.q === 'number' ? msg.q : 0;
            }
            return;
          }

          if (type === 'host:ready') {
            const code = typeof msg.room === 'string' ? msg.room : roomRef.current;
            roomRef.current = code;
            saveHostRoomCode(code);
            setRoomCode(code);
            if (Array.isArray(msg.players)) {
              applyPlayersSnapshot(msg.players as (PlayerSlot | null)[]);
            }
            ws.send(JSON.stringify({ t: 'host:ctx', ...lastCtxRef.current }));
            return;
          }

          if (type === 'room:players' && Array.isArray(msg.players)) {
            applyPlayersSnapshot(msg.players as (PlayerSlot | null)[]);
            return;
          }

          if (type === 'cmd') {
            const slot = typeof msg.slot === 'number' ? msg.slot : 0;
            const cmd = msg.cmd as HostCommand;
            if (onCmdRef.current && (cmd === 'start' || cmd === 'pause' || cmd === 'back' || cmd === 'restart')) {
              onCmdRef.current(slot, cmd);
            }
          }
        };

        ws.onclose = () => {
          if (!active) return;
          setConnected(false);
          reconnectTimer = window.setTimeout(connectWs, retryDelay);
          retryDelay = Math.min(3000, Math.round(retryDelay * 1.5));
        };

        ws.onerror = () => {
          try {
            ws.close();
          } catch {
            // ignore
          }
        };
      };

      connectWs();
    };

    const startPeerP2P = (codeAttempt: string) => {
      if (!active) return;
      transportRef.current = 'p2p';
      setTransport('p2p');

      const peerId = roomToPeerId(codeAttempt);
      const peer = new Peer(peerId, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      peerRef.current = peer;

      peer.on('open', () => {
        if (!active) return;
        roomRef.current = codeAttempt;
        saveHostRoomCode(codeAttempt);
        setRoomCode(codeAttempt);
        setConnected(true);
      });

      peer.on('connection', (conn) => {
        let assignedSlot: number | null = null;

        conn.on('data', (raw) => {
          if (!active || !raw || typeof raw !== 'object') return;
          const msg = raw as Record<string, unknown>;
          const type = msg.t;

          // Hot path: direct WebRTC controller input frame (zero server hops!)
          if (type === 'in') {
            if (assignedSlot === null || assignedSlot < 0 || assignedSlot >= 4) return;
            const target = inputsRef.current[assignedSlot];
            target.x = clampAxis(msg.x);
            target.y = clampAxis(msg.y);
            target.a = Boolean(msg.a);
            target.b = Boolean(msg.b);
            target.s = Boolean(msg.s);
            target.q = typeof msg.q === 'number' ? msg.q : 0;
            return;
          }

          if (type === 'ping') {
            const ts = typeof msg.ts === 'number' ? msg.ts : Date.now();
            try {
              conn.send({ t: 'pong', ts });
            } catch {
              // ignore
            }
            if (assignedSlot !== null && typeof msg.rtt === 'number' && Number.isFinite(msg.rtt)) {
              const p = p2pPlayersRef.current[assignedSlot];
              if (p) {
                p.rttMs = Math.max(0, Math.min(999, Math.round(msg.rtt)));
                broadcastP2PPlayers();
              }
            }
            return;
          }

          if (type === 'ctrl:join') {
            const deviceId =
              typeof msg.deviceId === 'string' && msg.deviceId.length >= 4
                ? msg.deviceId.slice(0, 48)
                : `dev_${Math.random().toString(36).slice(2, 10)}`;

            let slot = p2pPlayersRef.current.findIndex((p) => p && p.deviceId === deviceId);
            if (slot === -1) {
              slot = p2pPlayersRef.current.findIndex((p) => p === null || !p.connected);
            }
            if (slot === -1) {
              try {
                conn.send({
                  t: 'ctrl:error',
                  message: 'This room is full (4 of 4 controllers connected).',
                });
              } catch {
                // ignore
              }
              return;
            }

            const existing = p2pPlayersRef.current[slot];
            if (existing?.conn && existing.conn !== conn) {
              try {
                existing.conn.close();
              } catch {
                // ignore
              }
            }

            assignedSlot = slot;
            const record: P2PPlayerRecord = {
              slot,
              deviceId,
              name: sanitizeName(msg.name ?? existing?.name, slot),
              color: PLAYER_COLORS[slot],
              connected: true,
              rttMs: existing?.rttMs ?? 0,
              conn,
            };
            p2pPlayersRef.current[slot] = record;

            try {
              conn.send({
                t: 'ctrl:joined',
                room: roomRef.current,
                slot,
                color: record.color,
                name: record.name,
                ctx: lastCtxRef.current,
              });
            } catch {
              // ignore
            }
            broadcastP2PPlayers();
            return;
          }

          if (type === 'ctrl:name' && assignedSlot !== null) {
            const p = p2pPlayersRef.current[assignedSlot];
            if (p) {
              p.name = sanitizeName(msg.name, assignedSlot);
              broadcastP2PPlayers();
            }
            return;
          }

          if (type === 'ctrl:cmd' && assignedSlot !== null) {
            const cmd = msg.cmd as HostCommand;
            if (onCmdRef.current && (cmd === 'start' || cmd === 'pause' || cmd === 'back' || cmd === 'restart')) {
              onCmdRef.current(assignedSlot, cmd);
            }
          }
        });

        conn.on('close', () => {
          if (assignedSlot === null) return;
          const p = p2pPlayersRef.current[assignedSlot];
          if (p && p.conn === conn) {
            p.connected = false;
            p.conn = null;
            inputsRef.current[assignedSlot] = { ...EMPTY_INPUT };
            broadcastP2PPlayers();
          }
        });

        conn.on('error', () => {
          // Handled on close
        });
      });

      peer.on('error', (err) => {
        if (!active) return;
        const errType = (err as { type?: string })?.type;
        // If this 4-letter peer ID was still held briefly after a TV refresh, claim a fresh code immediately
        if (errType === 'unavailable-id') {
          try {
            peer.destroy();
          } catch {
            // ignore
          }
          const nextCode = generateRoomCode();
          roomRef.current = nextCode;
          saveHostRoomCode(nextCode);
          setRoomCode(nextCode);
          startPeerP2P(nextCode);
        }
      });

      peer.on('disconnected', () => {
        if (!active) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(() => {
          if (active && peerRef.current && !peerRef.current.destroyed) {
            peerRef.current.reconnect();
          }
        }, 1000);
      });
    };

    detectTransport().then((mode) => {
      if (!active) return;
      if (mode === 'ws') {
        startWebSocket();
      } else {
        startPeerP2P(roomRef.current);
      }
    });

    return () => {
      active = false;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
      try {
        peerRef.current?.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    };
  }, [applyPlayersSnapshot, broadcastP2PPlayers]);

  const sendContext = useCallback((ctx: ControllerContext) => {
    lastCtxRef.current = ctx;
    if (transportRef.current === 'ws') {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ t: 'host:ctx', ...ctx }));
      }
    } else if (transportRef.current === 'p2p') {
      for (const p of p2pPlayersRef.current) {
        if (p?.connected && p.conn?.open) {
          try {
            p.conn.send({ t: 'ctrl:ctx', ...ctx });
          } catch {
            // ignore
          }
        }
      }
    }
  }, []);

  const sendHaptic = useCallback((slot: number | 'all', pattern: number | number[]) => {
    if (transportRef.current === 'ws') {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            t: 'host:fx',
            slot: slot === 'all' ? -1 : slot,
            v: pattern,
          })
        );
      }
    } else if (transportRef.current === 'p2p') {
      const payload = { t: 'fx', v: pattern };
      if (slot === 'all') {
        for (const p of p2pPlayersRef.current) {
          if (p?.connected && p.conn?.open) {
            try {
              p.conn.send(payload);
            } catch {
              // ignore
            }
          }
        }
      } else if (slot >= 0 && slot < 4) {
        const p = p2pPlayersRef.current[slot];
        if (p?.connected && p.conn?.open) {
          try {
            p.conn.send(payload);
          } catch {
            // ignore
          }
        }
      }
    }
  }, []);

  const kickPlayer = useCallback(
    (slot: number) => {
      if (transportRef.current === 'ws') {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ t: 'host:kick', slot }));
        }
      } else if (transportRef.current === 'p2p') {
        const p = p2pPlayersRef.current[slot];
        if (p) {
          try {
            p.conn?.send({ t: 'ctrl:kicked' });
            p.conn?.close();
          } catch {
            // ignore
          }
          p2pPlayersRef.current[slot] = null;
          broadcastP2PPlayers();
        }
      }
    },
    [broadcastP2PPlayers]
  );

  // Build scannable join URL directly from active host origin
  const baseUrl =
    networkInfo.requestOrigin && !networkInfo.requestOrigin.includes('localhost')
      ? networkInfo.requestOrigin
      : networkInfo.appUrl || window.location.origin;

  const isPrivatePreview =
    /(^|\/\/)ais-dev-|aistudio\.google\.com/i.test(baseUrl) ||
    /(^|\.)ais-dev-|aistudio\.google\.com/i.test(window.location.hostname);

  const joinUrl = `${baseUrl.replace(/\/$/, '')}/?join=${roomCode}`;
  const connectedCount = players.filter((p) => p?.connected).length;

  return {
    roomCode,
    joinUrl,
    isPrivatePreview,
    transport,
    lanUrls: networkInfo.lanUrls,
    connected,
    players,
    connectedCount,
    inputsRef,
    sendContext,
    sendHaptic,
    kickPlayer,
  };
}
