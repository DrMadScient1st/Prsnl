import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Pause, Play, RotateCcw, Volume2, VolumeX, Shield, Zap } from 'lucide-react';
import type { ControllerContext, ControllerInput, GamePhase, PlayerSlot } from '../types';
import { sfx } from '../lib/audio';

interface SolarDriftGameProps {
  inputsRef: React.MutableRefObject<ControllerInput[]>;
  players: (PlayerSlot | null)[];
  sendContext: (ctx: ControllerContext) => void;
  sendHaptic: (slot: number | 'all', pattern: number | number[]) => void;
  onExit: () => void;
  muted: boolean;
  onToggleMute: () => void;
  externalCommandRef: React.MutableRefObject<((cmd: 'start' | 'pause' | 'back' | 'restart') => void) | null>;
}

const HIGH_SCORE_KEY = 'couchbox_solar_drift_best';

interface Asteroid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  angle: number;
  vAngle: number;
  verts: { a: number; m: number }[];
  flash: number;
}

interface Comet {
  phase: 'telegraph' | 'fly';
  timer: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  r: number;
  warnX: number;
  warnY: number;
}

interface CoreOrb {
  x: number;
  y: number;
  r: number;
  pulse: number;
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

interface AfterImage {
  x: number;
  y: number;
  angle: number;
  life: number;
}

function makeAsteroidVerts(count = 7) {
  const verts = [];
  for (let i = 0; i < count; i++) {
    verts.push({
      a: (i / count) * Math.PI * 2,
      m: 0.78 + Math.random() * 0.36,
    });
  }
  return verts;
}

export function SolarDriftGame({
  inputsRef,
  players,
  sendContext,
  sendHaptic,
  onExit,
  muted,
  onToggleMute,
  externalCommandRef,
}: SolarDriftGameProps) {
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
    shields: 3,
    combo: 1,
    emp: 35,
    cores: 0,
    elapsed: 0,
  });

  const phaseRef = useRef<GamePhase>('title');
  const startGameRef = useRef<() => void>(() => {});
  const togglePauseRef = useRef<() => void>(() => {});

  useEffect(() => {
    phaseRef.current = phase;
    sendContext({
      mode: 'solar-drift',
      labelA: 'DASH',
      labelB: 'EMP',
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
      arenaR = Math.max(180, Math.min(width * 0.46, height * 0.43));
    };
    resize();
    window.addEventListener('resize', resize);

    // Stars background
    const stars = Array.from({ length: 75 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.7 + Math.random() * 1.4,
      a: 0.16 + Math.random() * 0.45,
    }));

    // Keyboard state
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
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

    // Simulation state (isolated from React renders)
    const state = {
      px: 0,
      py: 0,
      pvx: 0,
      pvy: 0,
      angle: -Math.PI / 2,
      shields: 3,
      invuln: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirY: -1,
      emp: 35,
      empWaveR: 0,
      empWaveAlpha: 0,
      score: 0,
      best: (() => {
        try {
          return Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
        } catch {
          return 0;
        }
      })(),
      combo: 1,
      comboTimer: 0,
      cores: 0,
      elapsed: 0,
      hitstop: 0,
      shake: 0,
      spawnAstTimer: 0.7,
      spawnCometTimer: 4.5,
      spawnCoreTimer: 0.2,
      prevA: false,
      prevB: false,
      hudTimer: 0,
      asteroids: [] as Asteroid[],
      comets: [] as Comet[],
      orbs: [] as CoreOrb[],
      particles: [] as Particle[],
      afterImages: [] as AfterImage[],
    };

    const spawnParticles = (x: number, y: number, color: string, count: number, speed = 170) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = speed * (0.28 + Math.random() * 0.82);
        const maxLife = 0.28 + Math.random() * 0.36;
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
      if (state.particles.length > 260) {
        state.particles.splice(0, state.particles.length - 260);
      }
    };

    const spawnAsteroid = () => {
      const a = Math.random() * Math.PI * 2;
      const dist = arenaR + 48;
      const x = Math.cos(a) * dist;
      const y = Math.sin(a) * dist;
      const targetAngle = a + Math.PI + (Math.random() - 0.5) * 0.9;
      const speed = 95 + Math.min(185, state.elapsed * 3.2) + Math.random() * 65;
      const r = 17 + Math.random() * 19;
      state.asteroids.push({
        x,
        y,
        vx: Math.cos(targetAngle) * speed,
        vy: Math.sin(targetAngle) * speed,
        r,
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 2.2,
        verts: makeAsteroidVerts(7 + Math.floor(Math.random() * 3)),
        flash: 0,
      });
    };

    const spawnComet = () => {
      const a = Math.random() * Math.PI * 2;
      const dist = arenaR + 60;
      const x = Math.cos(a) * dist;
      const y = Math.sin(a) * dist;
      // Aim toward player with small offset
      const aimAngle = Math.atan2(state.py - y, state.px - x);
      const speed = 520 + Math.min(240, state.elapsed * 3.5);
      state.comets.push({
        phase: 'telegraph',
        timer: 0.92,
        x,
        y,
        vx: Math.cos(aimAngle) * speed,
        vy: Math.sin(aimAngle) * speed,
        angle: aimAngle,
        r: 12,
        warnX: x + Math.cos(aimAngle) * arenaR * 2.4,
        warnY: y + Math.sin(aimAngle) * arenaR * 2.4,
      });
    };

    const spawnCore = () => {
      const a = Math.random() * Math.PI * 2;
      const d = arenaR * (0.18 + Math.random() * 0.62);
      state.orbs.push({
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        r: 11,
        pulse: Math.random() * Math.PI * 2,
        life: 11,
      });
    };

    const resetWorld = () => {
      state.px = 0;
      state.py = 0;
      state.pvx = 0;
      state.pvy = 0;
      state.angle = -Math.PI / 2;
      state.shields = 3;
      state.invuln = 1.1;
      state.dashTimer = 0;
      state.dashCooldown = 0;
      state.emp = 40;
      state.empWaveR = 0;
      state.empWaveAlpha = 0;
      state.score = 0;
      state.combo = 1;
      state.comboTimer = 0;
      state.cores = 0;
      state.elapsed = 0;
      state.hitstop = 0;
      state.shake = 0;
      state.spawnAstTimer = 0.5;
      state.spawnCometTimer = 4.2;
      state.spawnCoreTimer = 0.1;
      state.asteroids = [];
      state.comets = [];
      state.orbs = [];
      state.particles = [];
      state.afterImages = [];
      spawnCore();
      spawnCore();
      setHud({
        score: 0,
        best: state.best,
        shields: 3,
        combo: 1,
        emp: 40,
        cores: 0,
        elapsed: 0,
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

    const readP1Input = () => {
      const pad = inputsRef.current[0];
      let ix = pad ? pad.x : 0;
      let iy = pad ? pad.y : 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
      const mag = Math.hypot(ix, iy);
      if (mag > 1) {
        ix /= mag;
        iy /= mag;
      }
      const a = Boolean(pad?.a || keys.has('Space'));
      const b = Boolean(pad?.b || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyE'));
      const justA = a && !state.prevA;
      const justB = b && !state.prevB;
      state.prevA = a;
      state.prevB = b;
      return { ix, iy, justA, justB };
    };

    const triggerEmp = () => {
      state.emp = 0;
      state.empWaveR = 16;
      state.empWaveAlpha = 1;
      state.hitstop = 0.055;
      state.shake = 14;
      sfx.emp();
      sendHaptic(0, [35, 30, 50]);

      // Clear asteroids and comets inside blast radius
      const clearR = arenaR * 0.92;
      let cleared = 0;
      state.asteroids = state.asteroids.filter((ast) => {
        if (Math.hypot(ast.x - state.px, ast.y - state.py) < clearR) {
          spawnParticles(ast.x, ast.y, '#F5B73B', 10, 210);
          cleared++;
          return false;
        }
        return true;
      });
      state.comets = state.comets.filter((c) => {
        if (c.phase === 'telegraph' || Math.hypot(c.x - state.px, c.y - state.py) < clearR) {
          spawnParticles(c.x, c.y, '#FF5A4E', 10, 220);
          cleared++;
          return false;
        }
        return true;
      });
      if (cleared > 0) {
        state.score += cleared * 35 * state.combo;
      }
    };

    const update = (dt: number) => {
      const mode = phaseRef.current;

      // Ambient drifting visuals on title screen
      if (mode === 'title') {
        state.elapsed += dt;
        state.angle = state.elapsed * 0.55;
        state.px = Math.cos(state.elapsed * 0.55) * (arenaR * 0.38);
        state.py = Math.sin(state.elapsed * 0.55) * (arenaR * 0.38);
        if (Math.random() < 0.35) {
          state.particles.push({
            x: state.px - Math.cos(state.angle + Math.PI / 2) * 14,
            y: state.py - Math.sin(state.angle + Math.PI / 2) * 14,
            vx: (Math.random() - 0.5) * 35,
            vy: (Math.random() - 0.5) * 35,
            life: 0.45,
            maxLife: 0.45,
            size: 2.5,
            color: '#F5B73B',
          });
        }
        state.particles = state.particles.filter((p) => {
          p.life -= dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          return p.life > 0;
        });
        return;
      }

      if (mode !== 'playing') return;

      if (state.hitstop > 0) {
        state.hitstop -= dt;
        return;
      }

      state.elapsed += dt;
      state.shake = Math.max(0, state.shake - dt * 36);
      state.invuln = Math.max(0, state.invuln - dt);
      state.dashCooldown = Math.max(0, state.dashCooldown - dt);
      if (state.empWaveAlpha > 0) {
        state.empWaveR += dt * arenaR * 2.5;
        state.empWaveAlpha = Math.max(0, state.empWaveAlpha - dt * 1.9);
      }

      if (state.comboTimer > 0) {
        state.comboTimer -= dt;
        if (state.comboTimer <= 0) state.combo = 1;
      }

      const { ix, iy, justA, justB } = readP1Input();

      // Dash edge trigger
      if (justA && state.dashCooldown <= 0) {
        state.dashTimer = 0.16;
        state.dashCooldown = 0.65;
        state.invuln = Math.max(state.invuln, 0.24);
        const dirMag = Math.hypot(ix, iy);
        if (dirMag > 0.15) {
          state.dashDirX = ix / dirMag;
          state.dashDirY = iy / dirMag;
        } else {
          state.dashDirX = Math.cos(state.angle);
          state.dashDirY = Math.sin(state.angle);
        }
        state.shake = Math.max(state.shake, 4);
        sfx.dash();
        sendHaptic(0, 22);
        spawnParticles(state.px, state.py, '#FF5A4E', 10, 140);
      }

      // EMP edge trigger
      if (justB && state.emp >= 100) {
        triggerEmp();
      }

      // Movement physics
      if (state.dashTimer > 0) {
        state.dashTimer -= dt;
        const dashSpeed = 760;
        state.pvx = state.dashDirX * dashSpeed;
        state.pvy = state.dashDirY * dashSpeed;
        state.angle = Math.atan2(state.dashDirY, state.dashDirX);
        state.afterImages.push({ x: state.px, y: state.py, angle: state.angle, life: 0.22 });
      } else {
        const accel = 1850;
        state.pvx += ix * accel * dt;
        state.pvy += iy * accel * dt;
        const drag = Math.exp(-5.4 * dt);
        state.pvx *= drag;
        state.pvy *= drag;
        if (Math.hypot(ix, iy) > 0.12) {
          const targetA = Math.atan2(iy, ix);
          let diff = targetA - state.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          state.angle += diff * Math.min(1, dt * 18);
        }
      }

      state.px += state.pvx * dt;
      state.py += state.pvy * dt;

      // Soft circular arena containment
      const pDist = Math.hypot(state.px, state.py);
      const maxR = arenaR - 18;
      if (pDist > maxR) {
        const nx = state.px / pDist;
        const ny = state.py / pDist;
        state.px = nx * maxR;
        state.py = ny * maxR;
        const dot = state.pvx * nx + state.pvy * ny;
        if (dot > 0) {
          state.pvx -= nx * dot * 1.45;
          state.pvy -= ny * dot * 1.45;
        }
      }

      // Thruster trail
      if (Math.hypot(state.pvx, state.pvy) > 90 && Math.random() < 0.7) {
        state.particles.push({
          x: state.px - Math.cos(state.angle) * 15,
          y: state.py - Math.sin(state.angle) * 15,
          vx: -state.pvx * 0.25 + (Math.random() - 0.5) * 40,
          vy: -state.pvy * 0.25 + (Math.random() - 0.5) * 40,
          life: 0.24,
          maxLife: 0.24,
          size: 2.2 + Math.random() * 2,
          color: state.dashTimer > 0 ? '#FF8B7D' : '#F5B73B',
        });
      }

      // Spawners with smooth difficulty ramp
      const astRate = Math.max(0.42, 1.35 - state.elapsed * 0.015);
      state.spawnAstTimer -= dt;
      if (state.spawnAstTimer <= 0) {
        spawnAsteroid();
        state.spawnAstTimer = astRate;
      }

      state.spawnCometTimer -= dt;
      if (state.spawnCometTimer <= 0 && state.elapsed > 3.5) {
        spawnComet();
        state.spawnCometTimer = Math.max(2.1, 5.2 - state.elapsed * 0.045);
      }

      state.spawnCoreTimer -= dt;
      if (state.spawnCoreTimer <= 0 && state.orbs.length < 3) {
        spawnCore();
        state.spawnCoreTimer = 1.9;
      }

      // Passive score & EMP trickle
      state.score += dt * 10;
      state.emp = Math.min(100, state.emp + dt * 2.4);

      const damagePlayer = () => {
        if (state.invuln > 0) return;
        state.shields -= 1;
        state.invuln = 1.4;
        state.combo = 1;
        state.comboTimer = 0;
        state.hitstop = 0.075;
        state.shake = 16;
        sfx.hit();
        sendHaptic(0, [65, 35, 85]);
        spawnParticles(state.px, state.py, '#FF5A4E', 22, 240);

        if (state.shields <= 0) {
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
          phaseRef.current = 'gameover';
          setPhase('gameover');
          setHud({
            score: finalScore,
            best: state.best,
            shields: 0,
            combo: 1,
            emp: Math.floor(state.emp),
            cores: state.cores,
            elapsed: Math.floor(state.elapsed),
          });
        }
      };

      // Update orbs
      state.orbs = state.orbs.filter((orb) => {
        orb.pulse += dt * 4.5;
        orb.life -= dt;
        const d = Math.hypot(orb.x - state.px, orb.y - state.py);
        if (d < orb.r + 22) {
          state.cores += 1;
          state.combo = Math.min(8, state.combo + 1);
          state.comboTimer = 4.2;
          state.score += 100 * state.combo;
          state.emp = Math.min(100, state.emp + 18);
          sfx.collect(state.combo);
          sendHaptic(0, 16);
          spawnParticles(orb.x, orb.y, '#F5B73B', 14, 160);
          return false;
        }
        return orb.life > 0;
      });

      // Update asteroids
      state.asteroids = state.asteroids.filter((ast) => {
        ast.x += ast.vx * dt;
        ast.y += ast.vy * dt;
        ast.angle += ast.vAngle * dt;
        const d = Math.hypot(ast.x - state.px, ast.y - state.py);
        if (d < ast.r + 12) {
          damagePlayer();
          // Bounce asteroid away on impact
          const nx = (ast.x - state.px) / Math.max(1, d);
          const ny = (ast.y - state.py) / Math.max(1, d);
          ast.vx = nx * 240;
          ast.vy = ny * 240;
          ast.flash = 0.2;
        }
        ast.flash = Math.max(0, ast.flash - dt);
        return Math.hypot(ast.x, ast.y) < arenaR + 120;
      });

      // Update comets
      state.comets = state.comets.filter((c) => {
        if (c.phase === 'telegraph') {
          c.timer -= dt;
          if (c.timer <= 0) {
            c.phase = 'fly';
            sfx.dash();
          }
          return true;
        }
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        if (Math.hypot(c.x - state.px, c.y - state.py) < c.r + 13) {
          damagePlayer();
        }
        return Math.hypot(c.x, c.y) < arenaR + 150;
      });

      // Particles & afterimages
      state.particles = state.particles.filter((p) => {
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        return p.life > 0;
      });

      state.afterImages = state.afterImages.filter((a) => {
        a.life -= dt;
        return a.life > 0;
      });

      // Throttled HUD sync (~10Hz — never slows 60fps canvas!)
      state.hudTimer += dt;
      if (state.hudTimer > 0.1) {
        state.hudTimer = 0;
        setHud({
          score: Math.floor(state.score),
          best: state.best,
          shields: state.shields,
          combo: state.combo,
          emp: Math.floor(state.emp),
          cores: state.cores,
          elapsed: Math.floor(state.elapsed),
        });
      }
    };

    const drawShip = (x: number, y: number, angle: number, alpha = 1, tint?: string) => {
      ctx.save();
      ctx.translate(cx + x, cy + y);
      ctx.rotate(angle);
      ctx.globalAlpha = alpha;

      // Subtle squash/stretch during dash
      if (!tint && state.dashTimer > 0) {
        ctx.scale(1.22, 0.84);
      }

      // Main dart chassis
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(-14, -12);
      ctx.lineTo(-8, 0);
      ctx.lineTo(-14, 12);
      ctx.closePath();
      ctx.fillStyle = tint || '#FF5A4E';
      ctx.fill();
      ctx.strokeStyle = tint ? tint : '#F4F1EA';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (!tint) {
        // Brushed gold cockpit ridge
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-5, -4.5);
        ctx.lineTo(-5, 4.5);
        ctx.closePath();
        ctx.fillStyle = '#F5B73B';
        ctx.fill();
      }
      ctx.restore();
    };

    const render = () => {
      ctx.fillStyle = '#0B0F14';
      ctx.fillRect(0, 0, width, height);

      // Subtle radial backdrop glow
      const bgGrad = ctx.createRadialGradient(cx, cy, arenaR * 0.1, cx, cy, arenaR * 1.45);
      bgGrad.addColorStop(0, '#16202C');
      bgGrad.addColorStop(0.55, '#0F151E');
      bgGrad.addColorStop(1, '#090C10');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Distant stars
      for (const s of stars) {
        ctx.fillStyle = `rgba(244, 241, 234, ${s.a})`;
        ctx.beginPath();
        ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Camera shake offset
      const sx = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
      const sy = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;

      ctx.save();
      ctx.translate(sx, sy);

      // Arena orbital rings
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.06)';
      ctx.lineWidth = 1;
      for (const f of [0.35, 0.65, 0.85]) {
        ctx.beginPath();
        ctx.arc(cx, cy, arenaR * f, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Outer brushed-brass boundary ring
      ctx.strokeStyle = 'rgba(245, 183, 59, 0.36)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, arenaR, 0, Math.PI * 2);
      ctx.stroke();

      // EMP shockwave
      if (state.empWaveAlpha > 0) {
        ctx.strokeStyle = `rgba(245, 183, 59, ${state.empWaveAlpha})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(cx + state.px, cy + state.py, state.empWaveR, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Comet telegraph lines
      for (const c of state.comets) {
        if (c.phase === 'telegraph') {
          const blink = 0.35 + Math.abs(Math.sin(c.timer * 18)) * 0.45;
          ctx.save();
          ctx.strokeStyle = `rgba(255, 90, 78, ${blink})`;
          ctx.lineWidth = 2;
          ctx.setLineDash([10, 8]);
          ctx.beginPath();
          ctx.moveTo(cx + c.x, cy + c.y);
          ctx.lineTo(cx + c.warnX, cy + c.warnY);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Clip arena interior visuals subtly? No, let hazards enter from outside cleanly.
      // Energy Cores
      for (const orb of state.orbs) {
        const s = 1 + Math.sin(orb.pulse) * 0.14;
        ctx.save();
        ctx.translate(cx + orb.x, cy + orb.y);
        ctx.scale(s, s);
        const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
        glow.addColorStop(0, 'rgba(245, 183, 59, 0.65)');
        glow.addColorStop(1, 'rgba(245, 183, 59, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 24, 0, Math.PI * 2);
        ctx.fill();

        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#F5B73B';
        ctx.strokeStyle = '#FFF4D6';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-8, -8, 16, 16);
        ctx.strokeRect(-8, -8, 16, 16);
        ctx.restore();
      }

      // Asteroids
      for (const ast of state.asteroids) {
        ctx.save();
        ctx.translate(cx + ast.x, cy + ast.y);
        ctx.rotate(ast.angle);
        ctx.beginPath();
        ast.verts.forEach((v, idx) => {
          const vx = Math.cos(v.a) * ast.r * v.m;
          const vy = Math.sin(v.a) * ast.r * v.m;
          if (idx === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        });
        ctx.closePath();
        ctx.fillStyle = ast.flash > 0 ? '#FF5A4E' : '#1E2530';
        ctx.fill();
        ctx.strokeStyle = ast.flash > 0 ? '#FFE5E0' : '#4E5B6E';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Flying comets
      for (const c of state.comets) {
        if (c.phase !== 'fly') continue;
        ctx.save();
        ctx.translate(cx + c.x, cy + c.y);
        ctx.rotate(c.angle);
        const grad = ctx.createLinearGradient(-44, 0, 14, 0);
        grad.addColorStop(0, 'rgba(255, 90, 78, 0)');
        grad.addColorStop(1, 'rgba(255, 90, 78, 0.85)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(-48, -9);
        ctx.lineTo(-48, 9);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFE8E4';
        ctx.beginPath();
        ctx.arc(4, 0, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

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

      // Dash afterimages
      for (const img of state.afterImages) {
        drawShip(img.x, img.y, img.angle, (img.life / 0.22) * 0.4, '#FF5A4E');
      }

      // EMP charge ring subtly drawn around ship
      if (phaseRef.current === 'playing') {
        const frac = state.emp / 100;
        ctx.beginPath();
        ctx.arc(cx + state.px, cy + state.py, 26, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
        ctx.strokeStyle = frac >= 1 ? '#F5B73B' : 'rgba(245, 183, 59, 0.35)';
        ctx.lineWidth = frac >= 1 ? 3 : 2;
        ctx.stroke();
      }

      // Ship (blink when invulnerable after hit)
      const blinkSkip = state.invuln > 0 && state.dashTimer <= 0 && Math.floor(state.invuln * 16) % 2 === 0;
      if (!blinkSkip) {
        drawShip(state.px, state.py, state.angle);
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

  const p1Connected = Boolean(players[0]?.connected);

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
            <span className="font-semibold text-[#F4F1EA]">Solar Drift</span>
            <span>·</span>
            <span>{p1Connected ? `P1 Phone (${players[0]?.name})` : 'Keyboard Ready'}</span>
          </div>
        </div>

        {/* Center-top compact numeric score readout */}
        {phase !== 'title' && (
          <div className="flex items-center gap-6 text-right">
            <div>
              <div className="text-[11px] text-[#9AA5B4]">Score</div>
              <div className="font-mono-tabular text-2xl font-bold leading-tight">
                {hud.score.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#9AA5B4]">Multiplier</div>
              <div className="font-mono-tabular text-2xl font-bold leading-tight text-[#F5B73B]">
                {hud.combo}×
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

      {/* Bottom Perimeter Status Strip (during play) */}
      {phase === 'playing' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 px-6 flex items-end justify-between z-10">
          <div className="flex items-center gap-2.5 text-sm">
            <Shield className="w-4 h-4 text-[#FF5A4E]" />
            <span className="font-mono-tabular font-semibold">
              {hud.shields} / 3
            </span>
            <span className="text-[#9AA5B4] text-xs ml-1">Shields</span>
          </div>

          <div className="flex items-center gap-2.5 text-sm">
            <Zap className={`w-4 h-4 ${hud.emp >= 100 ? 'text-[#F5B73B]' : 'text-[#9AA5B4]'}`} />
            <span className={`font-mono-tabular font-semibold ${hud.emp >= 100 ? 'text-[#F5B73B]' : ''}`}>
              {hud.emp >= 100 ? 'EMP Ready (B)' : `${hud.emp}%`}
            </span>
          </div>
        </div>
      )}

      {/* Title Overlay */}
      {phase === 'title' && (
        <div className="fixed inset-0 flex flex-col items-center justify-center px-6 z-20 pointer-events-none">
          <div className="max-w-lg text-center pointer-events-auto animate-fade-up">
            <p className="text-xs font-medium tracking-wide text-[#F5B73B] mb-2">
              Solo · 1 player
            </p>
            <h1 className="font-display text-6xl sm:text-7xl font-extrabold tracking-tight leading-none text-[#F4F1EA]">
              Solar Drift
            </h1>
            <p className="text-base text-[#9AA5B4] mt-4 max-w-md mx-auto leading-relaxed">
              Collect golden cores, dodge asteroid bursts and comet lances, and fire your EMP pulse
              at full charge.
            </p>

            <div className="mt-8 flex items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => startGameRef.current()}
                className="px-8 py-4 rounded-xl bg-[#FF5A4E] text-[#0B0F14] font-display font-bold text-lg hover:bg-[#ff6d62] transition-colors cursor-pointer"
              >
                Start Game
              </button>
            </div>

            <p className="text-xs text-[#9AA5B4] mt-6">
              Phone stick or WASD Move · A / Space Dash · B / Shift EMP · Esc Pause
            </p>
            {hud.best > 0 && (
              <p className="font-mono-tabular text-xs text-[#9AA5B4] mt-2">
                Best score {hud.best.toLocaleString()}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {phase === 'paused' && (
        <div className="fixed inset-0 bg-[#0B0F14]/70 flex items-center justify-center px-6 z-30">
          <div className="bg-[#131922] border border-white/10 rounded-2xl p-8 max-w-sm w-full text-center animate-fade-up">
            <h2 className="font-display text-3xl font-bold">Paused</h2>
            <p className="text-sm text-[#9AA5B4] mt-2">
              Press Esc or Resume to jump back in.
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => togglePauseRef.current()}
                className="w-full py-3.5 rounded-xl bg-[#FF5A4E] text-[#0B0F14] font-display font-bold text-base hover:bg-[#ff6d62] transition-colors"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => startGameRef.current()}
                className="w-full py-3 rounded-xl bg-[#1A222D] text-[#F4F1EA] text-sm font-semibold hover:bg-[#232D3B] transition-colors"
              >
                Restart run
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
            <p className="text-xs text-[#FF5A4E] font-medium">Run complete</p>
            <h2 className="font-display text-4xl font-bold mt-1">
              {hud.score.toLocaleString()}
            </h2>
            <div className="grid grid-cols-3 gap-3 mt-6 py-4 border-y border-white/[0.07] text-center">
              <div>
                <div className="text-[11px] text-[#9AA5B4]">Best</div>
                <div className="font-mono-tabular font-bold text-base mt-0.5">
                  {hud.best.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#9AA5B4]">Cores</div>
                <div className="font-mono-tabular font-bold text-base mt-0.5 text-[#F5B73B]">
                  {hud.cores}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#9AA5B4]">Time</div>
                <div className="font-mono-tabular font-bold text-base mt-0.5">
                  {hud.elapsed}s
                </div>
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => startGameRef.current()}
                className="w-full py-3.5 rounded-xl bg-[#FF5A4E] text-[#0B0F14] font-display font-bold text-base flex items-center justify-center gap-2 hover:bg-[#ff6d62] transition-colors"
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
