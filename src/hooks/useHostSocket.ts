import { useCallback, useEffect, useRef, useState } from 'react';
import type { ControllerContext, ControllerInput, PlayerSlot } from '../types';
import { EMPTY_INPUT } from '../types';
import { sfx } from '../lib/audio';

export type HostCommand = 'start' | 'pause' | 'back' | 'restart';

interface UseHostSocketOptions {
  onCommand?: (slot: number, cmd: HostCommand) => void;
}

const ROOM_STORAGE_KEY = 'couchbox_host_room';

function createEmptyInputs(): ControllerInput[] {
  return [
    { ...EMPTY_INPUT },
    { ...EMPTY_INPUT },
    { ...EMPTY_INPUT },
    { ...EMPTY_INPUT },
  ];
}

export function useHostSocket(options?: UseHostSocketOptions) {
  const [roomCode, setRoomCode] = useState<string>('');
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
  const roomRef = useRef<string>('');
  const lastCtxRef = useRef<ControllerContext | null>(null);
  const onCmdRef = useRef(options?.onCommand);
  const prevConnectedSlotsRef = useRef<boolean[]>([false, false, false, false]);

  useEffect(() => {
    onCmdRef.current = options?.onCommand;
  }, [options?.onCommand]);

  useEffect(() => {
    fetch('/api/network-info')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setNetworkInfo({
            appUrl: data.appUrl ?? null,
            requestOrigin: data.requestOrigin ?? null,
            lanUrls: Array.isArray(data.lanUrls) ? data.lanUrls : [],
          });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;
    let retryDelay = 400;

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        retryDelay = 400;
        setConnected(true);
        const savedRoom = roomRef.current || sessionStorage.getItem(ROOM_STORAGE_KEY) || '';
        ws.send(JSON.stringify({ t: 'host:create', room: savedRoom || undefined }));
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

        // Hot path: controller input frame — zero React state updates!
        if (type === 'in') {
          const slot = msg.slot as number;
          if (slot >= 0 && slot < 4) {
            const target = inputsRef.current[slot];
            target.x = typeof msg.x === 'number' ? msg.x : 0;
            target.y = typeof msg.y === 'number' ? msg.y : 0;
            target.a = Boolean(msg.a);
            target.b = Boolean(msg.b);
            target.s = Boolean(msg.s);
            target.q = typeof msg.q === 'number' ? msg.q : 0;
          }
          return;
        }

        if (type === 'host:ready') {
          const code = typeof msg.room === 'string' ? msg.room : '';
          roomRef.current = code;
          sessionStorage.setItem(ROOM_STORAGE_KEY, code);
          setRoomCode(code);
          if (Array.isArray(msg.players)) {
            setPlayers(msg.players as (PlayerSlot | null)[]);
          }
          if (lastCtxRef.current) {
            ws.send(JSON.stringify({ t: 'host:ctx', ...lastCtxRef.current }));
          }
          return;
        }

        if (type === 'room:players' && Array.isArray(msg.players)) {
          const next = msg.players as (PlayerSlot | null)[];
          // Play subtle chime when a new phone connects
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
        reconnectTimer = window.setTimeout(connect, retryDelay);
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

    connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    };
  }, []);

  const sendContext = useCallback((ctx: ControllerContext) => {
    lastCtxRef.current = ctx;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: 'host:ctx', ...ctx }));
    }
  }, []);

  const sendHaptic = useCallback((slot: number | 'all', pattern: number | number[]) => {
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
  }, []);

  const kickPlayer = useCallback((slot: number) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: 'host:kick', slot }));
    }
  }, []);

  // Build best scannable join URL (must match the host's own server origin so rooms sync!)
  const baseUrl =
    networkInfo.requestOrigin && !networkInfo.requestOrigin.includes('localhost')
      ? networkInfo.requestOrigin
      : networkInfo.appUrl || window.location.origin;

  const isPrivatePreview =
    /(^|\/\/)ais-dev-|aistudio\.google\.com/i.test(baseUrl) ||
    /(^|\.)ais-dev-|aistudio\.google\.com/i.test(window.location.hostname);

  const joinUrl = roomCode ? `${baseUrl.replace(/\/$/, '')}/?join=${roomCode}` : '';

  const connectedCount = players.filter((p) => p?.connected).length;

  return {
    roomCode,
    joinUrl,
    isPrivatePreview,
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
