/**
 * Procedural Cheerful Circus Web Audio Synth + Soundtrack Engine
 * Uses RAM-resident AudioBuffer on PC/YouTube export for zero-cut recording,
 * and lightweight native streaming HTMLAudioElement on Smart TVs to save ~50MB RAM.
 */

import { isSmartTvBrowser } from '../../utils/deviceProfile';

const CIRCUS_MUSIC_TRACKS = [
  '/assets/aistudio/Ringmaster_Dash_1bfb03ff.mp3',
  '/assets/aistudio/Circus_Dash_15fb640f.mp3',
] as const;

const MUSIC_BASE_VOLUME = 0.44;
const MUSIC_DUCK_VOLUME = 0.22;
const CROSSFADE_SEC = 1.85;
// Start crossfading slightly earlier to skip trailing silence (~0.65s on track 1)
const CROSSFADE_LEAD_SEC = [2.6, 2.2] as const;

export class CircusAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private voiceEnabled = false;
  private musicTimer: number | null = null;
  private mixTickTimer: number | null = null;
  private stepIdx = 0;
  private playing = false;
  private lastVoiceMs = 0;

  private rawTrackPromises: [Promise<ArrayBuffer | null> | null, Promise<ArrayBuffer | null> | null] = [
    null,
    null,
  ];
  private trackBuffers: [AudioBuffer | null, AudioBuffer | null] = [null, null];
  private trackDecodePromises: [Promise<AudioBuffer | null> | null, Promise<AudioBuffer | null> | null] = [
    null,
    null,
  ];
  private activeBufSources: [AudioBufferSourceNode | null, AudioBufferSourceNode | null] = [null, null];
  private activeBufGains: [GainNode | null, GainNode | null] = [null, null];
  private trackStartCtxTime: [number, number] = [0, 0];
  private musicGain: GainNode | null = null;
  private keepAliveNode: ConstantSourceNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private musicSessionId = 0;

  private trackAudios: [HTMLAudioElement | null, HTMLAudioElement | null] = [null, null];
  private trackSources: [MediaElementAudioSourceNode | null, MediaElementAudioSourceNode | null] = [
    null,
    null,
  ];
  private usingHtmlFallback = false;

  private masterGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private activeTrackIdx: 0 | 1 = 0;
  private crossfading = false;
  private crossfadeStartMs = 0;
  private duckUntilMs = 0;
  private useSynthFallback = false;
  private readonly lightTvStreaming: boolean;

  constructor() {
    this.lightTvStreaming = isSmartTvBrowser();
    if (!this.lightTvStreaming && typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      // Desktop / YouTube recording: prefetch raw MP3 bytes so decodeAudioData is near-instant
      void this.prefetchTrackBytes(0);
      void this.prefetchTrackBytes(1);
    }
  }

  private prefetchTrackBytes(idx: 0 | 1): Promise<ArrayBuffer | null> {
    if (this.rawTrackPromises[idx]) return this.rawTrackPromises[idx]!;
    if (typeof fetch === 'undefined') return Promise.resolve(null);
    const p = fetch(CIRCUS_MUSIC_TRACKS[idx])
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null);
    this.rawTrackPromises[idx] = p;
    return p;
  }

  private async ensureTrackBuffer(idx: 0 | 1): Promise<AudioBuffer | null> {
    if (this.trackBuffers[idx]) return this.trackBuffers[idx];
    if (this.trackDecodePromises[idx]) return this.trackDecodePromises[idx];
    const ctx = this.getCtx(true);
    if (!ctx) return null;

    const p = (async () => {
      try {
        const raw = await this.prefetchTrackBytes(idx);
        if (!raw || !this.ctx) return null;
        // Clone buffer slice so decodeAudioData never detaches cached bytes
        const decoded = await this.ctx.decodeAudioData(raw.slice(0));
        this.trackBuffers[idx] = decoded;
        return decoded;
      } catch {
        return null;
      }
    })();
    this.trackDecodePromises[idx] = p;
    return p;
  }

  private initTrackAudios(): void {
    if (typeof Audio === 'undefined') return;
    for (let i = 0; i < 2; i++) {
      if (this.trackAudios[i]) continue;
      const audio = new Audio(CIRCUS_MUSIC_TRACKS[i]);
      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.loop = false;
      audio.volume = 0;
      audio.addEventListener('error', () => {
        if (!this.useSynthFallback && this.usingHtmlFallback && this.playing && this.activeTrackIdx === i) {
          this.startSynthFallback();
        }
      });
      this.trackAudios[i] = audio;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.cancelSpeech();
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
      }
      if (this.usingHtmlFallback) {
        this.pauseTrackAudios();
      }
    } else if (this.playing && !this.useSynthFallback) {
      if (this.musicGain && this.ctx) {
        if (this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.musicGain.gain.setTargetAtTime(this.getTargetVolume(), this.ctx.currentTime, 0.03);
      }
      if (this.usingHtmlFallback) {
        this.resumeActiveTracks();
      }
    }
  }

  public setVoiceEnabled(enabled: boolean): void {
    this.voiceEnabled = enabled;
    if (!enabled) {
      this.cancelSpeech();
      this.duckUntilMs = 0;
    }
  }

  public unlock(): void {
    const ctx = this.getCtx(true);
    if (ctx && !this.lightTvStreaming) {
      void this.ensureTrackBuffer(0);
      void this.ensureTrackBuffer(1);
    }
  }

  private getCtx(allowWhenMuted = false): AudioContext | null {
    if ((!allowWhenMuted && this.muted) || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1;
      this.masterGain.connect(this.ctx.destination);
      if (this.recordDest) {
        this.masterGain.connect(this.recordDest);
      }
    }
    if (!this.musicGain) {
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.muted ? 0 : MUSIC_BASE_VOLUME;
      this.musicGain.connect(this.masterGain);
    }
    return this.ctx;
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    if (!this.masterGain) {
      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = 1;
      this.masterGain.connect(ctx.destination);
      if (this.recordDest) {
        this.masterGain.connect(this.recordDest);
      }
    }
    return this.masterGain;
  }

  private ensureRecordDestination(ctx: AudioContext): MediaStreamAudioDestinationNode {
    const out = this.getOutputNode(ctx);
    if (!this.recordDest) {
      this.recordDest = ctx.createMediaStreamDestination();
      out.connect(this.recordDest);
    }
    // Keep a zero-amplitude continuous signal flowing into recordDest so Chromium's
    // MediaRecorder audio track clock is already locked and warm before sample 0 of music.
    if (!this.keepAliveNode && typeof ctx.createConstantSource === 'function') {
      try {
        const keepOsc = ctx.createConstantSource();
        keepOsc.offset.value = 0;
        const keepGain = ctx.createGain();
        keepGain.gain.value = 0;
        keepOsc.connect(keepGain);
        keepGain.connect(this.recordDest);
        keepOsc.start();
        this.keepAliveNode = keepOsc;
        this.keepAliveGain = keepGain;
      } catch {
        // Ignore if ConstantSourceNode is unavailable
      }
    }
    return this.recordDest;
  }

  public getRecordingAudioStream(): MediaStream | null {
    const ctx = this.getCtx(true);
    if (!ctx) return null;
    try {
      const dest = this.ensureRecordDestination(ctx);
      if (this.usingHtmlFallback) {
        this.connectHtmlFallbackToGraph(ctx);
      }
      return dest.stream;
    } catch {
      return null;
    }
  }

  /**
   * Pre-warms the Web Audio context, decodes the soundtrack into RAM (AudioBuffer),
   * and primes the recording MediaStreamAudioDestinationNode so MediaRecorder starts
   * with zero music stutter, drop, or cut on frame 0.
   */
  public async prepareForRecording(): Promise<MediaStream | null> {
    const ctx = this.getCtx(true);
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore
      }
    }
    const dest = this.ensureRecordDestination(ctx);
    // Decode track 1 in background and wait for track 0 to be 100% resident in RAM
    void this.ensureTrackBuffer(1);
    const buf0 = await this.ensureTrackBuffer(0);
    if (!buf0) {
      // Only initialize HTML fallback if fetch/decodeAudioData failed
      this.usingHtmlFallback = true;
      this.initTrackAudios();
      this.connectHtmlFallbackToGraph(ctx);
    }
    return dest.stream;
  }

  private connectHtmlFallbackToGraph(ctx: AudioContext): void {
    const out = this.getOutputNode(ctx);
    this.initTrackAudios();
    for (let i = 0; i < 2; i++) {
      const audio = this.trackAudios[i];
      if (audio && !this.trackSources[i]) {
        try {
          const src = ctx.createMediaElementSource(audio);
          src.connect(out);
          this.trackSources[i] = src;
        } catch {
          // Element may already be connected or unsupported
        }
      }
    }
  }

  private pauseTrackAudios(): void {
    for (const a of this.trackAudios) {
      if (a && !a.paused) {
        a.pause();
      }
    }
  }

  private resumeActiveTracks(): void {
    const targetVol = this.getTargetVolume();
    const cur = this.trackAudios[this.activeTrackIdx];
    if (cur) {
      cur.volume = targetVol;
      cur.play().catch(() => {});
    }
  }

  private getTargetVolume(): number {
    if (this.muted || !this.playing) return 0;
    return performance.now() < this.duckUntilMs ? MUSIC_DUCK_VOLUME : MUSIC_BASE_VOLUME;
  }

  private stopBufferSlot(idx: 0 | 1, fadeSec = 0): void {
    const src = this.activeBufSources[idx];
    const gain = this.activeBufGains[idx];
    this.activeBufSources[idx] = null;
    this.activeBufGains[idx] = null;

    if (src) {
      if (gain && this.ctx && fadeSec > 0) {
        const now = this.ctx.currentTime;
        try {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(gain.gain.value, now);
          gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
          src.stop(now + fadeSec + 0.01);
        } catch {
          try {
            src.stop();
          } catch {
            // Ignore
          }
        }
      } else {
        try {
          src.stop();
        } catch {
          // Ignore
        }
        try {
          src.disconnect();
        } catch {
          // Ignore
        }
        try {
          gain?.disconnect();
        } catch {
          // Ignore
        }
      }
    } else if (gain) {
      try {
        gain.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  private startBufferSlot(
    idx: 0 | 1,
    buffer: AudioBuffer,
    initialGain: number,
    fadeInSec = 0.02,
  ): void {
    const ctx = this.getCtx(true);
    if (!ctx || !this.musicGain) return;
    this.stopBufferSlot(idx, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = false;

    const slotGain = ctx.createGain();
    // Schedule 15ms ahead on the audio render thread so sample 0 starts cleanly without underrun
    const startAt = ctx.currentTime + 0.015;
    if (initialGain > 0 && fadeInSec > 0) {
      slotGain.gain.setValueAtTime(0.0001, startAt);
      slotGain.gain.linearRampToValueAtTime(initialGain, startAt + fadeInSec);
    } else {
      slotGain.gain.setValueAtTime(Math.max(0, initialGain), startAt);
    }

    src.connect(slotGain);
    slotGain.connect(this.musicGain);
    src.start(startAt, 0);

    this.activeBufSources[idx] = src;
    this.activeBufGains[idx] = slotGain;
    this.trackStartCtxTime[idx] = startAt;
  }

  private startSynthFallback(): void {
    if (this.useSynthFallback) return;
    this.useSynthFallback = true;
    this.stopBufferSlot(0, 0);
    this.stopBufferSlot(1, 0);
    this.pauseTrackAudios();
    if (this.musicTimer === null && typeof window !== 'undefined') {
      this.stepIdx = 0;
      this.musicTimer = window.setInterval(() => {
        if (this.muted || !this.playing) return;
        this.playCircusStep(this.stepIdx++);
      }, 215);
    }
  }

  private startHtmlFallbackPlayback(): void {
    this.usingHtmlFallback = true;
    this.initTrackAudios();
    const ctx = this.getCtx(true);
    if (ctx && this.recordDest) {
      this.connectHtmlFallbackToGraph(ctx);
    }
    const first = this.trackAudios[0];
    const second = this.trackAudios[1];
    if (!first || !second) {
      this.startSynthFallback();
      return;
    }

    this.activeTrackIdx = 0;
    this.crossfading = false;
    try {
      first.currentTime = 0;
      second.currentTime = 0;
    } catch {
      // Ignore seek before metadata ready
    }
    second.pause();
    second.volume = 0;
    first.volume = this.muted ? 0 : this.getTargetVolume();

    if (!this.muted) {
      first.play().catch(() => {
        if (first.error) {
          this.startSynthFallback();
        }
      });
    }
  }

  public startMusic(): void {
    if (this.playing || typeof window === 'undefined') return;
    this.playing = true;
    this.useSynthFallback = false;
    this.activeTrackIdx = 0;
    this.crossfading = false;
    const sessionId = ++this.musicSessionId;

    const ctx = this.getCtx(true);
    if (!ctx || this.lightTvStreaming) {
      this.startHtmlFallbackPlayback();
    } else {
      if (this.musicGain) {
        const now = ctx.currentTime;
        this.musicGain.gain.cancelScheduledValues(now);
        this.musicGain.gain.setValueAtTime(this.muted ? 0 : this.getTargetVolume(), now);
      }
      const cached0 = this.trackBuffers[0];
      if (cached0) {
        // Zero-latency sample-accurate start from RAM!
        this.usingHtmlFallback = false;
        this.startBufferSlot(0, cached0, 1, 0.025);
        void this.ensureTrackBuffer(1);
      } else {
        // Kick off decode for both tracks; start sample-accurately as soon as track 0 resolves
        void this.ensureTrackBuffer(1);
        void this.ensureTrackBuffer(0).then((buf0) => {
          if (!this.playing || this.musicSessionId !== sessionId || this.useSynthFallback) return;
          if (buf0) {
            this.usingHtmlFallback = false;
            this.startBufferSlot(0, buf0, 1, 0.025);
          } else {
            this.startHtmlFallbackPlayback();
          }
        });
      }
    }

    if (this.mixTickTimer !== null) {
      window.clearInterval(this.mixTickTimer);
    }
    this.mixTickTimer = window.setInterval(() => this.updateMusicMix(), 50);
  }

  private updateMusicMix(): void {
    if (!this.playing || this.useSynthFallback) return;

    const masterVol = this.getTargetVolume();

    if (!this.usingHtmlFallback) {
      const ctx = this.ctx;
      if (!ctx || !this.musicGain) return;

      this.musicGain.gain.setTargetAtTime(this.muted ? 0 : masterVol, ctx.currentTime, 0.04);

      const curIdx = this.activeTrackIdx;
      const nextIdx: 0 | 1 = curIdx === 0 ? 1 : 0;
      const curBuf = this.trackBuffers[curIdx];
      const curSrc = this.activeBufSources[curIdx];
      const curGain = this.activeBufGains[curIdx];
      if (!curBuf || !curSrc || !curGain) return;

      const elapsed = Math.max(0, ctx.currentTime - this.trackStartCtxTime[curIdx]);
      const dur = curBuf.duration;
      const leadSec = CROSSFADE_LEAD_SEC[curIdx];

      if (!this.crossfading && Number.isFinite(dur) && dur > leadSec + 1) {
        const remaining = dur - elapsed;
        if (remaining <= leadSec) {
          const nextBuf = this.trackBuffers[nextIdx] ?? curBuf;
          this.crossfading = true;
          this.crossfadeStartMs = performance.now();
          this.startBufferSlot(nextIdx, nextBuf, 0, 0);
        }
      }

      if (this.crossfading) {
        const elapsedFadeSec = (performance.now() - this.crossfadeStartMs) / 1000;
        const t = Math.min(1, Math.max(0, elapsedFadeSec / CROSSFADE_SEC));
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const nextGain = this.activeBufGains[nextIdx];

        curGain.gain.setTargetAtTime(Math.max(0, fadeOut), ctx.currentTime, 0.025);
        if (nextGain) {
          nextGain.gain.setTargetAtTime(Math.max(0, fadeIn), ctx.currentTime, 0.025);
        }

        if (t >= 1 || elapsed >= dur - 0.05) {
          this.stopBufferSlot(curIdx, 0.02);
          if (nextGain) {
            nextGain.gain.setTargetAtTime(1, ctx.currentTime, 0.02);
          }
          this.activeTrackIdx = nextIdx;
          this.crossfading = false;
        }
      }
      return;
    }

    // HTMLAudioElement fallback path
    const curIdx = this.activeTrackIdx;
    const nextIdx: 0 | 1 = curIdx === 0 ? 1 : 0;
    const cur = this.trackAudios[curIdx];
    const next = this.trackAudios[nextIdx];
    if (!cur || !next) return;

    if (this.muted) {
      cur.volume = 0;
      next.volume = 0;
      return;
    }

    if (cur.paused && !this.crossfading) {
      cur.play().catch(() => {});
    }

    const dur = cur.duration;
    const leadSec = CROSSFADE_LEAD_SEC[curIdx];

    if (!this.crossfading && Number.isFinite(dur) && dur > leadSec + 1) {
      const remaining = dur - cur.currentTime;
      if (remaining <= leadSec || cur.ended) {
        this.crossfading = true;
        this.crossfadeStartMs = performance.now();
        try {
          next.currentTime = 0;
        } catch {
          // Ignore if not seekable yet
        }
        next.volume = 0;
        next.play().catch(() => {});
      }
    }

    if (this.crossfading) {
      const elapsedSec = (performance.now() - this.crossfadeStartMs) / 1000;
      const t = Math.min(1, Math.max(0, elapsedSec / CROSSFADE_SEC));
      const fadeOut = Math.cos(t * Math.PI * 0.5);
      const fadeIn = Math.sin(t * Math.PI * 0.5);

      cur.volume = Math.max(0, Math.min(1, masterVol * fadeOut));
      next.volume = Math.max(0, Math.min(1, masterVol * fadeIn));

      if (t >= 1 || cur.ended) {
        cur.pause();
        try {
          cur.currentTime = 0;
        } catch {
          // Ignore
        }
        cur.volume = 0;
        next.volume = masterVol;
        this.activeTrackIdx = nextIdx;
        this.crossfading = false;
      }
    } else {
      cur.volume = masterVol;
      next.volume = 0;
    }
  }

  public stopMusic(): void {
    this.playing = false;
    this.crossfading = false;
    this.musicSessionId += 1;
    if (this.mixTickTimer !== null) {
      window.clearInterval(this.mixTickTimer);
      this.mixTickTimer = null;
    }
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.stopBufferSlot(0, 0.02);
    this.stopBufferSlot(1, 0.02);
    for (const a of this.trackAudios) {
      if (!a) continue;
      a.pause();
      a.volume = 0;
      try {
        a.currentTime = 0;
      } catch {
        // Ignore
      }
    }
  }

  private playCircusStep(step: number): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pos = step % 16;

    // Tuba bassline (oom-pah bounce)
    if (pos % 2 === 0) {
      const bassFreqs = [130.8, 196.0, 146.8, 196.0, 164.8, 196.0, 174.6, 196.0];
      const f = bassFreqs[(pos / 2) % bassFreqs.length];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now);
      osc.stop(now + 0.17);
    }

    // Playful calliope melody notes
    const melody = [
      523.25, 0, 659.25, 587.33,
      523.25, 659.25, 783.99, 0,
      880.0, 783.99, 659.25, 587.33,
      659.25, 0, 523.25, 0,
    ];
    const note = melody[pos];
    if (note > 0) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note, now);
      gain.gain.setValueAtTime(0.065, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now);
      osc.stop(now + 0.16);
    }
  }

  public playClownHonk(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Classic double clown horn "HONK-HONK!"
    [0, 0.16].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const base = idx === 0 ? 340 : 415;
      osc.frequency.setValueAtTime(base, now + offset);
      osc.frequency.linearRampToValueAtTime(base * 0.9, now + offset + 0.12);
      gain.gain.setValueAtTime(0.13, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.13);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now + offset);
      osc.stop(now + offset + 0.14);
    });
  }

  public playJumpBoing(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(690, now + 0.16);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playThrowWhoosh(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(170, now + 0.16);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playDodgeSparkle(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.06;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  public playBonkSplat(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(170, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.2);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.23);
  }

  public playCameraWhip(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.18);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.23);
  }

  public playCannonFuse(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1200 + Math.random() * 600, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playCannonBoom(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Deep cannon bass punch
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.45);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.5);

    // Rising human-cannonball whistle!
    const whistle = ctx.createOscillator();
    const wGain = ctx.createGain();
    whistle.type = 'triangle';
    whistle.frequency.setValueAtTime(360, now + 0.08);
    whistle.frequency.exponentialRampToValueAtTime(1250, now + 0.55);
    wGain.gain.setValueAtTime(0.09, now + 0.08);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    whistle.connect(wGain);
    wGain.connect(this.getOutputNode(ctx));
    whistle.start(now + 0.08);
    whistle.stop(now + 0.62);
  }

  public playSkyRingChime(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [659.25, 987.77, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.13, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playPieThrow(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.14);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playPieSplat(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Juicy cartoon splat + comical honk drop
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.21);

    const ding = ctx.createOscillator();
    const dGain = ctx.createGain();
    ding.type = 'triangle';
    ding.frequency.setValueAtTime(740, now + 0.04);
    ding.frequency.exponentialRampToValueAtTime(1180, now + 0.16);
    dGain.gain.setValueAtTime(0.11, now + 0.04);
    dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    ding.connect(dGain);
    dGain.connect(this.getOutputNode(ctx));
    ding.start(now + 0.04);
    ding.stop(now + 0.2);
  }

  public playBossExplosion(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Deep dramatic boom
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 0.85);
    subGain.gain.setValueAtTime(0.36, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    sub.connect(subGain);
    subGain.connect(this.getOutputNode(ctx));
    sub.start(now);
    sub.stop(now + 0.92);

    // Sparkly firework cascade arpeggio
    [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t = now + 0.12 + idx * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.13, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  public playAnimalCall(kind: 'lion' | 'elephant' | 'tiger' | 'monkey'): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind === 'lion' || kind === 'tiger') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(kind === 'lion' ? 145 : 185, now);
      osc.frequency.linearRampToValueAtTime(kind === 'lion' ? 92 : 112, now + 0.42);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now);
      osc.stop(now + 0.48);
    } else if (kind === 'elephant') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(290, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.24);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.45);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now);
      osc.stop(now + 0.5);
    } else {
      // Playful monkey chatter
      [0, 0.12, 0.24].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(560 + idx * 110, now + offset);
        osc.frequency.exponentialRampToValueAtTime(980 + idx * 80, now + offset + 0.08);
        gain.gain.setValueAtTime(0.12, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
        osc.connect(gain);
        gain.connect(this.getOutputNode(ctx));
        osc.start(now + offset);
        osc.stop(now + offset + 0.11);
      });
    }
  }

  public playMegaTrampolineBoing(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(940, now + 0.48);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.57);
  }

  public playKnifeThrow(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Sharp metallic blade flick + airy whoosh sweep
    const blade = ctx.createOscillator();
    const bGain = ctx.createGain();
    blade.type = 'triangle';
    blade.frequency.setValueAtTime(1480, now);
    blade.frequency.exponentialRampToValueAtTime(420, now + 0.16);
    bGain.gain.setValueAtTime(0.14, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    blade.connect(bGain);
    bGain.connect(this.getOutputNode(ctx));
    blade.start(now);
    blade.stop(now + 0.19);

    const whoosh = ctx.createOscillator();
    const wGain = ctx.createGain();
    whoosh.type = 'sine';
    whoosh.frequency.setValueAtTime(220, now + 0.04);
    whoosh.frequency.exponentialRampToValueAtTime(640, now + 0.18);
    whoosh.frequency.exponentialRampToValueAtTime(160, now + 0.34);
    wGain.gain.setValueAtTime(0.11, now + 0.04);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    whoosh.connect(wGain);
    wGain.connect(this.getOutputNode(ctx));
    whoosh.start(now + 0.04);
    whoosh.stop(now + 0.36);
  }

  public playWheelReveal(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Dramatic circus brass chord for the Circus Wheel + 5 pinned knives reveal
    [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  public playBallLaunch(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Spring-cannon thump + rising carnival ball whoosh
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(195, now);
    thump.frequency.exponentialRampToValueAtTime(62, now + 0.16);
    tGain.gain.setValueAtTime(0.24, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    thump.connect(tGain);
    tGain.connect(this.getOutputNode(ctx));
    thump.start(now);
    thump.stop(now + 0.19);

    const spring = ctx.createOscillator();
    const sGain = ctx.createGain();
    spring.type = 'triangle';
    spring.frequency.setValueAtTime(310, now);
    spring.frequency.exponentialRampToValueAtTime(840, now + 0.18);
    sGain.gain.setValueAtTime(0.11, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    spring.connect(sGain);
    sGain.connect(this.getOutputNode(ctx));
    spring.start(now);
    spring.stop(now + 0.21);
  }

  public playCansCrash(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Multi-can metallic tin clatter cascade
    const clinks = [920, 1280, 740, 1520, 1080, 1680, 820];
    clinks.forEach((freq, idx) => {
      const t = now + idx * 0.042;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.62, t + 0.11);
      gain.gain.setValueAtTime(0.085, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.13);
    });
  }

  public playCartoonFallWhistle(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1320, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 1.55);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.65);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 1.7);
  }

  public playBizarreLanding(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Soft deep landing thud + eerie magical circus chord
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.4);
    subGain.gain.setValueAtTime(0.28, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    sub.connect(subGain);
    subGain.connect(this.getOutputNode(ctx));
    sub.start(now);
    sub.stop(now + 0.48);

    [261.63, 329.63, 415.3, 523.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t = now + 0.1 + idx * 0.08;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(g);
      g.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.68);
    });
  }

  public playVictoryFanfare(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.1;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.34);
    });
  }

  public playZiplineRide(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Metallic carabiner latch click
    const latch = ctx.createOscillator();
    const lGain = ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(1450, now);
    latch.frequency.exponentialRampToValueAtTime(680, now + 0.09);
    lGain.gain.setValueAtTime(0.18, now);
    lGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    latch.connect(lGain);
    lGain.connect(this.getOutputNode(ctx));
    latch.start(now);
    latch.stop(now + 0.11);

    // High-speed pulley whine + descending swoop wind
    const pulley = ctx.createOscillator();
    const pGain = ctx.createGain();
    pulley.type = 'sawtooth';
    pulley.frequency.setValueAtTime(340, now + 0.12);
    pulley.frequency.exponentialRampToValueAtTime(1020, now + 1.8);
    pulley.frequency.exponentialRampToValueAtTime(520, now + 4.8);
    pGain.gain.setValueAtTime(0.01, now + 0.12);
    pGain.gain.linearRampToValueAtTime(0.085, now + 0.7);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 5.1);
    pulley.connect(pGain);
    pGain.connect(this.getOutputNode(ctx));
    pulley.start(now + 0.12);
    pulley.stop(now + 5.2);
  }

  public playFireworkBurst(): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Quick skyward whistle
    const whistle = ctx.createOscillator();
    const wGain = ctx.createGain();
    whistle.type = 'sine';
    const base = 520 + Math.random() * 240;
    whistle.frequency.setValueAtTime(base, now);
    whistle.frequency.exponentialRampToValueAtTime(base * 2.2, now + 0.24);
    wGain.gain.setValueAtTime(0.075, now);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    whistle.connect(wGain);
    wGain.connect(this.getOutputNode(ctx));
    whistle.start(now);
    whistle.stop(now + 0.27);

    // Crisp burst pop + sparkling crackle chimes
    const pop = ctx.createOscillator();
    const pGain = ctx.createGain();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(190, now + 0.25);
    pop.frequency.exponentialRampToValueAtTime(42, now + 0.5);
    pGain.gain.setValueAtTime(0.22, now + 0.25);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    pop.connect(pGain);
    pGain.connect(this.getOutputNode(ctx));
    pop.start(now + 0.25);
    pop.stop(now + 0.54);

    [987.77, 1318.5, 1567.98, 2093.0].forEach((freq, idx) => {
      const sp = ctx.createOscillator();
      const sGain = ctx.createGain();
      sp.type = 'sine';
      const t = now + 0.26 + idx * 0.045;
      sp.frequency.setValueAtTime(freq + (Math.random() - 0.5) * 90, t);
      sGain.gain.setValueAtTime(0.06, t);
      sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      sp.connect(sGain);
      sGain.connect(this.getOutputNode(ctx));
      sp.start(t);
      sp.stop(t + 0.23);
    });
  }

  public speak(_text: string, _priority = false): void {
    // Narrator voice disabled so circus soundtrack and SFX stay clear
    return;
  }

  public cancelSpeech(): void {
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }
  }

  public dispose(): void {
    this.stopMusic();
    this.cancelSpeech();
    try {
      this.keepAliveNode?.stop();
    } catch {
      // Ignore
    }
    try {
      this.keepAliveNode?.disconnect();
      this.keepAliveGain?.disconnect();
    } catch {
      // Ignore
    }
    this.keepAliveNode = null;
    this.keepAliveGain = null;
    for (let i = 0; i < this.trackAudios.length; i++) {
      const a = this.trackAudios[i];
      if (a) {
        a.src = '';
        this.trackAudios[i] = null;
      }
    }
    for (let i = 0; i < this.trackSources.length; i++) {
      try {
        this.trackSources[i]?.disconnect();
      } catch {
        // Ignore
      }
      this.trackSources[i] = null;
    }
    try {
      this.musicGain?.disconnect();
      this.masterGain?.disconnect();
    } catch {
      // Ignore
    }
    this.musicGain = null;
    this.masterGain = null;
    this.recordDest = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
