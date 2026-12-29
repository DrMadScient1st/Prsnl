// Procedural Web Audio synth sound effects (zero external audio files needed)
class ArcadeAudio {
  private ctx: AudioContext | null = null;
  public muted = false;

  public unlock() {
    if (this.muted) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(val: boolean) {
    this.muted = val;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ) {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public uiClick() {
    this.playTone(520, 680, 0.055, 'triangle', 0.06);
  }

  public playerJoin(slot: number) {
    const base = [440, 523.25, 587.33, 659.25][slot % 4];
    this.playTone(base, base, 0.09, 'triangle', 0.09);
    this.playTone(base * 1.25, base * 1.5, 0.14, 'sine', 0.08, 0.06);
  }

  public collect(combo = 1) {
    const pitch = Math.min(1180, 540 + combo * 42);
    this.playTone(pitch, pitch * 1.35, 0.11, 'sine', 0.1);
  }

  public dash() {
    this.playTone(260, 620, 0.1, 'triangle', 0.09);
    this.playTone(180, 90, 0.12, 'sawtooth', 0.035);
  }

  public emp() {
    this.playTone(190, 48, 0.35, 'sawtooth', 0.11);
    this.playTone(880, 220, 0.28, 'sine', 0.09);
  }

  public laser(slot = 0) {
    const f = slot === 0 ? 780 : 660;
    this.playTone(f, f * 0.42, 0.065, 'square', 0.028);
  }

  public enemyPop() {
    this.playTone(240, 72, 0.12, 'sawtooth', 0.075);
  }

  public tetherSlice() {
    this.playTone(620, 1240, 0.1, 'sine', 0.075);
  }

  public hit() {
    this.playTone(165, 52, 0.22, 'sawtooth', 0.13);
  }

  public revive() {
    this.playTone(392, 523.25, 0.12, 'triangle', 0.1);
    this.playTone(523.25, 783.99, 0.18, 'sine', 0.1, 0.09);
  }

  public waveClear() {
    this.playTone(440, 440, 0.09, 'triangle', 0.09, 0);
    this.playTone(554.37, 554.37, 0.09, 'triangle', 0.09, 0.08);
    this.playTone(659.25, 880, 0.22, 'sine', 0.1, 0.16);
  }

  public gameOver() {
    this.playTone(320, 260, 0.16, 'triangle', 0.09, 0);
    this.playTone(250, 180, 0.18, 'triangle', 0.09, 0.14);
    this.playTone(170, 90, 0.34, 'sawtooth', 0.07, 0.28);
  }
}

export const sfx = new ArcadeAudio();
