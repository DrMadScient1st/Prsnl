import React, { useEffect, useRef } from 'react';
import { ArrowLeft, Smartphone } from 'lucide-react';
import type { ControllerContext, ControllerInput, PlayerSlot } from '../types';
import { PLAYER_COLORS } from '../types';
import { sfx } from '../lib/audio';

interface ControllerSandboxProps {
  inputsRef: React.MutableRefObject<ControllerInput[]>;
  players: (PlayerSlot | null)[];
  sendContext: (ctx: ControllerContext) => void;
  sendHaptic: (slot: number | 'all', pattern: number | number[]) => void;
  onExit: () => void;
  onOpenPair: () => void;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  color: string;
  alpha: number;
}

export function ControllerSandbox({
  inputsRef,
  players,
  sendContext,
  sendHaptic,
  onExit,
  onOpenPair,
}: ControllerSandboxProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playersRef = useRef(players);

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    sendContext({
      mode: 'sandbox',
      labelA: 'PULSE',
      labelB: 'BOOST',
      phase: 'playing',
    });
  }, [sendContext]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let last = performance.now();
    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const keys = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      keys.add(e.code);
      if (e.code === 'Escape') onExit();
    };
    const onUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => keys.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);

    const pods = [0, 1, 2, 3].map((slot) => ({
      slot,
      x: width / 2 + (slot - 1.5) * 110,
      y: height / 2,
      vx: 0,
      vy: 0,
      prevA: false,
      color: PLAYER_COLORS[slot],
    }));

    let ripples: Ripple[] = [];

    const loop = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      ctx.fillStyle = '#0B0F14';
      ctx.fillRect(0, 0, width, height);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.04)';
      ctx.lineWidth = 1;
      const step = 64;
      for (let x = 0; x < width; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let y = 0; y < height; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Update pods
      for (const pod of pods) {
        const pad = inputsRef.current[pod.slot];
        let ix = pad ? pad.x : 0;
        let iy = pad ? pad.y : 0;
        let a = Boolean(pad?.a);
        let b = Boolean(pad?.b);

        if (pod.slot === 0) {
          if (keys.has('KeyA')) ix -= 1;
          if (keys.has('KeyD')) ix += 1;
          if (keys.has('KeyW')) iy -= 1;
          if (keys.has('KeyS')) iy += 1;
          if (keys.has('Space')) a = true;
          if (keys.has('ShiftLeft')) b = true;
        } else if (pod.slot === 1) {
          if (keys.has('ArrowLeft')) ix -= 1;
          if (keys.has('ArrowRight')) ix += 1;
          if (keys.has('ArrowUp')) iy -= 1;
          if (keys.has('ArrowDown')) iy += 1;
          if (keys.has('Enter')) a = true;
        }

        const speed = b ? 580 : 370;
        pod.vx += (ix * speed - pod.vx) * Math.min(1, dt * 14);
        pod.vy += (iy * speed - pod.vy) * Math.min(1, dt * 14);
        pod.x = Math.max(40, Math.min(width - 40, pod.x + pod.vx * dt));
        pod.y = Math.max(96, Math.min(height - 56, pod.y + pod.vy * dt));

        if (a && !pod.prevA) {
          ripples.push({ x: pod.x, y: pod.y, r: 18, color: pod.color, alpha: 0.9 });
          sfx.collect(pod.slot + 1);
          sendHaptic(pod.slot, 20);
        }
        pod.prevA = a;
      }

      // Draw ripples
      ripples = ripples.filter((rp) => {
        rp.r += dt * 320;
        rp.alpha -= dt * 1.9;
        if (rp.alpha <= 0) return false;
        ctx.strokeStyle = rp.color;
        ctx.globalAlpha = rp.alpha;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        return true;
      });

      // Draw all 4 pods
      for (const pod of pods) {
        const slotInfo = playersRef.current[pod.slot];
        const active = Boolean(slotInfo?.connected) || pod.slot === 0;
        ctx.save();
        ctx.translate(pod.x, pod.y);
        ctx.globalAlpha = active ? 1 : 0.25;

        ctx.fillStyle = '#131922';
        ctx.strokeStyle = pod.color;
        ctx.lineWidth = active ? 3.5 : 2;
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = pod.color;
        ctx.font = 'bold 13px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`P${pod.slot + 1}`, 0, 0);

        if (slotInfo?.connected) {
          ctx.fillStyle = '#9AA5B4';
          ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(`${slotInfo.name} · ${slotInfo.rttMs || '—'} ms`, 0, 42);
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [inputsRef, onExit, sendHaptic]);

  return (
    <div className="fixed inset-0 bg-[#0B0F14] overflow-hidden select-none">
      <canvas ref={canvasRef} className="block w-full h-full" />

      <div className="fixed inset-x-0 top-0 px-6 pt-5 flex items-center justify-between pointer-events-none z-10">
        <div className="flex items-center gap-3 pointer-events-auto">
          <button
            type="button"
            onClick={onExit}
            className="h-10 px-3.5 rounded-lg bg-[#131922]/90 border border-white/10 text-sm flex items-center gap-2 hover:bg-[#1E2735] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Hub
          </button>
          <div>
            <div className="font-display font-bold text-base">4-Player Controller Check</div>
            <div className="text-xs text-[#9AA5B4]">
              Move sticks, tap A to pulse, hold B to boost
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenPair}
          className="pointer-events-auto h-10 px-4 rounded-lg bg-[#F5B73B] text-[#0B0F14] text-sm font-semibold flex items-center gap-2 hover:bg-[#ffc655] transition-colors"
        >
          <Smartphone className="w-4 h-4" />
          Pair Phones ({players.filter((p) => p?.connected).length}/4)
        </button>
      </div>
    </div>
  );
}
