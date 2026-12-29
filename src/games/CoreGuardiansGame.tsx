import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Pause, Play, RotateCcw, Volume2, VolumeX, HeartHandshake, Shield } from 'lucide-react';
import type { ControllerContext, ControllerInput, GamePhase, PlayerSlot } from '../types';
import { sfx } from '../lib/audio';

interface CoreGuardiansGameProps {
  inputsRef: React.MutableRefObject<ControllerInput[]>;
  players: (PlayerSlot | null)[];
  sendContext: (ctx: ControllerContext) => void;
  sendHaptic: (slot: number | 'all', pattern: number | number[]) => void;
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  externalCommandRef: React.MutableRefObject<((cmd: 'start' | 'pause' | 'back' | 'restart') => void) | null>;
}

const HIGH_SCORE_KEY = 'couchbox_core_guardians_best';

interface Guardian {
  slot: number;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  downed: boolean;
  reviveProgress: number;
  invuln: number;
  dashTimer: number;
  dashCooldown: number;
  fireTimer: number;
  tetherHeld: boolean;
  prevA: boolean;
  hits: number;
  revives: number;
}

interface Drone {
  id: number;
  kind: 'swarmer' | 'armored' | 'rammer';
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  hp: number;
  maxHp: number;
  flash: number;
  tetherCooldown: number;
  chargeTimer: number;
}

