class SoundEffectsEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private muteListeners = new Set<(muted: boolean) => void>();

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.muteListeners.forEach((listener) => {
      listener(muted);
    });
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public onMuteChange(listener: (muted: boolean) => void): () => void {
    this.muteListeners.add(listener);
    return () => {
      this.muteListeners.delete(listener);
    };
  }

  public close(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainVal = 0.14,
    delaySec = 0,
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(gainVal, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  public playUpcoming(): void {
    this.playTone(523.25, 0.1, 'triangle', 0.1);
  }

  public playHit(): void {
    this.playTone(587.33, 0.12, 'triangle', 0.15, 0);
    this.playTone(880, 0.18, 'triangle', 0.16, 0.08);
  }

  public playPausePrompt(): void {
    this.playTone(440, 0.14, 'sine', 0.15, 0);
    this.playTone(349.23, 0.22, 'sine', 0.15, 0.12);
  }

  public playResumeSuccess(): void {
    this.playTone(523.25, 0.1, 'triangle', 0.15, 0);
    this.playTone(659.25, 0.1, 'triangle', 0.15, 0.08);
    this.playTone(1046.5, 0.22, 'triangle', 0.16, 0.16);
  }

  public playJumpBoing(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(260, start);
    osc.frequency.exponentialRampToValueAtTime(640, start + 0.16);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.22);
  }

  public playRoundFinish(): void {
    this.playTone(523.25, 0.12, 'triangle', 0.15, 0);
    this.playTone(659.25, 0.12, 'triangle', 0.15, 0.1);
    this.playTone(783.99, 0.12, 'triangle', 0.15, 0.2);
    this.playTone(1046.5, 0.3, 'triangle', 0.18, 0.3);
  }

  public playVictoryPopup(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    // Playful cartoon bubble-pop rising into a joyful celebratory fanfare chord
    const start = ctx.currentTime + 0.04;
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(280, start);
    popOsc.frequency.exponentialRampToValueAtTime(760, start + 0.1);
    popGain.gain.setValueAtTime(0.001, start);
    popGain.gain.exponentialRampToValueAtTime(0.18, start + 0.015);
    popGain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(start);
    popOsc.stop(start + 0.14);

    this.playTone(587.33, 0.11, 'triangle', 0.15, 0.1);
    this.playTone(739.99, 0.11, 'triangle', 0.15, 0.18);
    this.playTone(880.0, 0.12, 'triangle', 0.16, 0.26);
    this.playTone(1174.66, 0.34, 'sine', 0.19, 0.34);
    this.playTone(1479.98, 0.28, 'triangle', 0.11, 0.38);
  }

  public playFunnyJumpP1(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, start);
    osc.frequency.exponentialRampToValueAtTime(680, start + 0.14);
    osc.frequency.exponentialRampToValueAtTime(510, start + 0.2);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.24);
  }

  public playFunnyJumpP2(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(300, start);
    osc.frequency.exponentialRampToValueAtTime(840, start + 0.13);
    osc.frequency.exponentialRampToValueAtTime(640, start + 0.19);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.17, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.21);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.23);
  }

  public playSmokePoof(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, start);
    osc.frequency.exponentialRampToValueAtTime(75, start + 0.1);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.12, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.12);
  }

  public playGiggleMilestone(): void {
    // Silly bubbly cartoon trill every 5 jumps
    this.playTone(587.33, 0.07, 'sine', 0.13, 0);
    this.playTone(783.99, 0.07, 'sine', 0.13, 0.06);
    this.playTone(987.77, 0.07, 'sine', 0.13, 0.12);
    this.playTone(1174.66, 0.12, 'triangle', 0.15, 0.18);
  }

  public playCountdownTick(): void {
    this.playTone(880, 0.05, 'sine', 0.08, 0);
  }

  public playCoinCollect(): void {
    this.playTone(987.77, 0.07, 'triangle', 0.14, 0);
    this.playTone(1318.51, 0.14, 'triangle', 0.15, 0.055);
  }

  public playBoostPad(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, start);
    osc.frequency.exponentialRampToValueAtTime(920, start + 0.24);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.11, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.28);
  }

  public playSpringBoing(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, start);
    osc.frequency.exponentialRampToValueAtTime(880, start + 0.22);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.19, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.28);
  }

  public playObstacleBonk(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, start);
    osc.frequency.exponentialRampToValueAtTime(75, start + 0.18);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.2, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.22);
  }

  public playMonkeyChirp(): void {
    // Cheerful double "u-u a-a!" cartoon monkey chirp on streaks
    this.playTone(520, 0.06, 'triangle', 0.14, 0);
    this.playTone(760, 0.08, 'triangle', 0.15, 0.065);
    this.playTone(620, 0.06, 'triangle', 0.13, 0.15);
    this.playTone(980, 0.12, 'sine', 0.16, 0.215);
  }

  public playFruitPop(): void {
    this.playTone(660, 0.06, 'sine', 0.14, 0);
    this.playTone(990, 0.1, 'triangle', 0.15, 0.045);
  }

  public playGoalSave(): void {
    this.playTone(440, 0.07, 'triangle', 0.16, 0);
    this.playTone(659.25, 0.09, 'triangle', 0.17, 0.06);
    this.playTone(880, 0.16, 'triangle', 0.18, 0.12);
  }

  public playBallKick(isGolden = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isGolden ? 210 : 165, start);
    osc.frequency.exponentialRampToValueAtTime(52, start + 0.11);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.24, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.14);

    if (isGolden) {
      this.playTone(783.99, 0.09, 'triangle', 0.12, 0.02);
      this.playTone(1046.5, 0.12, 'sine', 0.11, 0.07);
    }
  }

  public playDanceBeat(step: number): void {
    const scale = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 440.0, 493.88];
    const freq = scale[step % scale.length];
    this.playTone(freq, 0.11, 'triangle', 0.09, 0);
    if (step % 2 === 0) {
      this.playTone(110, 0.08, 'sine', 0.11, 0);
    }
  }

  public playFunkGrooveStep(step: number): void {
    const ctx = this.getCtx();
    if (!ctx) return;

    const s = step % 16;
    // Bouncy funk bassline (C minor / Dorian groove)
    const bassNotes = [
      130.81, 0, 155.56, 130.81, 174.61, 0, 196.0, 174.61,
      130.81, 0, 155.56, 196.0, 233.08, 0, 196.0, 155.56,
    ];
    const bass = bassNotes[s];
    if (bass > 0) {
      this.playTone(bass, 0.14, 'sawtooth', 0.065, 0);
    }

    // Bright synth lead melody on upbeat steps
    const leadNotes = [
      523.25, 0, 622.25, 0, 783.99, 698.46, 0, 622.25,
      587.33, 0, 622.25, 783.99, 932.33, 0, 783.99, 622.25,
    ];
    const lead = leadNotes[s];
    if (lead > 0) {
      this.playTone(lead, 0.12, 'triangle', 0.085, 0);
    }

    // Punchy kick on 0, 4, 8, 12 + crisp off-beat hi-hat ping
    if (s % 4 === 0) {
      const start = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, start);
      osc.frequency.exponentialRampToValueAtTime(48, start + 0.09);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.12);
    } else if (s % 2 === 1) {
      this.playTone(1760, 0.03, 'square', 0.025, 0);
    }
  }

  public playSaberSlash(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, start);
    osc.frequency.exponentialRampToValueAtTime(190, start + 0.09);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.08, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.11);
  }

  public playPerfectSlice(combo = 1): void {
    const semitoneBoost = Math.min(10, Math.max(0, combo - 1));
    const base = 523.25 * Math.pow(1.059463, semitoneBoost);
    this.playTone(base, 0.075, 'triangle', 0.16, 0);
    this.playTone(base * 1.498, 0.12, 'sine', 0.18, 0.045);
  }

  public playBombExplosion(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep boom sub-oscillator
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.36);
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.exponentialRampToValueAtTime(0.28, now + 0.015);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.44);

    // Filtered noise burst for cartoon explosion crackle
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * 0.36);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.35);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.26, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.38);
  }

  public playAchievementUnlock(): void {
    this.playTone(523.25, 0.09, 'triangle', 0.15, 0);
    this.playTone(659.25, 0.09, 'triangle', 0.15, 0.08);
    this.playTone(783.99, 0.09, 'triangle', 0.15, 0.16);
    this.playTone(1046.5, 0.18, 'triangle', 0.18, 0.24);
    this.playTone(1318.5, 0.28, 'sine', 0.16, 0.34);
  }

  public playSlimeWipe(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, start);
    osc.frequency.exponentialRampToValueAtTime(920, start + 0.075);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.075, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.095);
  }

  public playMonsterBonk(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, start);
    osc.frequency.exponentialRampToValueAtTime(960, start + 0.11);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.18, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.14);
  }

  public playSlimeSplat(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, start);
    osc.frequency.exponentialRampToValueAtTime(68, start + 0.2);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.24);
  }

  public playRevealSuccess(): void {
    this.playTone(587.33, 0.09, 'triangle', 0.16, 0);
    this.playTone(739.99, 0.09, 'triangle', 0.16, 0.07);
    this.playTone(880, 0.09, 'triangle', 0.16, 0.14);
    this.playTone(1174.66, 0.24, 'sine', 0.19, 0.22);
  }

  public playDinoRoar(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep prehistoric growl + formant drop
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(145, now);
    osc1.frequency.exponentialRampToValueAtTime(62, now + 0.45);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(98, now);
    osc2.frequency.exponentialRampToValueAtTime(44, now + 0.48);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.48);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.24, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.52);
    osc2.stop(now + 0.52);
  }

  public playDinoStomp(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playBallGrab(): void {
    this.playTone(340, 0.06, 'sine', 0.12, 0);
    this.playTone(510, 0.08, 'triangle', 0.11, 0.03);
  }

  public playBasketThrow(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.13);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playRimClank(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.11);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playBasketSwish(isClean = false, isGolden = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Soft net swish noise burst
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * 0.18);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(1.4, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.19);

    // Joyful arcade chime
    this.playTone(587.33, 0.08, 'triangle', 0.16, 0);
    this.playTone(880, 0.1, 'triangle', 0.17, 0.06);
    if (isClean || isGolden) {
      this.playTone(1174.66, 0.18, 'sine', 0.18, 0.12);
    }
    if (isGolden) {
      this.playTone(1479.98, 0.22, 'triangle', 0.14, 0.18);
    }
  }

  public playMazeKeyPickup(): void {
    this.playTone(659.25, 0.08, 'triangle', 0.16, 0);
    this.playTone(880.0, 0.09, 'triangle', 0.16, 0.07);
    this.playTone(1174.66, 0.11, 'sine', 0.18, 0.14);
    this.playTone(1567.98, 0.22, 'triangle', 0.15, 0.21);
  }

  public playMazeClear(): void {
    this.playTone(523.25, 0.09, 'triangle', 0.16, 0);
    this.playTone(659.25, 0.09, 'triangle', 0.16, 0.075);
    this.playTone(783.99, 0.09, 'triangle', 0.16, 0.15);
    this.playTone(1046.5, 0.12, 'triangle', 0.18, 0.225);
    this.playTone(1318.51, 0.28, 'sine', 0.19, 0.31);
  }

  public playWaterSplash(strength = 0.7): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const sampleRate = ctx.sampleRate;
    const len = Math.floor(sampleRate * 0.14);
    const buffer = ctx.createBuffer(1, len, sampleRate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI) * Math.pow(1 - i / len, 0.6);
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620 + strength * 420, now);
    filter.Q.setValueAtTime(1.1, now);

    const nGain = ctx.createGain();
    const vol = Math.min(0.18, 0.06 + strength * 0.11);
    nGain.gain.setValueAtTime(vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.15);
  }
}

export const soundFx = new SoundEffectsEngine();
