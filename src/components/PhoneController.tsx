import React, { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import { Maximize2, Minimize2, Pause, Smartphone, Wifi, WifiOff, RotateCcw } from 'lucide-react';
import type { ControllerContext } from '../types';
import { detectTransport, roomToPeerId, type TransportKind } from '../lib/roomCode';

interface PhoneControllerProps {
  initialRoom: string;
}

const DEVICE_ID_KEY = 'couchbox_device_id';
const PLAYER_NAME_KEY = 'couchbox_player_name';
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

function getOrCreateDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `cb_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return `cb_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function PhoneController({ initialRoom }: PhoneControllerProps) {
  const [roomInput, setRoomInput] = useState(initialRoom.toUpperCase().slice(0, 4));
  const [playerName, setPlayerName] = useState(() => {
    try {
      return localStorage.getItem(PLAYER_NAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [joinedRoom, setJoinedRoom] = useState<string>('');
  const [slot, setSlot] = useState<number | null>(null);
  const [color, setColor] = useState('#FF5A4E');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [ctx, setCtx] = useState<ControllerContext>({
    mode: 'lobby',
    labelA: 'SELECT',
    labelB: 'BACK',
    phase: 'title',
  });

  // Visual thumbstick position (direct DOM transform for zero lag)
  const stickKnobRef = useRef<HTMLDivElement | null>(null);
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const [btnAActive, setBtnAActive] = useState(false);
  const [btnBActive, setBtnBActive] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const transportRef = useRef<TransportKind | null>(null);

  const seqRef = useRef(0);
  const inputRef = useRef({ x: 0, y: 0, a: false, b: false, s: false });
  const lastSentRef = useRef({ x: 0, y: 0, a: false, b: false, s: false, time: 0 });
  const stickPointerIdRef = useRef<number | null>(null);
  const stickOriginRef = useRef<{ x: number; y: number; radius: number }>({
    x: 0,
    y: 0,
    radius: 56,
  });
  const deviceIdRef = useRef(getOrCreateDeviceId());
  const activeRoomRef = useRef(initialRoom.toUpperCase().slice(0, 4));
  const autoJoinedRef = useRef(false);
  const rttRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    rttRef.current = rttMs;
  }, [rttMs]);

  const vibrate = useCallback((pattern: number | number[]) => {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(pattern);
      }
    } catch {
      // Unsupported on iOS Safari — fail silently
    }
  }, []);

  const sendRaw = useCallback((payload: Record<string, unknown>) => {
    if (transportRef.current === 'ws') {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return true;
      }
    } else if (transportRef.current === 'p2p') {
      const conn = connRef.current;
      if (conn && conn.open) {
        try {
          conn.send(payload);
          return true;
        } catch {
          return false;
        }
      }
    }
    return false;
  }, []);

  const transmitInput = useCallback(
    (force = false) => {
      const cur = inputRef.current;
      const prev = lastSentRef.current;
      const now = performance.now();

      const buttonsChanged = cur.a !== prev.a || cur.b !== prev.b || cur.s !== prev.s;
      const axisChanged = Math.abs(cur.x - prev.x) > 0.015 || Math.abs(cur.y - prev.y) > 0.015;
      const moving = Math.abs(cur.x) > 0.01 || Math.abs(cur.y) > 0.01;

      if (!force && !buttonsChanged && !axisChanged && !(moving && now - prev.time > 45)) {
        return;
      }
      if (!force && !buttonsChanged && now - prev.time < 14) {
        return;
      }

      seqRef.current += 1;
      const sent = sendRaw({
        t: 'in',
        x: cur.x,
        y: cur.y,
        a: cur.a,
        b: cur.b,
        s: cur.s,
        q: seqRef.current,
      });
      if (sent) {
        lastSentRef.current = {
          x: cur.x,
          y: cur.y,
          a: cur.a,
          b: cur.b,
          s: cur.s,
          time: now,
        };
      }
    },
    [sendRaw]
  );

  // Periodic keep-active send while stick is held off-center
  useEffect(() => {
    if (status !== 'connected') return;
    const id = window.setInterval(() => {
      const cur = inputRef.current;
      const prev = lastSentRef.current;
      if (Math.abs(cur.x - prev.x) > 0.015 || Math.abs(cur.y - prev.y) > 0.015) {
        transmitInput(false);
      }
    }, 16);
    return () => clearInterval(id);
  }, [status, transmitInput]);

  // Measure real RTT every 2 seconds across either WS or WebRTC P2P
  useEffect(() => {
    if (status !== 'connected') return;
    const sendPing = () => {
      sendRaw({ t: 'ping', ts: performance.now(), rtt: rttRef.current ?? undefined });
    };
    sendPing();
    const id = window.setInterval(sendPing, 2000);
    return () => clearInterval(id);
  }, [status, sendRaw]);

  // Keep phone screen awake while controller is active
  useEffect(() => {
    if (status !== 'connected') return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: string) => Promise<{ release: () => Promise<void> }> };
    };
    nav.wakeLock
      ?.request('screen')
      .then((wl) => {
        wakeLock = wl;
      })
      .catch(() => {});
    return () => {
      wakeLock?.release().catch(() => {});
    };
  }, [status]);

  const handleServerMessage = useCallback(
    (msg: Record<string, unknown>) => {
      if (msg.t === 'pong' && typeof msg.ts === 'number') {
        const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
        setRttMs(rtt);
        return;
      }

      if (msg.t === 'ctrl:joined') {
        setJoinedRoom(String(msg.room));
        setSlot(typeof msg.slot === 'number' ? msg.slot : 0);
        setColor(typeof msg.color === 'string' ? msg.color : '#FF5A4E');
        if (typeof msg.name === 'string') setPlayerName(msg.name);
        if (msg.ctx && typeof msg.ctx === 'object') {
          setCtx(msg.ctx as ControllerContext);
        }
        setStatus('connected');
        vibrate([25, 30, 25]);
        return;
      }

      if (msg.t === 'ctrl:ctx') {
        setCtx({
          mode: (msg.mode as ControllerContext['mode']) || 'lobby',
          labelA: typeof msg.labelA === 'string' ? msg.labelA : 'A',
          labelB: typeof msg.labelB === 'string' ? msg.labelB : 'B',
          phase: (msg.phase as ControllerContext['phase']) || 'playing',
        });
        return;
      }

      if (msg.t === 'fx') {
        const vib = msg.v;
        if (typeof vib === 'number' || Array.isArray(vib)) {
          vibrate(vib as number | number[]);
        }
        return;
      }

      if (msg.t === 'ctrl:error') {
        setErrorMsg(typeof msg.message === 'string' ? msg.message : 'Unable to join room.');
        setStatus('error');
        setJoinedRoom('');
        return;
      }

      if (msg.t === 'ctrl:kicked') {
        setErrorMsg('Disconnected from the host screen.');
        setStatus('idle');
        setJoinedRoom('');
        setSlot(null);
      }
    },
    [vibrate]
  );

  const cleanupConnections = useCallback(() => {
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    try {
      connRef.current?.close();
    } catch {
      // ignore
    }
    connRef.current = null;
    try {
      peerRef.current?.destroy();
    } catch {
      // ignore
    }
    peerRef.current = null;
  }, []);

  const connectToRoom = useCallback(
    async (codeToJoin: string, customName?: string) => {
      const clean = codeToJoin.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (clean.length !== 4) {
        setErrorMsg('Enter the 4-letter code shown on your TV.');
        setStatus('error');
        return;
      }

      activeRoomRef.current = clean;
      setErrorMsg('');
      setStatus('connecting');
      cleanupConnections();

      const mode = await detectTransport();
      if (!mountedRef.current || activeRoomRef.current !== clean) return;
      transportRef.current = mode;

      const joinPayload = {
        t: 'ctrl:join',
        room: clean,
        deviceId: deviceIdRef.current,
        name: (customName ?? playerName).trim() || undefined,
      };

      if (mode === 'ws') {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
        wsRef.current = ws;

        ws.onopen = () => {
          ws.send(JSON.stringify(joinPayload));
        };

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }
          handleServerMessage(msg);
        };

        ws.onclose = () => {
          if (wsRef.current !== ws || !mountedRef.current) return;
          setStatus((prev) => (prev === 'error' || prev === 'idle' ? prev : 'connecting'));
          if (activeRoomRef.current) {
            window.setTimeout(() => {
              if (wsRef.current === ws && mountedRef.current && activeRoomRef.current) {
                connectToRoom(activeRoomRef.current);
              }
            }, 900);
          }
        };

        ws.onerror = () => {
          setErrorMsg('Connection interrupted. Retrying…');
        };
      } else {
        // Direct WebRTC P2P mode (works on Vercel, GitHub Pages, Netlify, and everywhere with zero backend!)
        const peer = new Peer({
          debug: 0,
          config: { iceServers: ICE_SERVERS },
        });
        peerRef.current = peer;

        const connectTimeout = window.setTimeout(() => {
          if (peerRef.current === peer && mountedRef.current && !connRef.current?.open) {
            setErrorMsg('Could not reach that room. Make sure the TV screen is open with code ' + clean + '.');
            setStatus('error');
            cleanupConnections();
          }
        }, 12000);

        peer.on('open', () => {
          if (peerRef.current !== peer || !mountedRef.current) return;
          const hostPeerId = roomToPeerId(clean);
          const conn = peer.connect(hostPeerId, {
            reliable: true,
            serialization: 'json',
          });
          connRef.current = conn;

          conn.on('open', () => {
            window.clearTimeout(connectTimeout);
            if (!mountedRef.current) return;
            conn.send(joinPayload);
          });

          conn.on('data', (raw) => {
            if (!raw || typeof raw !== 'object') return;
            handleServerMessage(raw as Record<string, unknown>);
          });

          conn.on('close', () => {
            window.clearTimeout(connectTimeout);
            if (connRef.current !== conn || !mountedRef.current) return;
            setStatus((prev) => (prev === 'error' || prev === 'idle' ? prev : 'connecting'));
            if (activeRoomRef.current) {
              window.setTimeout(() => {
                if (connRef.current === conn && mountedRef.current && activeRoomRef.current) {
                  connectToRoom(activeRoomRef.current);
                }
              }, 1100);
            }
          });

          conn.on('error', () => {
            window.clearTimeout(connectTimeout);
            setErrorMsg('Room connection lost. Check the code and retry.');
            setStatus('error');
          });
        });

        peer.on('error', (err) => {
          window.clearTimeout(connectTimeout);
          if (peerRef.current !== peer || !mountedRef.current) return;
          const errType = (err as { type?: string })?.type;
          if (errType === 'peer-unavailable') {
            setErrorMsg(`Room ${clean} not found. Check the 4-letter code on your TV screen.`);
          } else {
            setErrorMsg('Unable to connect to the host screen. Tap Connect to retry.');
          }
          setStatus('error');
          setJoinedRoom('');
        });
      }
    },
    [cleanupConnections, handleServerMessage, playerName]
  );

  // Auto-join if opened via QR code URL (?join=XXXX)
  useEffect(() => {
    mountedRef.current = true;
    if (initialRoom.length === 4 && !autoJoinedRef.current) {
      autoJoinedRef.current = true;
      connectToRoom(initialRoom);
    }
    return () => {
      mountedRef.current = false;
      cleanupConnections();
    };
  }, [initialRoom, connectToRoom, cleanupConnections]);

  // Track fullscreen changes
  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  const sendCommand = (cmd: 'start' | 'pause' | 'back' | 'restart') => {
    vibrate(18);
    sendRaw({ t: 'ctrl:cmd', cmd });
  };

  const saveName = (nextName: string) => {
    setPlayerName(nextName);
    setEditingName(false);
    try {
      localStorage.setItem(PLAYER_NAME_KEY, nextName);
    } catch {
      // ignore
    }
    sendRaw({ t: 'ctrl:name', name: nextName });
  };

  // --- Low-Latency Virtual Thumbstick ---
  const updateKnobVisual = (dx: number, dy: number) => {
    if (stickKnobRef.current) {
      stickKnobRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    }
  };

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerIdRef.current = e.pointerId;

    const baseRect = stickBaseRef.current?.getBoundingClientRect();
    const radius = baseRect ? baseRect.width * 0.42 : 56;
    const cx = baseRect ? baseRect.left + baseRect.width / 2 : e.clientX;
    const cy = baseRect ? baseRect.top + baseRect.height / 2 : e.clientY;
    stickOriginRef.current = { x: cx, y: cy, radius };

    processStickMove(e.clientX, e.clientY);
  };

  const processStickMove = (clientX: number, clientY: number) => {
    const { x: ox, y: oy, radius } = stickOriginRef.current;
    let dx = clientX - ox;
    let dy = clientY - oy;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) {
      const s = radius / dist;
      dx *= s;
      dy *= s;
    }

    updateKnobVisual(dx, dy);

    const rawNx = dx / radius;
    const rawNy = dy / radius;
    const mag = Math.hypot(rawNx, rawNy);
    const deadzone = 0.08;
    if (mag < deadzone) {
      inputRef.current.x = 0;
      inputRef.current.y = 0;
    } else {
      const scaled = (mag - deadzone) / (1 - deadzone);
      inputRef.current.x = Math.max(-1, Math.min(1, (rawNx / mag) * scaled));
      inputRef.current.y = Math.max(-1, Math.min(1, (rawNy / mag) * scaled));
    }
    transmitInput(false);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    processStickMove(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerIdRef.current !== e.pointerId) return;
    stickPointerIdRef.current = null;
    updateKnobVisual(0, 0);
    inputRef.current.x = 0;
    inputRef.current.y = 0;
    transmitInput(true);
  };

  // --- Low-Latency Action Buttons ---
  const handleButtonDown = (btn: 'a' | 'b') => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    inputRef.current[btn] = true;
    if (btn === 'a') setBtnAActive(true);
    else setBtnBActive(true);
    vibrate(14);
    transmitInput(true);
  };

  const handleButtonUp = (btn: 'a' | 'b') => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    inputRef.current[btn] = false;
    if (btn === 'a') setBtnAActive(false);
    else setBtnBActive(false);
    transmitInput(true);
  };

  // --- Unpaired / Join Screen ---
  if (!joinedRoom || status === 'error' || slot === null) {
    return (
      <div className="min-h-dvh bg-[#0B0F14] text-[#F4F1EA] flex flex-col justify-between p-6 max-w-md mx-auto">
        <div className="flex items-center justify-between">
          <span className="font-display font-bold text-xl tracking-tight">Couchbox</span>
          <span className="text-xs text-[#9AA5B4] flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5" />
            Phone Controller
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            connectToRoom(roomInput);
          }}
          className="my-auto py-8 flex flex-col gap-6"
        >
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-balance">
              Pair with your screen
            </h1>
            <p className="text-sm text-[#9AA5B4] mt-2 leading-relaxed">
              Enter the 4-letter room code shown on your TV or laptop to turn this phone into a
              low-latency controller.
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[#9AA5B4]">Room code</span>
              <input
                type="text"
                value={roomInput}
                onChange={(e) =>
                  setRoomInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))
                }
                placeholder="ABCD"
                autoComplete="off"
                autoCapitalize="characters"
                className="font-mono-tabular text-3xl font-bold tracking-[0.28em] text-center bg-[#131922] border border-white/12 rounded-xl py-4 px-4 focus:outline-none focus:border-[#FF5A4E] transition-colors"
              />
            </label>

            <label className="flex flex-col gap-2">
              <span className="text-xs font-medium text-[#9AA5B4]">Nickname (optional)</span>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value.slice(0, 14))}
                placeholder="Player"
                className="text-base bg-[#131922] border border-white/12 rounded-xl py-3 px-4 focus:outline-none focus:border-[#FF5A4E] transition-colors"
              />
            </label>
          </div>

          {errorMsg && (
            <p className="text-sm text-[#FF7D73] bg-[#FF5A4E]/10 border border-[#FF5A4E]/30 rounded-lg px-3.5 py-2.5">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={status === 'connecting' || roomInput.length !== 4}
            className="w-full py-4 rounded-xl bg-[#FF5A4E] text-[#0B0F14] font-display font-bold text-base tracking-tight hover:bg-[#ff6e63] disabled:opacity-45 disabled:pointer-events-none transition-colors"
          >
            {status === 'connecting' ? 'Connecting…' : 'Connect controller'}
          </button>
        </form>

        <p className="text-xs text-[#9AA5B4] text-center">
          Supports up to 4 phones on one shared screen.
        </p>
      </div>
    );
  }

  // --- Connected Console Controller Pad ---
  const showStartCta = ctx.phase === 'title' || ctx.phase === 'gameover';
  const showResumePause = ctx.phase === 'playing' || ctx.phase === 'paused';

  return (
    <div
      className="controller-surface fixed inset-0 bg-[#0B0F14] text-[#F4F1EA] flex flex-col overflow-hidden"
      style={{
        paddingTop: 'max(env(safe-area-inset-top), 10px)',
        paddingBottom: 'max(env(safe-area-inset-bottom), 14px)',
        paddingLeft: 'max(env(safe-area-inset-left), 14px)',
        paddingRight: 'max(env(safe-area-inset-right), 14px)',
      }}
    >
      {/* Slim Top Status & Action Bar */}
      <div className="flex items-center justify-between gap-3 h-11 shrink-0 px-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: status === 'connected' ? color : '#F5B73B' }}
            aria-label={status === 'connected' ? 'Connected' : 'Reconnecting'}
          />
          <span
            className="font-mono-tabular font-bold text-sm tracking-tight shrink-0"
            style={{ color }}
          >
            P{slot + 1}
          </span>
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveName(playerName);
              }}
              className="flex items-center gap-1"
            >
              <input
                type="text"
                autoFocus
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value.slice(0, 14))}
                onBlur={() => saveName(playerName)}
                className="bg-[#1A222D] text-[#F4F1EA] text-xs px-2 py-1 rounded border border-white/15 w-28 focus:outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setEditingName(true)}
              className="text-sm font-medium text-[#F4F1EA] truncate max-w-[120px] text-left"
              title="Tap to rename"
            >
              {playerName || `Player ${slot + 1}`}
            </button>
          )}
          <span className="text-xs text-[#9AA5B4] hidden sm:inline">·</span>
          <span className="font-mono-tabular text-xs text-[#9AA5B4] hidden sm:inline">
            Room {joinedRoom}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono-tabular text-xs text-[#9AA5B4] flex items-center gap-1 pr-1">
            {status === 'connected' ? (
              <Wifi className="w-3.5 h-3.5" style={{ color }} />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#F5B73B]" />
            )}
            {rttMs !== null ? `${rttMs} ms` : '…'}
          </span>

          {showStartCta && (
            <button
              type="button"
              onClick={() => sendCommand(ctx.phase === 'gameover' ? 'restart' : 'start')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#0B0F14] transition-transform active:scale-95 whitespace-nowrap"
              style={{ backgroundColor: color }}
            >
              {ctx.phase === 'gameover' ? (
                <span className="flex items-center gap-1">
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry
                </span>
              ) : (
                'Start'
              )}
            </button>
          )}

          {showResumePause && (
            <button
              type="button"
              onClick={() => sendCommand('pause')}
              className="h-9 px-3 rounded-lg bg-[#1A222D] border border-white/10 text-xs font-medium text-[#F4F1EA] flex items-center gap-1.5 active:scale-95 transition-transform"
              aria-label="Pause or resume game"
            >
              <Pause className="w-3.5 h-3.5" />
              {ctx.phase === 'paused' ? 'Resume' : 'Pause'}
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="h-9 w-9 rounded-lg bg-[#1A222D] border border-white/10 flex items-center justify-center text-[#9AA5B4] hover:text-[#F4F1EA] active:scale-95 transition-transform"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Controller Grip — adapts cleanly to landscape AND portrait */}
      <div className="flex-1 flex flex-col landscape:flex-row sm:flex-row items-stretch justify-between gap-4 pt-2 pb-1 min-h-0">
        {/* Left Zone: Floating / Anchored Analog Thumbstick */}
        <div
          className="flex-1 flex items-center justify-center relative rounded-2xl bg-[#11161F] border border-white/[0.06]"
          onPointerDown={handleStickDown}
          onPointerMove={handleStickMove}
          onPointerUp={handleStickUp}
          onPointerCancel={handleStickUp}
        >
          <div
            ref={stickBaseRef}
            className="relative w-40 h-40 sm:w-44 sm:h-44 rounded-full bg-[#0B0F14] border-2 flex items-center justify-center shadow-inner"
            style={{ borderColor: `${color}45` }}
          >
            <div className="absolute inset-4 rounded-full border border-white/[0.05] pointer-events-none" />
            <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-white/15" />
            <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-white/15" />
            <div className="absolute left-2.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-white/15" />
            <div className="absolute right-2.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-white/15" />

            <div
              ref={stickKnobRef}
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 shadow-lg will-change-transform flex items-center justify-center"
              style={{
                background: `radial-gradient(circle at 32% 30%, #2B3545, #141A23)`,
                borderColor: color,
                boxShadow: `0 6px 20px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.12)`,
              }}
            >
              <div
                className="w-5 h-5 rounded-full opacity-75"
                style={{ backgroundColor: color }}
              />
            </div>
          </div>
          <span className="absolute bottom-3 text-[11px] text-[#9AA5B4] tracking-wide pointer-events-none">
            Move
          </span>
        </div>

        {/* Right Zone: Dual Console Action Buttons */}
        <div className="flex-1 flex flex-col items-center justify-center rounded-2xl bg-[#11161F] border border-white/[0.06] relative px-4 py-4">
          <div className="flex items-center justify-center gap-6 sm:gap-8">
            <div className="flex flex-col items-center gap-2 mt-10">
              <button
                type="button"
                onPointerDown={handleButtonDown('b')}
                onPointerUp={handleButtonUp('b')}
                onPointerCancel={handleButtonUp('b')}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-2 flex flex-col items-center justify-center transition-transform duration-75 will-change-transform active:scale-95"
                style={{
                  backgroundColor: btnBActive ? '#F5B73B' : '#18202B',
                  borderColor: btnBActive ? '#FFE099' : '#F5B73B',
                  color: btnBActive ? '#0B0F14' : '#F4F1EA',
                  transform: btnBActive ? 'scale(0.92)' : 'scale(1)',
                  boxShadow: btnBActive
                    ? '0 0 28px rgba(245,183,59,0.45)'
                    : '0 8px 22px rgba(0,0,0,0.45)',
                }}
              >
                <span className="font-display font-bold text-2xl leading-none">B</span>
                <span className="text-[11px] font-semibold tracking-wide mt-1 opacity-90">
                  {ctx.labelB}
                </span>
              </button>
            </div>

            <div className="flex flex-col items-center gap-2 -mt-6">
              <button
                type="button"
                onPointerDown={handleButtonDown('a')}
                onPointerUp={handleButtonUp('a')}
                onPointerCancel={handleButtonUp('a')}
                className="w-28 h-28 sm:w-32 sm:h-32 rounded-full border-2 flex flex-col items-center justify-center transition-transform duration-75 will-change-transform active:scale-95"
                style={{
                  backgroundColor: btnAActive ? color : `${color}22`,
                  borderColor: color,
                  color: btnAActive ? '#0B0F14' : '#F4F1EA',
                  transform: btnAActive ? 'scale(0.92)' : 'scale(1)',
                  boxShadow: btnAActive
                    ? `0 0 32px ${color}88`
                    : '0 8px 24px rgba(0,0,0,0.45)',
                }}
              >
                <span className="font-display font-bold text-3xl leading-none">A</span>
                <span className="text-[11px] font-semibold tracking-wide mt-1 opacity-95">
                  {ctx.labelA}
                </span>
              </button>
            </div>
          </div>

          <div className="absolute bottom-3 flex items-center gap-4 text-[11px] text-[#9AA5B4]">
            <button
              type="button"
              onClick={() => sendCommand('back')}
              className="hover:text-[#F4F1EA] underline underline-offset-4 decoration-white/20"
            >
              Back to Hub
            </button>
            <span>·</span>
            <span>Room {joinedRoom}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