interface Bolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  slot: number;
  life: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.001) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function CoreGuardiansGame({
  inputsRef,
  players,
  sendContext,
  sendHaptic,
  onExit,
  muted,
  onToggleMute,
  externalCommandRef,
}: CoreGuardiansGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState({
    score: 0,
    best: (() => {
      try {
        return Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
      } catch {
        return 0;
      }
    })(),
    coreHp: 100,
    wave: 1,
    tetherActive: false,
    p2Bot: true,
    p1Down: false,
    p2Down: false,
    tetherKills: 0,
  });

  const phaseRef = useRef<GamePhase>('title');
  const playersRef = useRef(players);
  const startGameRef = useRef<() => void>(() => {});
  const togglePauseRef = useRef<() => void>(() => {});

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  useEffect(() => {
    phaseRef.current = phase;
    sendContext({
      mode: 'core-guardians',
      labelA: 'DASH',
      labelB: 'TETHER',
      phase,
    });
  }, [phase, sendContext]);

  useEffect(() => {
    externalCommandRef.current = (cmd) => {
      if (cmd === 'start' || cmd === 'restart') {
        if (phaseRef.current === 'title' || phaseRef.current === 'gameover') {
          startGameRef.current();
        }
      } else if (cmd === 'pause') {
        if (phaseRef.current === 'playing' || phaseRef.current === 'paused') {
          togglePauseRef.current();
        }
      } else if (cmd === 'back') {
        onExit();
      }
    };
    return () => {
      externalCommandRef.current = null;
    };
  }, [externalCommandRef, onExit]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let width = window.innerWidth;
    let height = window.innerHeight;
    let arenaR = Math.min(width, height) * 0.43;
    let cx = width / 2;
    let cy = height / 2;
    const CORE_R = 46;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = width / 2;
      cy = height / 2;
      arenaR = Math.max(200, Math.min(width * 0.46, height * 0.43));
    };
    resize();
    window.addEventListener('resize', resize);

    const keys = new Set<string>();
    let p2KeyboardUsed = false;
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Slash'].includes(e.code)) {
        p2KeyboardUsed = true;
      }
      keys.add(e.code);
      if (e.code === 'Escape' && (phaseRef.current === 'playing' || phaseRef.current === 'paused')) {
        togglePauseRef.current();
      } else if (
        (e.code === 'Enter' || e.code === 'Space') &&
        (phaseRef.current === 'title' || phaseRef.current === 'gameover')
      ) {
        startGameRef.current();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => keys.delete(e.code);
    const onBlur = () => keys.clear();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let nextDroneId = 1;
    const makeGuardian = (slot: number, startX: number): Guardian => ({
      slot,
      color: slot === 0 ? '#FF5A4E' : '#1ED2C4',
      x: startX,
      y: 0,
      vx: 0,
      vy: 0,
      angle: slot === 0 ? Math.PI : 0,
      hp: 3,
      downed: false,
      reviveProgress: 0,
      invuln: 1.0,
      dashTimer: 0,
      dashCooldown: 0,
      fireTimer: 0,
      tetherHeld: false,
      prevA: false,
      hits: 0,
      revives: 0,
    });

    const state = {
      guardians: [makeGuardian(0, -110), makeGuardian(1, 110)],
      drones: [] as Drone[],
      bolts: [] as Bolt[],
      particles: [] as Particle[],
      coreHp: 100,
      coreFlash: 0,
      wave: 1,
      waveKills: 0,
      waveTarget: 8,
      spawnTimer: 0.6,
      waveBanner: 0,
      score: 0,
      best: (() => {
        try {
          return Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
        } catch {
          return 0;
        }
      })(),
      tetherKills: 0,
      tetherActive: false,
      hitstop: 0,
      shake: 0,
      elapsed: 0,
      hudTimer: 0,
    };

    const spawnParticles = (x: number, y: number, color: string, count: number, speed = 175) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.25 + Math.random() * 0.85);
        const maxLife = 0.25 + Math.random() * 0.35;
        state.particles.push({
          x,
          y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: maxLife,
          maxLife,
          size: 2 + Math.random() * 3.5,
          color,
        });
      }
      if (state.particles.length > 280) state.particles.splice(0, state.particles.length - 280);
    };

    const spawnDrone = () => {
      const a = Math.random() * Math.PI * 2;
      const dist = arenaR + 36;
      const roll = Math.random();
      let kind: Drone['kind'] = 'swarmer';
      if (state.wave >= 2 && roll > 0.68) kind = 'armored';
      else if (state.wave >= 3 && roll < 0.24) kind = 'rammer';

      const maxHp = kind === 'armored' ? 8 : kind === 'rammer' ? 4 : 2;
      const r = kind === 'armored' ? 21 : kind === 'rammer' ? 14 : 13;
      state.drones.push({
        id: nextDroneId++,
        kind,
        x: Math.cos(a) * dist,
        y: Math.sin(a) * dist,
        vx: 0,
        vy: 0,
        r,
        hp: maxHp,
        maxHp,
        flash: 0,
        tetherCooldown: 0,
        chargeTimer: 1.4,
      });
    };

    const resetWorld = () => {
      state.guardians = [makeGuardian(0, -110), makeGuardian(1, 110)];
      state.drones = [];
      state.bolts = [];
      state.particles = [];
      state.coreHp = 100;
      state.coreFlash = 0;
      state.wave = 1;
      state.waveKills = 0;
      state.waveTarget = 8;
      state.spawnTimer = 0.5;
      state.waveBanner = 1.6;
      state.score = 0;
      state.tetherKills = 0;
      state.tetherActive = false;
      state.hitstop = 0;
      state.shake = 0;
      state.elapsed = 0;
      setHud({
        score: 0,
        best: state.best,
        coreHp: 100,
        wave: 1,
        tetherActive: false,
        p2Bot: !playersRef.current[1]?.connected && !p2KeyboardUsed,
        p1Down: false,
        p2Down: false,
        tetherKills: 0,
      });
    };

    startGameRef.current = () => {
      sfx.unlock();
      sfx.uiClick();
      resetWorld();
      phaseRef.current = 'playing';
      setPhase('playing');
    };

    togglePauseRef.current = () => {
      sfx.uiClick();
      const next = phaseRef.current === 'paused' ? 'playing' : 'paused';
      phaseRef.current = next;
      setPhase(next);
    };

    const getControl = (slot: number, botActive: boolean) => {
      const pad = inputsRef.current[slot];
      let ix = pad ? pad.x : 0;
      let iy = pad ? pad.y : 0;
      let a = Boolean(pad?.a);
      let b = Boolean(pad?.b);

      if (slot === 0) {
        if (keys.has('KeyA')) ix -= 1;
        if (keys.has('KeyD')) ix += 1;
        if (keys.has('KeyW')) iy -= 1;
        if (keys.has('KeyS')) iy += 1;
        if (keys.has('Space')) a = true;
        if (keys.has('ShiftLeft') || keys.has('KeyE')) b = true;
      } else if (slot === 1) {
        if (keys.has('ArrowLeft')) ix -= 1;
        if (keys.has('ArrowRight')) ix += 1;
        if (keys.has('ArrowUp')) iy -= 1;
        if (keys.has('ArrowDown')) iy += 1;
        if (keys.has('Enter')) a = true;
        if (keys.has('ShiftRight') || keys.has('Slash')) b = true;

        if (botActive) {
          // Intelligent co-op partner bot when testing Duo mode solo
          const g1 = state.guardians[0];
          const g2 = state.guardians[1];
          let targetX = -g1.x * 0.85;
          let targetY = -g1.y * 0.85;
          if (g1.downed) {
            targetX = g1.x;
            targetY = g1.y;
          } else if (state.drones.length > 0) {
            // Orbit opposite side of closest drone from P1 to trigger tether naturally
            let nearest = state.drones[0];
            let bestD = Infinity;
            for (const d of state.drones) {
              const dd = Math.hypot(d.x, d.y);
              if (dd < bestD) {
                bestD = dd;
                nearest = d;
              }
            }
            const ang = Math.atan2(nearest.y, nearest.x);
            const orbitDist = Math.max(92, Math.min(arenaR * 0.55, Math.hypot(nearest.x, nearest.y) + 55));
            targetX = Math.cos(ang + 0.55) * orbitDist;
            targetY = Math.sin(ang + 0.55) * orbitDist;
            b = dHasArmoredNearby();
          }
          const dx = targetX - g2.x;
          const dy = targetY - g2.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 14) {
            ix = dx / dist;
            iy = dy / dist;
          }
        }
      }

      const mag = Math.hypot(ix, iy);
      if (mag > 1) {
        ix /= mag;
        iy /= mag;
      }
      return { ix, iy, a, b };
    };

    const dHasArmoredNearby = () => state.drones.some((d) => d.kind === 'armored' || Math.hypot(d.x, d.y) < 165);

    const endGame = () => {
      const finalScore = Math.floor(state.score);
      if (finalScore > state.best) {
        state.best = finalScore;
        try {
          localStorage.setItem(HIGH_SCORE_KEY, String(finalScore));
        } catch {
          // ignore
        }
      }
      sfx.gameOver();
      sendHaptic('all', [80, 40, 100]);
      phaseRef.current = 'gameover';
      setPhase('gameover');
      setHud((prev) => ({ ...prev, score: finalScore, best: state.best, coreHp: 0 }));
    };

    const update = (dt: number) => {
      state.elapsed += dt;
      if (phaseRef.current === 'title') {
        // Gentle live orbital preview around the central core
        state.guardians[0].x = Math.cos(state.elapsed * 0.7) * 145;
        state.guardians[0].y = Math.sin(state.elapsed * 0.7) * 145;
        state.guardians[0].angle = state.elapsed * 0.7 + Math.PI / 2;
        state.guardians[1].x = Math.cos(state.elapsed * 0.7 + Math.PI) * 145;
        state.guardians[1].y = Math.sin(state.elapsed * 0.7 + Math.PI) * 145;
        state.guardians[1].angle = state.elapsed * 0.7 - Math.PI / 2;
        state.tetherActive = true;
        return;
      }

      if (phaseRef.current !== 'playing') return;

      if (state.hitstop > 0) {
        state.hitstop -= dt;
        return;
      }

      state.shake = Math.max(0, state.shake - dt * 36);
      state.coreFlash = Math.max(0, state.coreFlash - dt * 3);
      state.waveBanner = Math.max(0, state.waveBanner - dt);

      const p2Bot = !playersRef.current[1]?.connected && !p2KeyboardUsed;

      // Update guardians
      for (let i = 0; i < 2; i++) {
        const g = state.guardians[i];
        const partner = state.guardians[1 - i];
        const ctrl = getControl(i, i === 1 && p2Bot);
        g.tetherHeld = ctrl.b;
        g.invuln = Math.max(0, g.invuln - dt);
        g.dashCooldown = Math.max(0, g.dashCooldown - dt);
        g.fireTimer = Math.max(0, g.fireTimer - dt);

        if (g.downed) {
          g.prevA = ctrl.a;
          // Partner revives by flying close
          if (!partner.downed && Math.hypot(partner.x - g.x, partner.y - g.y) < 56) {
            g.reviveProgress += dt / 1.45;
            if (g.reviveProgress >= 1) {
              g.downed = false;
              g.hp = 3;
              g.invuln = 2.0;
              g.reviveProgress = 0;
              partner.revives += 1;
              sfx.revive();
              sendHaptic('all', [25, 25, 45]);
              spawnParticles(g.x, g.y, g.color, 20, 210);
            }
          } else {
            g.reviveProgress = Math.max(0, g.reviveProgress - dt * 0.35);
          }
          continue;
        }

        const justA = ctrl.a && !g.prevA;
        g.prevA = ctrl.a;

        if (justA && g.dashCooldown <= 0) {
          g.dashTimer = 0.14;
          g.dashCooldown = 0.7;
          g.invuln = Math.max(g.invuln, 0.22);
          const dirM = Math.hypot(ctrl.ix, ctrl.iy);
          const dx = dirM > 0.1 ? ctrl.ix / dirM : Math.cos(g.angle);
          const dy = dirM > 0.1 ? ctrl.iy / dirM : Math.sin(g.angle);
          g.vx = dx * 700;
          g.vy = dy * 700;
          sfx.dash();
          sendHaptic(i, 18);
          spawnParticles(g.x, g.y, g.color, 8, 120);
        }

        if (g.dashTimer > 0) {
          g.dashTimer -= dt;
        } else {
          g.vx += ctrl.ix * 1650 * dt;
          g.vy += ctrl.iy * 1650 * dt;
          const drag = Math.exp(-5.8 * dt);
          g.vx *= drag;
          g.vy *= drag;
        }

        g.x += g.vx * dt;
        g.y += g.vy * dt;

        // Keep outside central core & inside arena ring
        const dist = Math.hypot(g.x, g.y);
        if (dist < CORE_R + 18) {
          const nx = dist > 0.01 ? g.x / dist : 1;
          const ny = dist > 0.01 ? g.y / dist : 0;
          g.x = nx * (CORE_R + 18);
          g.y = ny * (CORE_R + 18);
        } else if (dist > arenaR - 18) {
          const nx = g.x / dist;
          const ny = g.y / dist;
          g.x = nx * (arenaR - 18);
          g.y = ny * (arenaR - 18);
        }

        // Auto-aim at nearest drone and fire smoothly
        if (state.drones.length > 0) {
          let nearest = state.drones[0];
          let minD = Infinity;
          for (const d of state.drones) {
            const dd = Math.hypot(d.x - g.x, d.y - g.y);
            if (dd < minD) {
              minD = dd;
              nearest = d;
            }
          }
          g.angle = Math.atan2(nearest.y - g.y, nearest.x - g.x);
          if (g.fireTimer <= 0 && minD < arenaR * 1.15) {
            g.fireTimer = 0.24;
            const speed = 640;
            state.bolts.push({
              x: g.x + Math.cos(g.angle) * 18,
              y: g.y + Math.sin(g.angle) * 18,
              vx: Math.cos(g.angle) * speed,
              vy: Math.sin(g.angle) * speed,
              color: g.color,
              slot: i,
              life: 0.9,
            });
            sfx.laser(i);
          }
        } else if (Math.hypot(g.vx, g.vy) > 20) {
          g.angle = Math.atan2(g.vy, g.vx);
        }
      }

      // Signature Shared-Screen Tether Beam (active when either holds B OR partners flank close within 260px!)
      const g0 = state.guardians[0];
      const g1 = state.guardians[1];
      const partnerDist = Math.hypot(g1.x - g0.x, g1.y - g0.y);
      state.tetherActive =
        !g0.downed &&
        !g1.downed &&
        (g0.tetherHeld || g1.tetherHeld || partnerDist < 235) &&
        partnerDist < 420;

      // Spawn waves
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0 && state.drones.length < 18 + state.wave * 2) {
        spawnDrone();
        state.spawnTimer = Math.max(0.45, 1.55 - state.wave * 0.12);
      }

      // Update bolts
      state.bolts = state.bolts.filter((bolt) => {
        bolt.x += bolt.vx * dt;
        bolt.y += bolt.vy * dt;
        bolt.life -= dt;
        for (const d of state.drones) {
          if (Math.hypot(bolt.x - d.x, bolt.y - d.y) < d.r + 6) {
            d.hp -= 1;
            d.flash = 0.12;
            state.guardians[bolt.slot].hits += 1;
            spawnParticles(bolt.x, bolt.y, bolt.color, 5, 120);
            return false;
          }
        }
        return bolt.life > 0 && Math.hypot(bolt.x, bolt.y) < arenaR + 80;
      });

      // Update drones & tether slicing
      const surviving: Drone[] = [];
      for (const d of state.drones) {
        d.flash = Math.max(0, d.flash - dt);
        d.tetherCooldown = Math.max(0, d.tetherCooldown - dt);

        // Steer toward central core
        const distCore = Math.max(1, Math.hypot(d.x, d.y));
        const nx = -d.x / distCore;
        const ny = -d.y / distCore;
        let speed = d.kind === 'armored' ? 54 : d.kind === 'rammer' ? 76 : 82;
        speed += state.wave * 5.5;

        if (d.kind === 'rammer') {
          d.chargeTimer -= dt;
          if (d.chargeTimer < 0.45 && d.chargeTimer > 0) speed *= 0.25;
          else if (d.chargeTimer <= 0) speed *= 2.45;
          if (d.chargeTimer <= -0.65) d.chargeTimer = 1.6;
        }

        d.vx = nx * speed;
        d.vy = ny * speed;
        d.x += d.vx * dt;
        d.y += d.vy * dt;

        // Tether beam slicing!
        if (state.tetherActive && d.tetherCooldown <= 0) {
          const lineDist = pointToSegmentDist(d.x, d.y, g0.x, g0.y, g1.x, g1.y);
          if (lineDist < d.r + 9) {
            d.hp -= d.kind === 'armored' ? 4 : 3;
            d.tetherCooldown = 0.24;
            d.flash = 0.18;
            sfx.tetherSlice();
            spawnParticles(d.x, d.y, '#F5B73B', 10, 180);
            if (d.hp <= 0) {
              state.tetherKills += 1;
              state.score += 180;
              state.hitstop = 0.032;
              state.shake = Math.max(state.shake, 7);
              sendHaptic('all', 22);
            }
          }
        }

        // Check collision with central Reactor Core
        if (distCore < CORE_R + d.r) {
          const dmg = d.kind === 'armored' ? 18 : 10;
          state.coreHp = Math.max(0, state.coreHp - dmg);
          state.coreFlash = 1;
          state.shake = 14;
          state.hitstop = 0.05;
          sfx.hit();
          sendHaptic('all', [45, 30, 55]);
          spawnParticles(d.x, d.y, '#FF5A4E', 16, 200);
          if (state.coreHp <= 0) {
            endGame();
            return;
          }
          continue;
        }

        // Check collision with guardians
        for (const g of state.guardians) {
          if (g.downed || g.invuln > 0) continue;
          if (Math.hypot(d.x - g.x, d.y - g.y) < d.r + 14) {
            g.hp -= 1;
            g.invuln = 1.1;
            state.shake = Math.max(state.shake, 9);
            sfx.hit();
            sendHaptic(g.slot, [40, 25, 40]);
            spawnParticles(g.x, g.y, g.color, 12, 160);
            if (g.hp <= 0) {
              g.downed = true;
              g.reviveProgress = 0;
            }
          }
        }

        if (d.hp <= 0) {
          state.waveKills += 1;
          state.score += d.kind === 'armored' ? 220 : 100;
          sfx.enemyPop();
          spawnParticles(d.x, d.y, d.kind === 'armored' ? '#F5B73B' : '#9AA5B4', 14, 190);
          continue;
        }

        surviving.push(d);
      }
      state.drones = surviving;

      // Both players downed ends the run gracefully
      if (g0.downed && g1.downed) {
        endGame();
        return;
      }

      // Wave progression
      if (state.waveKills >= state.waveTarget) {
        state.wave += 1;
        state.waveKills = 0;
        state.waveTarget = 8 + state.wave * 4;
        state.coreHp = Math.min(100, state.coreHp + 10);
        state.waveBanner = 1.8;
        state.score += 300;
        sfx.waveClear();
        sendHaptic('all', [20, 40, 20]);
      }

      // Particles
      state.particles = state.particles.filter((p) => {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.93;
        p.vy *= 0.93;
        return p.life > 0;
      });

      state.hudTimer += dt;
      if (state.hudTimer > 0.1) {
        state.hudTimer = 0;
        setHud({
          score: Math.floor(state.score),
          best: state.best,
          coreHp: Math.round(state.coreHp),
          wave: state.wave,
          tetherActive: state.tetherActive,
          p2Bot,
          p1Down: g0.downed,
          p2Down: g1.downed,
          tetherKills: state.tetherKills,
        });
      }
    };

    const drawGuardian = (g: Guardian) => {
      ctx.save();
      ctx.translate(cx + g.x, cy + g.y);

      if (g.downed) {
        // Revive ring beacon
        ctx.strokeStyle = g.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 34, 0, Math.PI * 2);
        ctx.stroke();

        if (g.reviveProgress > 0) {
          ctx.strokeStyle = '#F4F1EA';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + g.reviveProgress * Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = g.color;
        ctx.font = 'bold 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('REVIVE', 0, 4);
        ctx.restore();
        return;
      }

      const blink = g.invuln > 0 && Math.floor(g.invuln * 16) % 2 === 0;
      if (blink) ctx.globalAlpha = 0.45;

      // Subtle HP arc around guardian
      for (let h = 0; h < 3; h++) {
        ctx.beginPath();
        ctx.arc(0, 0, 24, -Math.PI / 2 + h * 2.1, -Math.PI / 2 + h * 2.1 + 1.5);
        ctx.strokeStyle = h < g.hp ? g.color : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      ctx.rotate(g.angle);
      ctx.fillStyle = '#131922';
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Forward cannon nose
      ctx.fillStyle = '#F4F1EA';
      ctx.fillRect(10, -4, 9, 8);
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Quiet P1/P2 tag right below ship for instant couch readability
      ctx.fillStyle = g.color;
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`P${g.slot + 1}`, cx + g.x, cy + g.y + 37);
    };

    const render = () => {
      ctx.fillStyle = '#0B0F14';
      ctx.fillRect(0, 0, width, height);

      const bgGrad = ctx.createRadialGradient(cx, cy, 30, cx, cy, arenaR * 1.45);
      bgGrad.addColorStop(0, '#1B222D');
      bgGrad.addColorStop(0.55, '#0F151E');
      bgGrad.addColorStop(1, '#090C10');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      const sx = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
      const sy = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
      ctx.save();
      ctx.translate(sx, sy);

      // Subtle arena grid rings
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.05)';
      ctx.lineWidth = 1;
      for (const f of [0.38, 0.68]) {
        ctx.beginPath();
        ctx.arc(cx, cy, arenaR * f, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(245, 183, 59, 0.34)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, arenaR, 0, Math.PI * 2);
      ctx.stroke();

      // Golden Co-op Tether Beam
      const g0 = state.guardians[0];
      const g1 = state.guardians[1];
      if (state.tetherActive) {
        const pulse = 5 + Math.sin(state.elapsed * 26) * 2;
        ctx.save();
        ctx.strokeStyle = 'rgba(245, 183, 59, 0.32)';
        ctx.lineWidth = pulse * 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + g0.x, cy + g0.y);
        ctx.lineTo(cx + g1.x, cy + g1.y);
        ctx.stroke();

        ctx.strokeStyle = '#FFF0BE';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(cx + g0.x, cy + g0.y);
        ctx.lineTo(cx + g1.x, cy + g1.y);
        ctx.stroke();
        ctx.restore();
      }

      // Central Reactor Core
      const coreGlow = ctx.createRadialGradient(cx, cy, 8, cx, cy, CORE_R * 1.9);
      coreGlow.addColorStop(
        0,
        state.coreFlash > 0.1 ? 'rgba(255, 90, 78, 0.65)' : 'rgba(245, 183, 59, 0.42)'
      );
      coreGlow.addColorStop(1, 'rgba(245, 183, 59, 0)');
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, CORE_R * 1.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = state.coreFlash > 0.1 ? '#FF5A4E' : '#F4F1EA';
      ctx.beginPath();
      ctx.arc(cx, cy, CORE_R - 12, 0, Math.PI * 2);
      ctx.fill();

      // Core integrity ring
      const hpFrac = Math.max(0, state.coreHp / 100);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, cy, CORE_R, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hpFrac > 0.4 ? '#F5B73B' : '#FF5A4E';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(cx, cy, CORE_R, -Math.PI / 2, -Math.PI / 2 + hpFrac * Math.PI * 2);
      ctx.stroke();

      // Bolts
      for (const b of state.bolts) {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(cx + b.x, cy + b.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Drones
      for (const d of state.drones) {
        ctx.save();
        ctx.translate(cx + d.x, cy + d.y);
        const angle = Math.atan2(-d.y, -d.x);
        ctx.rotate(angle);

        if (d.kind === 'armored') {
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ka = (k / 6) * Math.PI * 2;
            const px = Math.cos(ka) * d.r;
            const py = Math.sin(ka) * d.r;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fillStyle = d.flash > 0 ? '#FFE5B4' : '#2A3342';
          ctx.fill();
          ctx.strokeStyle = '#F5B73B';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        } else if (d.kind === 'rammer') {
          ctx.beginPath();
          ctx.moveTo(d.r + 5, 0);
          ctx.lineTo(-d.r, -d.r * 0.78);
          ctx.lineTo(-d.r * 0.5, 0);
          ctx.lineTo(-d.r, d.r * 0.78);
          ctx.closePath();
          ctx.fillStyle = d.flash > 0 ? '#FFF' : d.chargeTimer < 0.45 ? '#FF5A4E' : '#3C4657';
          ctx.fill();
          ctx.strokeStyle = '#FF5A4E';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(d.r, 0);
          ctx.lineTo(-d.r * 0.85, -d.r * 0.72);
          ctx.lineTo(-d.r * 0.85, d.r * 0.72);
          ctx.closePath();
          ctx.fillStyle = d.flash > 0 ? '#FFF' : '#252F3D';
          ctx.fill();
          ctx.strokeStyle = '#8B98AA';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Guardians
      drawGuardian(g0);
      drawGuardian(g1);

      // Particles
      for (const p of state.particles) {
        const a = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(cx + p.x, cy + p.y, p.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Quiet brief Wave banner inside arena
      if (phaseRef.current === 'playing' && state.waveBanner > 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, state.waveBanner);
        ctx.font = 'bold 28px "Bricolage Grotesque", sans-serif';
        ctx.fillStyle = '#F4F1EA';
        ctx.textAlign = 'center';
        ctx.fillText(`Wave ${state.wave}`, cx, cy - CORE_R - 46);
        ctx.restore();
      }

      ctx.restore();
    };

    const loop = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(rawDt, 0.05);
      update(dt);
      render();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [inputsRef, sendHaptic]);

  return (
    <div className="fixed inset-0 bg-[#0B0F14] overflow-hidden select-none">
      <canvas ref={canvasRef} className="block w-full h-full" />

      {/* Low-Occlusion Perimeter HUD */}
      <div className="pointer-events-none fixed inset-x-0 top-0 flex items-start justify-between px-6 pt-5 z-10">
        <div className="flex items-center gap-4 pointer-events-auto">
          <button
            type="button"
            onClick={onExit}
            className="h-10 px-3.5 rounded-lg bg-[#131922]/85 border border-white/10 text-sm text-[#F4F1EA] flex items-center gap-2 hover:bg-[#1E2735] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Hub
          </button>
          <div className="hidden sm:flex items-center gap-2 text-xs text-[#9AA5B4]">
            <span className="font-semibold text-[#F4F1EA]">Core Guardians</span>
            <span>·</span>
            <span className="text-[#FF5A4E]">P1</span>
            <span>+</span>
            <span className="text-[#1ED2C4]">
              {players[1]?.connected ? 'P2 Phone' : hud.p2Bot ? 'P2 Bot Assist' : 'P2 Keys'}
            </span>
          </div>
        </div>

        {phase !== 'title' && (
          <div className="flex items-center gap-6 text-right">
            <div>
              <div className="text-[11px] text-[#9AA5B4]">Wave</div>
              <div className="font-mono-tabular text-2xl font-bold leading-tight">
                {hud.wave}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#9AA5B4]">Score</div>
              <div className="font-mono-tabular text-2xl font-bold leading-tight text-[#F5B73B]">
                {hud.score.toLocaleString()}
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onToggleMute}
            className="h-10 w-10 rounded-lg bg-[#131922]/85 border border-white/10 flex items-center justify-center text-[#9AA5B4] hover:text-[#F4F1EA] transition-colors"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          {(phase === 'playing' || phase === 'paused') && (
            <button
              type="button"
              onClick={() => togglePauseRef.current()}
              className="h-10 px-3.5 rounded-lg bg-[#131922]/85 border border-white/10 text-sm text-[#F4F1EA] flex items-center gap-1.5 hover:bg-[#1E2735] transition-colors"
            >
              {phase === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              {phase === 'paused' ? 'Resume' : 'Pause'}
            </button>
          )}
        </div>
      </div>

      {/* Bottom Perimeter Status Strip */}
      {phase === 'playing' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 px-6 flex items-end justify-between z-10">
          <div className="flex items-center gap-2 text-sm">
            <Shield className={`w-4 h-4 ${hud.coreHp > 40 ? 'text-[#F5B73B]' : 'text-[#FF5A4E]'}`} />
            <span className="font-mono-tabular font-semibold">{hud.coreHp}%</span>
            <span className="text-[#9AA5B4] text-xs">Core Integrity</span>
          </div>

          <div className="flex items-center gap-2 text-sm">
            <HeartHandshake
              className={`w-4 h-4 ${hud.tetherActive ? 'text-[#F5B73B]' : 'text-[#9AA5B4]'}`}
            />
            <span className={hud.tetherActive ? 'text-[#F5B73B] font-semibold' : 'text-[#9AA5B4]'}>
              {hud.tetherActive ? 'Tether Linked' : 'Close In or Hold B to Tether'}
            </span>
          </div>
        </div>
      )}

      {/* Title Overlay */}
      {phase === 'title' && (
        <div className="fixed inset-0 flex flex-col items-center justify-center px-6 z-20 pointer-events-none">
          <div className="max-w-lg text-center pointer-events-auto animate-fade-up">
            <p className="text-xs font-medium tracking-wide text-[#1ED2C4] mb-2">
              Duo · 2 players · Shared screen
            </p>
            <h1 className="font-display text-6xl sm:text-7xl font-extrabold tracking-tight leading-none text-[#F4F1EA]">
              Core Guardians
            </h1>
            <p className="text-base text-[#9AA5B4] mt-4 max-w-md mx-auto leading-relaxed">
              Protect the reactor together on one screen. Stay close or hold B to stretch your
              golden tether beam through incoming armored drones.
            </p>

            <div className="mt-8 flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => startGameRef.current()}
                className="px-8 py-4 rounded-xl bg-[#1ED2C4] text-[#0B0F14] font-display font-bold text-lg hover:bg-[#36e0d2] transition-colors cursor-pointer"
              >
                Start Co-op
              </button>
            </div>

            <p className="text-xs text-[#9AA5B4] mt-6">
              P1 Phone / WASD + Space · P2 Phone / Arrows + Enter (Bot assists solo)
            </p>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {phase === 'paused' && (
        <div className="fixed inset-0 bg-[#0B0F14]/70 flex items-center justify-center px-6 z-30">
          <div className="bg-[#131922] border border-white/10 rounded-2xl p-8 max-w-sm w-full text-center animate-fade-up">
            <h2 className="font-display text-3xl font-bold">Paused</h2>
            <p className="text-sm text-[#9AA5B4] mt-2">
              Ready to defend the core again?
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => togglePauseRef.current()}
                className="w-full py-3.5 rounded-xl bg-[#1ED2C4] text-[#0B0F14] font-display font-bold text-base hover:bg-[#36e0d2] transition-colors"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => startGameRef.current()}
                className="w-full py-3 rounded-xl bg-[#1A222D] text-[#F4F1EA] text-sm font-semibold hover:bg-[#232D3B] transition-colors"
              >
                Restart wave 1
              </button>
              <button
                type="button"
                onClick={onExit}
                className="w-full py-2.5 text-sm text-[#9AA5B4] hover:text-[#F4F1EA] transition-colors"
              >
                Return to Hub
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over Modal */}
      {phase === 'gameover' && (
        <div className="fixed inset-0 bg-[#0B0F14]/78 flex items-center justify-center px-6 z-30">
          <div className="bg-[#131922] border border-white/10 rounded-2xl p-8 max-w-sm w-full text-center animate-fade-up">
            <p className="text-xs text-[#FF5A4E] font-medium">Core breached</p>
            <h2 className="font-display text-4xl font-bold mt-1">
              {hud.score.toLocaleString()}
            </h2>
            <div className="grid grid-cols-3 gap-3 mt-6 py-4 border-y border-white/[0.07] text-center">
              <div>
                <div className="text-[11px] text-[#9AA5B4]">Wave</div>
                <div className="font-mono-tabular font-bold text-base mt-0.5">{hud.wave}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#9AA5B4]">Tether KOs</div>
                <div className="font-mono-tabular font-bold text-base mt-0.5 text-[#F5B73B]">
                  {hud.tetherKills}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#9AA5B4]">Best</div>
                <div className="font-mono-tabular font-bold text-base mt-0.5">
                  {hud.best.toLocaleString()}
                </div>
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => startGameRef.current()}
                className="w-full py-3.5 rounded-xl bg-[#1ED2C4] text-[#0B0F14] font-display font-bold text-base flex items-center justify-center gap-2 hover:bg-[#36e0d2] transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Play Again
              </button>
              <button
                type="button"
                onClick={onExit}
                className="w-full py-2.5 text-sm text-[#9AA5B4] hover:text-[#F4F1EA] transition-colors"
              >
                Return to Hub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
