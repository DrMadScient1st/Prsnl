const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HOST_ROOM_KEY = 'couchbox_host_room';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function getOrCreateHostRoomCode(): string {
  try {
    const existing = sessionStorage.getItem(HOST_ROOM_KEY);
    if (existing && /^[A-Z0-9]{4}$/.test(existing)) {
      return existing;
    }
    const fresh = generateRoomCode();
    sessionStorage.setItem(HOST_ROOM_KEY, fresh);
    return fresh;
  } catch {
    return generateRoomCode();
  }
}

export function saveHostRoomCode(code: string) {
  try {
    sessionStorage.setItem(HOST_ROOM_KEY, code);
  } catch {
    // ignore
  }
}

export function roomToPeerId(code: string): string {
  return `couchbox-v1-${code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)}`;
}

export type TransportKind = 'ws' | 'p2p';

/**
 * Checks whether the custom Express + WebSocket backend (/api/health) is running.
 * On static hosts like Vercel / Netlify / GitHub Pages, this returns false quickly
 * so the app automatically switches to direct low-latency PeerJS WebRTC P2P!
 */
export async function detectTransport(): Promise<TransportKind> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1400);
  try {
    const res = await fetch('/api/health', {
      signal: controller.signal,
      cache: 'no-store',
    });
    window.clearTimeout(timeout);
    if (!res.ok) return 'p2p';
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return 'p2p';
    const data = await res.json();
    return data && data.ok === true ? 'ws' : 'p2p';
  } catch {
    window.clearTimeout(timeout);
    return 'p2p';
  }
}
