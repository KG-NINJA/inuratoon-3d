export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmInterval: number | null = null;
  private bgmStep = 0;
  private isPlayingBgm = false;

  // Gentle evening park pentatonic melody (D major pentatonic)
  private readonly melody = [293.66, 329.63, 369.99, 440.0, 493.88, 440.0, 369.99, 329.63];
  private readonly bass = [146.83, 146.83, 164.81, 164.81, 185.0, 185.0, 220.0, 164.81];

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx) {
      if (mute) {
        this.ctx.suspend().catch(() => {});
      } else if (this.isPlayingBgm) {
        this.ctx.resume().catch(() => {});
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public suspendForPause(): void {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  public resumeFromPause(): void {
    if (this.ctx && !this.muted && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public startBgm(): void {
    this.isPlayingBgm = true;
    this.unlock();
    if (this.bgmInterval !== null) return;

    this.bgmInterval = window.setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const idx = this.bgmStep % this.melody.length;
      this.bgmStep++;

      // Warm marimba-like lead note
      if (this.bgmStep % 2 === 1 || idx % 3 === 0) {
        this.playTone(this.melody[idx], 0.28, 'triangle', 0.032, now);
      }
      // Soft evening bass pulse
      if (idx % 2 === 0) {
        this.playTone(this.bass[idx], 0.45, 'sine', 0.038, now);
      }
    }, 480);
  }

  public stopBgm(): void {
    this.isPlayingBgm = false;
    if (this.bgmInterval !== null) {
      clearInterval(this.bgmInterval);
      this.bgmInterval = null;
    }
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime?: number,
    freqEnd?: number
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = startTime ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playMarkComplete(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(523.25, 0.12, 'triangle', 0.09, now, 659.25);
    this.playTone(783.99, 0.18, 'sine', 0.08, now + 0.08, 1046.5);
  }

  public playDrinkComplete(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(392, 0.1, 'sine', 0.08, now, 523.25);
    this.playTone(523.25, 0.1, 'sine', 0.08, now + 0.08, 659.25);
    this.playTone(659.25, 0.16, 'sine', 0.08, now + 0.16, 880);
  }

  public playEmptyWater(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(210, 0.12, 'sawtooth', 0.05, now, 150);
    this.playTone(170, 0.14, 'sawtooth', 0.05, now + 0.13, 120);
  }

  public playSniffBoost(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(440, 0.09, 'triangle', 0.08, now, 660);
    this.playTone(660, 0.11, 'triangle', 0.08, now + 0.08, 880);
    this.playTone(880, 0.2, 'sine', 0.09, now + 0.16, 1174.66);
  }

  public playFreezeStart(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(311.13, 0.22, 'sawtooth', 0.07, now, 233.08);
    this.playTone(155.56, 0.28, 'triangle', 0.08, now + 0.02, 138.59);
  }

  public playFreezeRelease(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(392, 0.1, 'sine', 0.06, now, 587.33);
  }

  public playRivalAlert(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(260, 0.08, 'square', 0.05, now, 380);
    this.playTone(320, 0.1, 'square', 0.05, now + 0.09, 220);
  }

  public playResult(won: boolean): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (won) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        this.playTone(f, 0.25, 'triangle', 0.09, now + i * 0.12);
      });
    } else {
      [392, 349.23, 311.13, 261.63].forEach((f, i) => {
        this.playTone(f, 0.28, 'sine', 0.08, now + i * 0.15);
      });
    }
  }
}
