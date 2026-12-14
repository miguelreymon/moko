import type { MiniSkeletonPoint } from '../../types/game';

export interface DiscoDancerInput {
  skeleton?: MiniSkeletonPoint[];
  fallbackMoveX?: number;
  fallbackArmsUp?: number;
  fallbackCrouch?: number;
  isFrozenPhase: boolean;
  isDancingActive: boolean;
}

export interface DiscoRenderParams {
  p1: DiscoDancerInput;
  p2?: DiscoDancerInput;
  playerCount: 1 | 2;
  beatStep: number;
  freezeIntensity: number; // 0 or 1
  caughtFlash: number; // 0 or 1
  nowMs: number;
  dtSec: number;
}

interface SmoothedDancerPose {
  moveX: number; // -1..1
  jumpLift: number; // 0..1
  crouch: number; // 0..1
  torsoLean: number; // radians
  headTilt: number; // radians
  // Normalized vectors from shoulder -> elbow -> wrist in character space (down = +y, right = +x)
  lUpperX: number;
  lUpperY: number;
  lForeX: number;
  lForeY: number;
  rUpperX: number;
  rUpperY: number;
  rForeX: number;
  rForeY: number;
  // Leg spread & knee bend
  lFootOffX: number;
  rFootOffX: number;
  lKneeLift: number;
  rKneeLift: number;
  // Expression / gaze
  gazeX: number;
  gazeY: number;
  groovePhase: number;
  initialized: boolean;
}

interface FloatingParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vRot: number;
  color: string;
  kind: 'star' | 'note' | 'orb';
  life: number;
  maxLife: number;
}

const TILE_PALETTE = [
  '#EC4899', // Magenta
  '#FACC15', // Gold Yellow
  '#38BDF8', // Cyan
  '#4ADE80', // Lime
  '#A855F7', // Purple
  '#3B82F6', // Royal Blue
  '#FB7185', // Coral Pink
];

const PARTICLE_COLORS = ['#FACC15', '#38BDF8', '#EC4899', '#4ADE80', '#FFFFFF', '#A855F7'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeVec(dx: number, dy: number, fallbackX: number, fallbackY: number): [number, number] {
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return [fallbackX, fallbackY];
  return [dx / len, dy / len];
}

function createInitialPose(): SmoothedDancerPose {
  return {
    moveX: 0,
    jumpLift: 0,
    crouch: 0,
    torsoLean: 0,
    headTilt: 0,
    lUpperX: -0.58,
    lUpperY: 0.81,
    lForeX: -0.78,
    lForeY: 0.62,
    rUpperX: 0.58,
    rUpperY: 0.81,
    rForeX: 0.78,
    rForeY: -0.62,
    lFootOffX: -0.22,
    rFootOffX: 0.22,
    lKneeLift: 0,
    rKneeLift: 0,
    gazeX: 0,
    gazeY: 0,
    groovePhase: 0,
    initialized: false,
  };
}

export class MokoDiscoScene2D {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  private poseP1: SmoothedDancerPose = createInitialPose();
  private poseP2: SmoothedDancerPose = createInitialPose();
  private particles: FloatingParticle[] = [];

  private lastBeatStep = -1;
  private beatPulse = 0;
  private frozenClock = 0;
  private danceClock = 0;
  private blinkTimer = 2.8;
  private blinkAmount = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('2D canvas context unavailable');
    }
    this.ctx = ctx;
    this.resize();
    this.seedAmbientParticles();
  }

  private seedAmbientParticles(): void {
    this.particles = [];
    for (let i = 0; i < 24; i++) {
      this.particles.push({
        x: Math.random(),
        y: Math.random() * 0.78,
        vx: (Math.random() - 0.5) * 0.03,
        vy: -0.015 - Math.random() * 0.03,
        size: 6 + Math.random() * 10,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 1.6,
        color: PARTICLE_COLORS[i % PARTICLE_COLORS.length],
        kind: i % 3 === 0 ? 'note' : i % 3 === 1 ? 'star' : 'orb',
        life: Math.random() * 4,
        maxLife: 4 + Math.random() * 3,
      });
    }
  }

  public spawnBurst(normX: number, normY: number, count = 14): void {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 0.08 + Math.random() * 0.22;
      this.particles.push({
        x: normX,
        y: normY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.14,
        size: 9 + Math.random() * 11,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 4,
        color: PARTICLE_COLORS[i % PARTICLE_COLORS.length],
        kind: i % 2 === 0 ? 'star' : 'note',
        life: 0,
        maxLife: 1.1 + Math.random() * 0.6,
      });
    }
    if (this.particles.length > 72) {
      this.particles.splice(0, this.particles.length - 72);
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || window.innerWidth));
    const cssH = Math.max(220, Math.round(rect.height || window.innerHeight));
    const isTv =
      typeof navigator !== 'undefined' &&
      /Tizen|Web0S|SmartTV|SMART-TV|BRAVIA|AFT|CrKey/i.test(navigator.userAgent);
    const maxDpr = isTv ? 1.0 : 1.5;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.width = cssW;
    this.height = cssH;
    const targetW = Math.round(cssW * this.dpr);
    const targetH = Math.round(cssH * this.dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  private updatePose(
    pose: SmoothedDancerPose,
    input: DiscoDancerInput,
    nowSec: number,
    dtSec: number,
    slotOffset: number,
  ): void {
    if (input.skeleton && input.skeleton.length >= 11) {
      const pts = input.skeleton;
      const nose = pts[0];
      const ls = pts[1];
      const rs = pts[2];
      const le = pts[3];
      const re = pts[4];
      const lw = pts[5];
      const rw = pts[6];
      const lh = pts[7];
      const rh = pts[8];
      const lk = pts[9];
      const rk = pts[10];

      const hasShoulders = ls.v >= 0.2 && rs.v >= 0.2;
      const hasHips = lh.v >= 0.18 && rh.v >= 0.18;
      const shMidX = hasShoulders ? (ls.x + rs.x) * 0.5 : 0.5;
      const shMidY = hasShoulders ? (ls.y + rs.y) * 0.5 : 0.36;
      const hipMidX = hasHips ? (lh.x + rh.x) * 0.5 : shMidX;
      const hipMidY = hasHips ? (lh.y + rh.y) * 0.5 : shMidY + 0.26;
      const shoulderWidth = hasShoulders
        ? Math.max(0.1, Math.hypot(rs.x - ls.x, rs.y - ls.y))
        : 0.22;

      const tMoveX = clamp((hipMidX - 0.5) * 2.4, -1, 1);
      let tTorsoLean = 0;
      if (hasShoulders && hasHips) {
        tTorsoLean = clamp(Math.atan2(shMidX - hipMidX, Math.max(0.06, hipMidY - shMidY)), -0.48, 0.48);
      }
      let tHeadTilt = tTorsoLean * 0.5;
      if (nose.v >= 0.22 && hasShoulders) {
        const hLean = Math.atan2(nose.x - shMidX, Math.max(0.05, shMidY - nose.y));
        tHeadTilt = clamp(hLean * 0.8, -0.45, 0.45);
      }

      let tLUpperX = -0.58;
      let tLUpperY = 0.81;
      let tLForeX = -0.68;
      let tLForeY = 0.72;
      if (ls.v >= 0.2 && le.v >= 0.18) {
        [tLUpperX, tLUpperY] = normalizeVec(le.x - ls.x, le.y - ls.y, -0.58, 0.81);
        if (lw.v >= 0.16) {
          [tLForeX, tLForeY] = normalizeVec(lw.x - le.x, lw.y - le.y, tLUpperX, tLUpperY);
        } else {
          tLForeX = tLUpperX;
          tLForeY = tLUpperY;
        }
      }

      let tRUpperX = 0.58;
      let tRUpperY = 0.81;
      let tRForeX = 0.68;
      let tRForeY = -0.72;
      if (rs.v >= 0.2 && re.v >= 0.18) {
        [tRUpperX, tRUpperY] = normalizeVec(re.x - rs.x, re.y - rs.y, 0.58, 0.81);
        if (rw.v >= 0.16) {
          [tRForeX, tRForeY] = normalizeVec(rw.x - re.x, rw.y - re.y, tRUpperX, tRUpperY);
        } else {
          tRForeX = tRUpperX;
          tRForeY = tRUpperY;
        }
      }

      let tCrouch = 0;
      let tLFootOff = -0.24;
      let tRFootOff = 0.24;
      let tLKneeLift = 0;
      let tRKneeLift = 0;

      if (hasHips && lk.v >= 0.15) {
        const dx = lk.x - lh.x;
        const dy = Math.max(0.02, lk.y - lh.y);
        tLFootOff = clamp(-0.2 + (dx / shoulderWidth) * 0.45, -0.58, 0.05);
        const legRatio = dy / shoulderWidth;
        if (legRatio < 0.92) {
          const bend = clamp((0.92 - legRatio) * 1.4, 0, 1);
          tCrouch = Math.max(tCrouch, bend * 0.85);
          tLKneeLift = bend * 0.5;
        }
      }
      if (hasHips && rk.v >= 0.15) {
        const dx = rk.x - rh.x;
        const dy = Math.max(0.02, rk.y - rh.y);
        tRFootOff = clamp(0.2 + (dx / shoulderWidth) * 0.45, -0.05, 0.58);
        const legRatio = dy / shoulderWidth;
        if (legRatio < 0.92) {
          const bend = clamp((0.92 - legRatio) * 1.4, 0, 1);
          tCrouch = Math.max(tCrouch, bend * 0.85);
          tRKneeLift = bend * 0.5;
        }
      }

      const tJump = shMidY < 0.27 ? clamp((0.27 - shMidY) * 3.8, 0, 1) : 0;

      // Gaze tracks whichever hand is higher
      const lUp = lw.v >= 0.16 ? 1 - lw.y : 0;
      const rUp = rw.v >= 0.16 ? 1 - rw.y : 0;
      const tGazeX = clamp((rUp - lUp) * 1.1 + tMoveX * 0.35, -0.8, 0.8);
      const tGazeY = clamp(-Math.max(lUp, rUp) * 0.45 + 0.15, -0.5, 0.4);

      const alpha = pose.initialized ? 1 - Math.exp(-24 * dtSec) : 1;
      pose.initialized = true;
      pose.moveX += (tMoveX - pose.moveX) * alpha;
      pose.jumpLift += (tJump - pose.jumpLift) * alpha;
      pose.crouch += (tCrouch - pose.crouch) * alpha;
      pose.torsoLean += (tTorsoLean - pose.torsoLean) * alpha;
      pose.headTilt += (tHeadTilt - pose.headTilt) * alpha;
      pose.lUpperX += (tLUpperX - pose.lUpperX) * alpha;
      pose.lUpperY += (tLUpperY - pose.lUpperY) * alpha;
      pose.lForeX += (tLForeX - pose.lForeX) * alpha;
      pose.lForeY += (tLForeY - pose.lForeY) * alpha;
      pose.rUpperX += (tRUpperX - pose.rUpperX) * alpha;
      pose.rUpperY += (tRUpperY - pose.rUpperY) * alpha;
      pose.rForeX += (tRForeX - pose.rForeX) * alpha;
      pose.rForeY += (tRForeY - pose.rForeY) * alpha;
      pose.lFootOffX += (tLFootOff - pose.lFootOffX) * alpha;
      pose.rFootOffX += (tRFootOff - pose.rFootOffX) * alpha;
      pose.lKneeLift += (tLKneeLift - pose.lKneeLift) * alpha;
      pose.rKneeLift += (tRKneeLift - pose.rKneeLift) * alpha;
      pose.gazeX += (tGazeX - pose.gazeX) * alpha;
      pose.gazeY += (tGazeY - pose.gazeY) * alpha;
      if (input.isDancingActive) {
        pose.groovePhase += dtSec * 6.5;
      }
      return;
    }

    // Keyboard / idle fallback when no camera connected
    if (input.isFrozenPhase && pose.initialized) {
      return;
    }

    const moveX = input.fallbackMoveX ?? 0;
    const armsUp = input.fallbackArmsUp ?? 0;
    const crouch = input.fallbackCrouch ?? 0;
    const t = nowSec * 5.2 + slotOffset;
    const sway = input.isDancingActive ? Math.sin(t) : Math.sin(nowSec * 2.1 + slotOffset) * 0.25;
    const bounce = input.isDancingActive ? Math.abs(Math.sin(t * 2)) * 0.22 : 0.04;

    const tMoveX = clamp(moveX * 0.85, -1, 1);
    const tTorsoLean = sway * 0.14 - moveX * 0.16;
    const tHeadTilt = -sway * 0.1;
    const tJump = armsUp > 0.5 ? (armsUp - 0.5) * 0.7 : bounce * 0.4;

    // Disco classic pointing pose + arms up!
    const wave = input.isDancingActive ? Math.sin(t) * 0.35 : 0;
    const [tLUX, tLUY] = normalizeVec(-0.78, 0.55 - armsUp * 1.15 - wave * 0.35, -0.7, 0.6);
    const [tLFX, tLFY] = normalizeVec(-0.45, 0.4 - armsUp * 1.35 + wave * 0.2, -0.5, 0.4);
    const [tRUX, tRUY] = normalizeVec(0.84, -0.42 - armsUp * 0.65 + wave * 0.35, 0.8, -0.4);
    const [tRFX, tRFY] = normalizeVec(0.75, -0.68 - armsUp * 0.4 + wave * 0.3, 0.75, -0.65);

    const alpha = pose.initialized ? 1 - Math.exp(-16 * dtSec) : 1;
    pose.initialized = true;
    pose.moveX += (tMoveX - pose.moveX) * alpha;
    pose.jumpLift += (tJump - pose.jumpLift) * alpha;
    pose.crouch += (crouch * 0.85 - pose.crouch) * alpha;
    pose.torsoLean += (tTorsoLean - pose.torsoLean) * alpha;
    pose.headTilt += (tHeadTilt - pose.headTilt) * alpha;
    pose.lUpperX += (tLUX - pose.lUpperX) * alpha;
    pose.lUpperY += (tLUY - pose.lUpperY) * alpha;
    pose.lForeX += (tLFX - pose.lForeX) * alpha;
    pose.lForeY += (tLFY - pose.lForeY) * alpha;
    pose.rUpperX += (tRUX - pose.rUpperX) * alpha;
    pose.rUpperY += (tRUY - pose.rUpperY) * alpha;
    pose.rForeX += (tRFX - pose.rForeX) * alpha;
    pose.rForeY += (tRFY - pose.rForeY) * alpha;
    pose.lFootOffX += (-0.28 - Math.max(0, sway) * 0.08 - pose.lFootOffX) * alpha;
    pose.rFootOffX += (0.28 + Math.max(0, -sway) * 0.08 - pose.rFootOffX) * alpha;
    pose.lKneeLift += ((crouch * 0.45 + Math.max(0, sway) * 0.12) - pose.lKneeLift) * alpha;
    pose.rKneeLift += ((crouch * 0.45 + Math.max(0, -sway) * 0.12) - pose.rKneeLift) * alpha;
    pose.gazeX += ((sway * 0.25 + moveX * 0.4) - pose.gazeX) * alpha;
    pose.gazeY += ((-armsUp * 0.25) - pose.gazeY) * alpha;
    if (input.isDancingActive) {
      pose.groovePhase += dtSec * 6.5;
    }
  }

  public render(params: DiscoRenderParams): void {
    const { ctx, width: w, height: h } = this;
    const { p1, p2, playerCount, beatStep, freezeIntensity, caughtFlash, nowMs, dtSec } = params;
    const nowSec = nowMs / 1000;

    if (beatStep !== this.lastBeatStep) {
      this.lastBeatStep = beatStep;
      this.beatPulse = 1;
    } else {
      this.beatPulse = Math.max(0, this.beatPulse - dtSec * 4.4);
    }

    const isFrozen = freezeIntensity > 0.5;
    const isCaught = caughtFlash > 0.5;
    if (isFrozen) {
      this.frozenClock += dtSec;
    } else {
      this.danceClock += dtSec * (p1.isDancingActive ? 1.0 : 0.4);
    }

    // Natural eye blinking
    this.blinkTimer -= dtSec;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.4 + Math.random() * 2.8;
    } else if (this.blinkAmount > 0) {
      this.blinkAmount = Math.max(0, this.blinkAmount - dtSec * 7.5);
    }

    // Update smoothed 1:1 poses
    this.updatePose(this.poseP1, p1, nowSec, dtSec, 0);
    if (playerCount === 2) {
      this.updatePose(this.poseP2, p2 ?? p1, nowSec, dtSec, 1.3);
    }

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Vibrant Club Backdrop + Equalizer Arches
    this.drawClubBackdrop(w, h, nowSec, isFrozen, isCaught);

    // 2. Sweeping Spotlights from ceiling
    this.drawSpotlights(w, h, nowSec, isFrozen, isCaught);

    // 3. Spinning Cartoon Disco Ball
    this.drawDiscoBall(w, h, nowSec, isFrozen, isCaught);

    // 4. Perspective Glowing Rainbow Dance Floor
    const horizonY = h * 0.63;
    this.drawDanceFloor(w, h, horizonY, beatStep, isFrozen, isCaught, nowSec);

    // 5. Cheering Silhouette Crowd along horizon
    this.drawCrowdSilhouettes(w, h, horizonY, isFrozen);

    // 6. Left & Right Bouncing Stereo Speakers
    this.drawSpeakers(w, h, horizonY, isFrozen, isCaught);

    // 7. Animated 2D Cartoon Backup Dancers (4 lively cartoon characters flanking Moko)
    this.drawBackupDancers(w, h, horizonY, isFrozen, isCaught);

    // 8. Hero 2D Cartoon Moko Dancer(s) driven 1:1 by camera skeleton
    const dancerScale = Math.min(w, h) * (playerCount === 2 ? 0.34 : 0.38);
    const spreadSpan = w * (playerCount === 2 ? 0.085 : 0.22);
    const groundY = h * 0.855;

    if (playerCount === 2) {
      const x1 = w * 0.34 + this.poseP1.moveX * spreadSpan;
      const x2 = w * 0.66 + this.poseP2.moveX * spreadSpan;
      this.drawCartoonMoko(x1, groundY, dancerScale, this.poseP1, 'blue', isFrozen, isCaught, nowSec);
      this.drawCartoonMoko(x2, groundY, dancerScale, this.poseP2, 'red', isFrozen, isCaught, nowSec);
    } else {
      const x1 = w * 0.5 + this.poseP1.moveX * spreadSpan;
      this.drawCartoonMoko(x1, groundY, dancerScale, this.poseP1, 'blue', isFrozen, isCaught, nowSec);
    }

    // 9. Floating Confetti, Stars & Musical Notes
    this.updateAndDrawParticles(w, h, dtSec, isFrozen);

    // 10. Subtle Frost / Red Caught Screen Vignette
    if (isCaught) {
      const alpha = 0.16 + 0.1 * Math.sin(nowSec * 24);
      ctx.fillStyle = `rgba(239, 68, 68, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    } else if (isFrozen) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(1, 'rgba(14, 165, 233, 0.28)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  private drawClubBackdrop(
    w: number,
    h: number,
    nowSec: number,
    isFrozen: boolean,
    isCaught: boolean,
  ): void {
    const { ctx } = this;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    if (isCaught) {
      bgGrad.addColorStop(0, '#450A0A');
      bgGrad.addColorStop(0.55, '#7F1D1D');
      bgGrad.addColorStop(1, '#3B0764');
    } else if (isFrozen) {
      bgGrad.addColorStop(0, '#082F49');
      bgGrad.addColorStop(0.55, '#075985');
      bgGrad.addColorStop(1, '#1E1B4B');
    } else {
      bgGrad.addColorStop(0, '#1A083E');
      bgGrad.addColorStop(0.45, '#3B0764');
      bgGrad.addColorStop(1, '#1E1B4B');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Center neon disco glow behind the dancers
    const glowR = Math.max(w, h) * (0.44 + this.beatPulse * 0.04);
    const centerGlow = ctx.createRadialGradient(w * 0.5, h * 0.42, 10, w * 0.5, h * 0.45, glowR);
    if (isFrozen) {
      centerGlow.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      centerGlow.addColorStop(0.55, 'rgba(14, 116, 144, 0.18)');
      centerGlow.addColorStop(1, 'rgba(30, 27, 75, 0)');
    } else {
      centerGlow.addColorStop(0, `rgba(236, 72, 153, ${(0.34 + this.beatPulse * 0.12).toFixed(3)})`);
      centerGlow.addColorStop(0.5, 'rgba(59, 130, 246, 0.22)');
      centerGlow.addColorStop(1, 'rgba(26, 8, 62, 0)');
    }
    ctx.fillStyle = centerGlow;
    ctx.fillRect(0, 0, w, h * 0.75);

    // Left & Right Neon Equalizer Club Panels
    const panelW = w * 0.16;
    const bars = 6;
    const barGap = 4;
    const barW = (panelW - barGap * (bars + 1)) / bars;
    const baseWallY = h * 0.61;

    for (let side = 0; side < 2; side++) {
      const startX = side === 0 ? w * 0.025 : w - w * 0.025 - panelW;
      // Glowing neon frame
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
      ctx.strokeStyle = isFrozen ? '#38BDF8' : side === 0 ? '#38BDF8' : '#EC4899';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(startX, h * 0.16, panelW, h * 0.44, 18);
      ctx.fill();
      ctx.stroke();

      // Animated frequency bars inside panel
      for (let i = 0; i < bars; i++) {
        const wave = isFrozen
          ? 0.22
          : 0.25 + 0.55 * Math.abs(Math.sin(nowSec * 5.4 + i * 0.8 + side * 1.4)) + this.beatPulse * 0.2;
        const barH = clamp(wave, 0.15, 0.92) * (h * 0.36);
        const bx = startX + barGap + i * (barW + barGap);
        const by = baseWallY - barH - h * 0.03;
        ctx.fillStyle = isFrozen
          ? '#7DD3FC'
          : i % 2 === 0
            ? side === 0
              ? '#38BDF8'
              : '#F472B6'
            : '#FACC15';
        ctx.beginPath();
        ctx.roundRect(bx, by, barW, barH, 4);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawSpotlights(
    w: number,
    h: number,
    nowSec: number,
    isFrozen: boolean,
    isCaught: boolean,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const beamSpecs = [
      { ox: w * 0.16, oy: 0, baseAng: 0.32, amp: 0.22, speed: 1.5, color: 'rgba(56, 189, 248, 0.18)' },
      { ox: w * 0.34, oy: 0, baseAng: 0.14, amp: 0.18, speed: -1.9, color: 'rgba(236, 72, 153, 0.16)' },
      { ox: w * 0.5, oy: h * 0.06, baseAng: 0, amp: 0.28, speed: 1.25, color: 'rgba(168, 85, 247, 0.17)' },
      { ox: w * 0.66, oy: 0, baseAng: -0.14, amp: 0.18, speed: 1.85, color: 'rgba(56, 189, 248, 0.16)' },
      { ox: w * 0.84, oy: 0, baseAng: -0.32, amp: 0.22, speed: -1.45, color: 'rgba(244, 114, 182, 0.18)' },
    ];

    const len = h * 1.1;
    const t = isFrozen ? this.danceClock : nowSec;

    for (let i = 0; i < beamSpecs.length; i++) {
      const b = beamSpecs[i];
      const ang = isFrozen
        ? b.baseAng * 0.55
        : b.baseAng + Math.sin(t * b.speed + i * 1.3) * b.amp;
      const dx = Math.sin(ang) * len;
      const dy = Math.cos(ang) * len;
      const spread = w * (0.09 + this.beatPulse * 0.015);

      const grad = ctx.createLinearGradient(b.ox, b.oy, b.ox + dx, b.oy + dy);
      const beamColor = isCaught
        ? 'rgba(239, 68, 68, 0.22)'
        : isFrozen
          ? 'rgba(125, 211, 252, 0.2)'
          : b.color;
      grad.addColorStop(0, beamColor);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(b.ox - 10, b.oy);
      ctx.lineTo(b.ox + 10, b.oy);
      ctx.lineTo(b.ox + dx + spread, b.oy + dy);
      ctx.lineTo(b.ox + dx - spread, b.oy + dy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawDiscoBall(
    w: number,
    h: number,
    nowSec: number,
    isFrozen: boolean,
    isCaught: boolean,
  ): void {
    const ctx = this.ctx;
    const cx = w * 0.36; // Perched neatly left-of-center just like the Moko Disco concept art!
    const radius = Math.min(w, h) * 0.11;
    const cy = radius * 0.62;

    // Hanging rod
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, cy - radius * 0.8);
    ctx.stroke();

    // Soft disco ball aura
    const aura = ctx.createRadialGradient(cx, cy, radius * 0.4, cx, cy, radius * 2.1);
    aura.addColorStop(
      0,
      isCaught
        ? 'rgba(248, 113, 113, 0.38)'
        : isFrozen
          ? 'rgba(125, 211, 252, 0.42)'
          : 'rgba(244, 114, 182, 0.35)',
    );
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Clip sphere body
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    const sphereGrad = ctx.createRadialGradient(
      cx - radius * 0.25,
      cy - radius * 0.25,
      radius * 0.1,
      cx,
      cy,
      radius,
    );
    sphereGrad.addColorStop(0, '#FFFFFF');
    sphereGrad.addColorStop(0.55, isFrozen ? '#7DD3FC' : '#C4B5FD');
    sphereGrad.addColorStop(1, '#312E81');
    ctx.fillStyle = sphereGrad;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

    // Rotating mirror mosaic rows
    const rotPhase = isFrozen ? this.danceClock * 0.9 : nowSec * 1.15;
    const rows = 9;
    const cols = 14;
    const tileH = (radius * 2) / rows;
    for (let r = 0; r < rows; r++) {
      const y = cy - radius + r * tileH;
      const latFactor = Math.cos(((r + 0.5) / rows - 0.5) * Math.PI * 0.9);
      const rowRadius = Math.max(4, radius * latFactor);
      for (let c = 0; c < cols; c++) {
        const u = ((c / cols + rotPhase * 0.12) % 1) * 2 - 1; // -1..1
        const tx = cx + u * rowRadius;
        const tw = (rowRadius * 2) / cols;
        const distNorm = Math.hypot((tx - cx) / radius, (y + tileH * 0.5 - cy) / radius);
        if (distNorm > 1.05) continue;

        const sparkle = Math.sin(r * 2.3 + c * 1.7 + rotPhase * 3.5);
        if (sparkle > 0.65) {
          ctx.fillStyle = '#FFFFFF';
        } else if (isFrozen) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#BAE6FD' : '#38BDF8';
        } else if (isCaught) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#FCA5A5' : '#EF4444';
        } else {
          ctx.fillStyle =
            (r + c) % 3 === 0 ? '#F472B6' : (r + c) % 3 === 1 ? '#60A5FA' : '#E0E7FF';
        }
        ctx.fillRect(tx - tw * 0.44, y + 1, tw * 0.88, tileH - 2);
      }
    }
    ctx.restore();

    // Cartoon outline & specular stars on the disco ball
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    const glint = 0.7 + 0.3 * Math.sin(nowSec * 6.5);
    this.drawFourPointStar(cx + radius * 0.62, cy + radius * 0.32, radius * 0.24 * glint, '#FFFFFF');
    this.drawFourPointStar(cx - radius * 0.48, cy + radius * 0.55, radius * 0.18 * glint, '#FACC15');
  }

  private drawFourPointStar(cx: number, cy: number, r: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.quadraticCurveTo(cx, cy, cx + r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy + r);
    ctx.quadraticCurveTo(cx, cy, cx - r, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy - r);
    ctx.fill();
    ctx.restore();
  }

  private drawDanceFloor(
    w: number,
    h: number,
    horizonY: number,
    beatStep: number,
    isFrozen: boolean,
    isCaught: boolean,
    nowSec: number,
  ): void {
    const ctx = this.ctx;
    const rows = 5;
    const cols = 10;
    const floorH = h - horizonY;

    // Dark floor base
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, horizonY, w, floorH);

    // Perspective row depths (nonlinear so tiles near viewer are taller)
    const rowY: number[] = [];
    const rowHalfW: number[] = [];
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const persp = Math.pow(t, 1.55);
      rowY.push(horizonY + persp * floorH * 1.05);
      rowHalfW.push(w * (0.46 + persp * 0.32));
    }

    for (let r = 0; r < rows; r++) {
      const yTop = rowY[r];
      const yBot = rowY[r + 1];
      const hwTop = rowHalfW[r];
      const hwBot = rowHalfW[r + 1];

      for (let c = 0; c < cols; c++) {
        const u0 = (c / cols) * 2 - 1;
        const u1 = ((c + 1) / cols) * 2 - 1;

        const xTL = w * 0.5 + u0 * hwTop;
        const xTR = w * 0.5 + u1 * hwTop;
        const xBR = w * 0.5 + u1 * hwBot;
        const xBL = w * 0.5 + u0 * hwBot;

        let color: string;
        if (isCaught) {
          color = (r + c + Math.floor(nowSec * 12)) % 2 === 0 ? '#EF4444' : '#7F1D1D';
        } else if (isFrozen) {
          color = (r + c) % 2 === 0 ? '#38BDF8' : '#0369A1';
        } else {
          const idx = (c * 3 + r * 2 + Math.floor(beatStep * 0.5)) % TILE_PALETTE.length;
          color = TILE_PALETTE[idx];
        }

        const wave = isFrozen
          ? 0.55
          : 0.62 + 0.38 * Math.sin(nowSec * 5.0 - r * 0.7 + c * 0.5) + this.beatPulse * 0.18;

        ctx.save();
        ctx.globalAlpha = clamp(wave, 0.35, 0.96);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(xTL, yTop);
        ctx.lineTo(xTR, yTop);
        ctx.lineTo(xBR, yBot);
        ctx.lineTo(xBL, yBot);
        ctx.closePath();
        ctx.fill();

        // Glossy top-inner tile sheen
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(xTL + (xTR - xTL) * 0.1, yTop + (yBot - yTop) * 0.08);
        ctx.lineTo(xTR - (xTR - xTL) * 0.1, yTop + (yBot - yTop) * 0.08);
        ctx.lineTo(xTR - (xTR - xTL) * 0.18, yTop + (yBot - yTop) * 0.36);
        ctx.lineTo(xTL + (xTR - xTL) * 0.18, yTop + (yBot - yTop) * 0.36);
        ctx.closePath();
        ctx.fill();

        // Crisp neon grid lines
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = isFrozen ? '#E0F2FE' : 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = Math.max(1.5, 1.5 + r * 0.45);
        ctx.beginPath();
        ctx.moveTo(xTL, yTop);
        ctx.lineTo(xTR, yTop);
        ctx.lineTo(xBR, yBot);
        ctx.lineTo(xBL, yBot);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Horizon neon rim line
    ctx.strokeStyle = isFrozen ? '#7DD3FC' : '#F472B6';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.stroke();
  }

  private drawCrowdSilhouettes(
    w: number,
    h: number,
    horizonY: number,
    isFrozen: boolean,
  ): void {
    const ctx = this.ctx;
    const t = this.danceClock;
    const count = 14;
    ctx.save();
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) / count;
      // Leave clean center window around main Moko dancer(s)
      if (u > 0.36 && u < 0.64) continue;
      const x = u * w;
      const bounce = isFrozen ? 0 : Math.abs(Math.sin(t * 4.5 + i * 0.9)) * h * 0.015;
      const wave = isFrozen ? 0.3 : Math.sin(t * 5.2 + i * 1.4);
      const figH = h * (0.12 + (i % 3) * 0.016);
      const baseY = horizonY + 4;

      ctx.fillStyle = i % 2 === 0 ? 'rgba(30, 27, 75, 0.86)' : 'rgba(49, 16, 104, 0.84)';
      // Torso
      ctx.beginPath();
      ctx.roundRect(x - figH * 0.2, baseY - figH * 0.72 - bounce, figH * 0.4, figH * 0.75, 10);
      ctx.fill();
      // Head
      ctx.beginPath();
      ctx.arc(x, baseY - figH * 0.85 - bounce, figH * 0.16, 0, Math.PI * 2);
      ctx.fill();
      // Raised cheering arms
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = Math.max(4, figH * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x - figH * 0.15, baseY - figH * 0.62 - bounce);
      ctx.lineTo(x - figH * 0.34, baseY - figH * (0.95 + wave * 0.12) - bounce);
      ctx.moveTo(x + figH * 0.15, baseY - figH * 0.62 - bounce);
      ctx.lineTo(x + figH * 0.34, baseY - figH * (0.95 - wave * 0.12) - bounce);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSpeakers(
    w: number,
    h: number,
    horizonY: number,
    isFrozen: boolean,
    isCaught: boolean,
  ): void {
    const ctx = this.ctx;
    const bump = isFrozen ? 0 : this.beatPulse * 0.07;
    const spkW = Math.min(w * 0.095, 110);
    const spkH = spkW * 1.42;

    for (let side = 0; side < 2; side++) {
      const cx = side === 0 ? w * 0.055 : w * 0.945;
      const cy = horizonY + spkH * 0.18;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1 + bump, 1 - bump * 0.4);

      // Cabinet
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = isCaught ? '#EF4444' : isFrozen ? '#7DD3FC' : '#38BDF8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(-spkW * 0.5, -spkH * 0.5, spkW, spkH, 14);
      ctx.fill();
      ctx.stroke();

      // Top tweeter & big bottom woofer
      const tweeterR = spkW * 0.18;
      const wooferR = spkW * (0.31 + bump * 0.6);

      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#60A5FA';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, -spkH * 0.24, tweeterR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = isFrozen ? '#7DD3FC' : '#EC4899';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, spkH * 0.16, wooferR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFrozen ? '#38BDF8' : '#FACC15';
      ctx.beginPath();
      ctx.arc(0, spkH * 0.16, wooferR * 0.38, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawBackupDancers(
    w: number,
    h: number,
    horizonY: number,
    isFrozen: boolean,
    isCaught: boolean,
  ): void {
    const t = this.danceClock * 4.8;
    const baseH = Math.min(w, h) * 0.34;
    const configs = [
      {
        x: w * 0.135,
        y: horizonY + h * 0.145,
        scale: baseH * 1.02,
        phase: 0.0,
        flip: 1,
        hair: '#5B2313',
        skin: '#F7C2A0',
        top: '#EC4899',
        bottom: '#3B82F6',
        shoes: '#FFFFFF',
        isGirl: true,
        jacket: false,
      },
      {
        x: w * 0.265,
        y: horizonY + h * 0.09,
        scale: baseH * 0.9,
        phase: 1.55,
        flip: 1,
        hair: '#1E1B4B',
        skin: '#F3BA94',
        top: '#10B981',
        bottom: '#1E293B',
        shoes: '#F8FAFC',
        isGirl: false,
        jacket: false,
      },
      {
        x: w * 0.735,
        y: horizonY + h * 0.095,
        scale: baseH * 0.94,
        phase: 2.3,
        flip: -1,
        hair: '#D97706',
        skin: '#FAD0B4',
        top: '#FACC15',
        bottom: '#2563EB',
        shoes: '#FFFFFF',
        isGirl: true,
        jacket: false,
      },
      {
        x: w * 0.87,
        y: horizonY + h * 0.145,
        scale: baseH * 1.0,
        phase: 0.75,
        flip: -1,
        hair: '#18181B',
        skin: '#F4BE9A',
        top: '#DC2626',
        bottom: '#1F2937',
        shoes: '#FFFFFF',
        isGirl: false,
        jacket: true,
      },
    ];

    for (const c of configs) {
      this.drawCartoonBackupDancer(c, t, isFrozen, isCaught);
    }
  }

  private drawCartoonBackupDancer(
    cfg: {
      x: number;
      y: number;
      scale: number;
      phase: number;
      flip: number;
      hair: string;
      skin: string;
      top: string;
      bottom: string;
      shoes: string;
      isGirl: boolean;
      jacket: boolean;
    },
    t: number,
    isFrozen: boolean,
    isCaught: boolean,
  ): void {
    const ctx = this.ctx;
    const s = cfg.scale;
    const beatHop = isFrozen ? 0 : Math.abs(Math.sin(t + cfg.phase)) * s * 0.045;
    const sway = Math.sin(t * 0.5 + cfg.phase) * 0.16;
    const armPump = Math.sin(t + cfg.phase) * 0.25;

    ctx.save();
    // Floor shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.beginPath();
    ctx.ellipse(cfg.x, cfg.y + 4, s * 0.22, s * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(cfg.x, cfg.y - beatHop);
    ctx.scale(cfg.flip, 1);

    const outline = isCaught ? '#FCA5A5' : '#0F172A';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Legs
    const hipY = -s * 0.42;
    const stride = Math.sin(t * 0.5 + cfg.phase) * s * 0.06;
    const drawLeg = (hx: number, fx: number, fy: number) => {
      ctx.strokeStyle = outline;
      ctx.lineWidth = s * 0.11;
      ctx.beginPath();
      ctx.moveTo(hx, hipY);
      ctx.lineTo((hx + fx) * 0.5 + s * 0.03, (hipY + fy) * 0.5);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      ctx.strokeStyle = cfg.isGirl && cfg.top === '#FACC15' ? cfg.skin : cfg.bottom;
      ctx.lineWidth = s * 0.082;
      ctx.beginPath();
      ctx.moveTo(hx, hipY);
      ctx.lineTo((hx + fx) * 0.5 + s * 0.03, (hipY + fy) * 0.5);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      // Sneaker
      ctx.fillStyle = cfg.shoes;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(fx + s * 0.02, fy, s * 0.065, s * 0.032, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };
    drawLeg(-s * 0.07, -s * 0.14 - stride, 0);
    drawLeg(s * 0.07, s * 0.15 + stride, -Math.max(0, Math.sin(t + cfg.phase)) * s * 0.04);

    // Girl denim shorts if summer outfit
    if (cfg.isGirl && cfg.top === '#FACC15') {
      ctx.fillStyle = cfg.bottom;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-s * 0.12, hipY - s * 0.06, s * 0.24, s * 0.15, 6);
      ctx.fill();
      ctx.stroke();
    }

    // Torso
    ctx.save();
    ctx.translate(0, hipY);
    ctx.rotate(sway);

    // Back raised arm (pointing to disco beat!)
    ctx.strokeStyle = outline;
    ctx.lineWidth = s * 0.082;
    ctx.beginPath();
    ctx.moveTo(-s * 0.11, -s * 0.27);
    ctx.lineTo(-s * 0.24, -s * (0.46 + armPump * 0.35));
    ctx.lineTo(-s * 0.18, -s * (0.64 + armPump * 0.45));
    ctx.stroke();
    ctx.strokeStyle = cfg.jacket ? cfg.top : cfg.skin;
    ctx.lineWidth = s * 0.056;
    ctx.stroke();

    // Torso top / jacket
    ctx.fillStyle = cfg.top;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(-s * 0.13, -s * 0.33, s * 0.26, cfg.isGirl ? s * 0.24 : s * 0.34, 10);
    ctx.fill();
    ctx.stroke();

    if (cfg.jacket) {
      // White inner tee stripe
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-s * 0.045, -s * 0.32, s * 0.09, s * 0.32);
    }

    // Front grooving arm
    ctx.strokeStyle = outline;
    ctx.lineWidth = s * 0.082;
    ctx.beginPath();
    ctx.moveTo(s * 0.11, -s * 0.27);
    ctx.lineTo(s * 0.22, -s * 0.12);
    ctx.lineTo(s * 0.28, -s * (0.24 - armPump * 0.2));
    ctx.stroke();
    ctx.strokeStyle = cfg.jacket ? '#FFFFFF' : cfg.skin;
    ctx.lineWidth = s * 0.056;
    ctx.stroke();

    // Head + Hair
    const headY = -s * 0.47;
    if (cfg.isGirl) {
      // Flowing cartoon hair behind head
      ctx.fillStyle = cfg.hair;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(-s * 0.03, headY + s * 0.06, s * 0.15, s * 0.19, sway * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Face
    ctx.fillStyle = cfg.skin;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, headY, s * 0.115, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hair bangs
    ctx.fillStyle = cfg.hair;
    ctx.beginPath();
    ctx.arc(0, headY - s * 0.03, s * 0.115, Math.PI, Math.PI * 2);
    ctx.fill();

    // Cheerful cartoon eyes & smile
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-s * 0.04, headY, s * 0.016, 0, Math.PI * 2);
    ctx.arc(s * 0.04, headY, s * 0.016, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#991B1B';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (isFrozen) {
      ctx.arc(0, headY + s * 0.05, s * 0.018, 0, Math.PI * 2);
    } else {
      ctx.arc(0, headY + s * 0.032, s * 0.042, 0.15, Math.PI - 0.15);
    }
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  private drawCartoonMoko(
    cx: number,
    groundY: number,
    scale: number,
    pose: SmoothedDancerPose,
    variant: 'blue' | 'red',
    isFrozen: boolean,
    isCaught: boolean,
    nowSec: number,
  ): void {
    const ctx = this.ctx;
    const isBlue = variant === 'blue';

    const bodyColor = isBlue ? '#0E5BFF' : '#F43F2C';
    const bodyLight = isBlue ? '#38BDF8' : '#FB923C';
    const outline = isCaught ? '#FEF08A' : isBlue ? '#002280' : '#7F1D1D';
    const shortsColor = isBlue ? '#1144CC' : '#DC2626';
    const shoeAccent = isBlue ? '#0E5BFF' : '#EA580C';

    const jumpPx = pose.jumpLift * scale * 0.48;
    const crouchPx = pose.crouch * scale * 0.24;
    const footY = groundY - jumpPx;
    const hipY = footY - scale * 0.34 + crouchPx;

    // 1. Dynamic Floor Shadow (shrinks on jump)
    ctx.save();
    const shScale = Math.max(0.5, 1 - pose.jumpLift * 0.45);
    ctx.fillStyle = 'rgba(10, 15, 45, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx, groundY + 6, scale * 0.38 * shScale, scale * 0.08 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 2. Articulated Cartoon Legs & Chunky Sneakers
    const drawMokoLeg = (side: -1 | 1) => {
      const hipAttachX = cx + side * scale * 0.11;
      const footX = cx + (side === -1 ? pose.lFootOffX : pose.rFootOffX) * scale;
      const lift = (side === -1 ? pose.lKneeLift : pose.rKneeLift) * scale * 0.22;
      const ankleY = footY - lift - scale * 0.05;
      const kneeX = (hipAttachX + footX) * 0.5 + side * scale * (0.06 + pose.crouch * 0.07);
      const kneeY = (hipY + ankleY) * 0.5 - pose.crouch * scale * 0.05;

      // Leg outline + blue/red calf
      ctx.strokeStyle = outline;
      ctx.lineWidth = scale * 0.12;
      ctx.beginPath();
      ctx.moveTo(hipAttachX, hipY);
      ctx.lineTo(kneeX, kneeY);
      ctx.lineTo(footX, ankleY);
      ctx.stroke();

      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = scale * 0.085;
      ctx.beginPath();
      ctx.moveTo(hipAttachX, hipY);
      ctx.lineTo(kneeX, kneeY);
      ctx.lineTo(footX, ankleY);
      ctx.stroke();

      // Chunky Disco Sneaker
      ctx.save();
      ctx.translate(footX + side * scale * 0.025, ankleY + scale * 0.025);
      // White outsole
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(-scale * 0.115, -scale * 0.02, scale * 0.23, scale * 0.075, 10);
      ctx.fill();
      ctx.stroke();

      // Colored upper shoe dome
      ctx.fillStyle = shoeAccent;
      ctx.beginPath();
      ctx.ellipse(0, -scale * 0.025, scale * 0.105, scale * 0.068, side * -0.1, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White sneaker tongue / laces highlight
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(-scale * 0.045, -scale * 0.07, scale * 0.09, scale * 0.035, 5);
      ctx.fill();
      ctx.restore();
    };

    drawMokoLeg(-1);
    drawMokoLeg(1);

    // 3. Upper Body Pivot (hip center)
    ctx.save();
    ctx.translate(cx, hipY);
    ctx.rotate(pose.torsoLean);

    // Striped Athletic Shorts
    ctx.fillStyle = shortsColor;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(-scale * 0.21, -scale * 0.09, scale * 0.42, scale * 0.19, 14);
    ctx.fill();
    ctx.stroke();

    // Double white side stripes on shorts!
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2.5, scale * 0.018);
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * scale * 0.175, -scale * 0.06);
      ctx.lineTo(sx * scale * 0.19, scale * 0.075);
      ctx.moveTo(sx * scale * 0.145, -scale * 0.06);
      ctx.lineTo(sx * scale * 0.16, scale * 0.075);
      ctx.stroke();
    }

    // White T-Shirt Torso
    const shirtTopY = -scale * 0.36;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(-scale * 0.22, shirtTopY, scale * 0.44, scale * 0.31, 18);
    ctx.fill();
    ctx.stroke();

    // Subtle cel shading under shirt hem
    ctx.fillStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.roundRect(-scale * 0.2, shirtTopY + scale * 0.22, scale * 0.4, scale * 0.07, 8);
    ctx.fill();

    // Golden Crown Emblem on Chest!
    this.drawCrownEmblem(0, shirtTopY + scale * 0.16, scale * 0.11);

    // 4. Articulated 1:1 Left & Right Arms + Cartoon Hands
    const drawMokoArm = (side: -1 | 1) => {
      const shX = side * scale * 0.21;
      const shY = shirtTopY + scale * 0.11;
      const ux = side === -1 ? pose.lUpperX : pose.rUpperX;
      const uy = side === -1 ? pose.lUpperY : pose.rUpperY;
      const fx = side === -1 ? pose.lForeX : pose.rForeX;
      const fy = side === -1 ? pose.lForeY : pose.rForeY;

      const upperLen = scale * 0.22;
      const foreLen = scale * 0.21;
      const elX = shX + ux * upperLen;
      const elY = shY + uy * upperLen;
      const wrX = elX + fx * foreLen;
      const wrY = elY + fy * foreLen;

      // Short white t-shirt sleeve cap
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(shX + ux * scale * 0.03, shY + uy * scale * 0.03, scale * 0.075, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Arm stroke (dark cartoon outline + bright body color fill)
      ctx.strokeStyle = outline;
      ctx.lineWidth = scale * 0.125;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(elX, elY);
      ctx.lineTo(wrX, wrY);
      ctx.stroke();

      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = scale * 0.088;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(elX, elY);
      ctx.lineTo(wrX, wrY);
      ctx.stroke();

      // Expressive Cartoon Hand (pointing/waving glove!)
      ctx.save();
      ctx.translate(wrX, wrY);
      const handAng = Math.atan2(fy, fx);
      ctx.rotate(handAng);

      ctx.fillStyle = bodyColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, scale * 0.068, scale * 0.056, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pointing finger along forearm vector when raised high!
      if (fy < -0.25) {
        ctx.beginPath();
        ctx.roundRect(scale * 0.02, -scale * 0.026, scale * 0.085, scale * 0.044, 10);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };

    drawMokoArm(-1);
    drawMokoArm(1);

    // 5. Iconic Cartoon Spiky / Cloud Moko Head
    ctx.save();
    ctx.translate(0, shirtTopY - scale * 0.22);
    ctx.rotate(pose.headTilt);

    const headR = scale * 0.34;
    ctx.fillStyle = bodyColor;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 4.5;

    if (isBlue) {
      // 8-spike cute spiky star-creature silhouette matching Moko Disco image!
      const spikeCount = 8;
      ctx.beginPath();
      for (let i = 0; i < spikeCount * 2; i++) {
        const ang = (i * Math.PI) / spikeCount - Math.PI / 2;
        const isTip = i % 2 === 0;
        const r = isTip ? headR * 1.24 : headR * 0.88;
        const px = Math.cos(ang) * r * (i === 0 ? 1.0 : 1.04);
        const py = Math.sin(ang) * r * 0.94;
        if (i === 0) ctx.moveTo(px, py);
        else {
          const prevAng = ((i - 1) * Math.PI) / spikeCount - Math.PI / 2;
          const midAng = (prevAng + ang) * 0.5;
          const midR = headR * 0.98;
          ctx.quadraticCurveTo(Math.cos(midAng) * midR, Math.sin(midAng) * midR, px, py);
        }
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Red Cloud Moko silhouette (8 puffy rounded cloud lobes!)
      ctx.beginPath();
      ctx.arc(0, 0, headR * 0.92, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * headR * 0.68, Math.sin(ang) * headR * 0.62, headR * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, headR * 0.86, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft glossy cel rim highlight on forehead
    ctx.fillStyle = bodyLight;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(-headR * 0.22, -headR * 0.35, headR * 0.45, headR * 0.22, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Big Expressive Cartoon Eyes
    const eyeSpread = headR * 0.36;
    const eyeY = -headR * 0.02;
    const eyeRx = headR * 0.26;
    const eyeRy = headR * 0.29 * (isFrozen ? 1.08 : 1 - this.blinkAmount * 0.85);

    for (const ex of [-eyeSpread, eyeSpread]) {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, eyeRx, Math.max(3, eyeRy), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (isCaught) {
        // Dizzy "X" eyes!
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 4;
        const xr = eyeRx * 0.45;
        ctx.beginPath();
        ctx.moveTo(ex - xr, eyeY - xr);
        ctx.lineTo(ex + xr, eyeY + xr);
        ctx.moveTo(ex + xr, eyeY - xr);
        ctx.lineTo(ex - xr, eyeY + xr);
        ctx.stroke();
      } else if (this.blinkAmount < 0.7) {
        const px = ex + pose.gazeX * eyeRx * 0.32;
        const py = eyeY + pose.gazeY * eyeRy * 0.28;
        const pupilR = isFrozen ? eyeRx * 0.42 : eyeRx * 0.56;
        ctx.fillStyle = '#090D16';
        ctx.beginPath();
        ctx.arc(px, py, pupilR, 0, Math.PI * 2);
        ctx.fill();

        // Twin glossy sparkle highlights in pupil
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(px - pupilR * 0.32, py - pupilR * 0.32, pupilR * 0.28, 0, Math.PI * 2);
        ctx.arc(px + pupilR * 0.25, py + pupilR * 0.28, pupilR * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Expressive Cartoon Mouth
    const mouthY = headR * 0.34;
    if (isCaught) {
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.ellipse(0, mouthY + 2, headR * 0.16, headR * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (isFrozen) {
      // Surprised tight statue mouth!
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, mouthY, headR * 0.09, headR * 0.11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Big joyful open smile + cute red tongue
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(-headR * 0.24, mouthY - headR * 0.04);
      ctx.quadraticCurveTo(0, mouthY + headR * 0.04, headR * 0.24, mouthY - headR * 0.04);
      ctx.quadraticCurveTo(headR * 0.22, mouthY + headR * 0.28, 0, mouthY + headR * 0.28);
      ctx.quadraticCurveTo(-headR * 0.22, mouthY + headR * 0.28, -headR * 0.24, mouthY - headR * 0.04);
      ctx.closePath();
      ctx.fill();

      // Tongue
      ctx.fillStyle = '#F43F5E';
      ctx.beginPath();
      ctx.ellipse(0, mouthY + headR * 0.19, headR * 0.14, headR * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glossy White Disco Sunglasses perched on forehead!
    this.drawForeheadSunglasses(headR, nowSec, isFrozen);

    ctx.restore(); // head
    ctx.restore(); // torso
    ctx.restore(); // character
  }

  private drawForeheadSunglasses(headR: number, nowSec: number, isFrozen: boolean): void {
    const ctx = this.ctx;
    const glassY = -headR * 0.56;
    const lensW = headR * 0.36;
    const lensH = headR * 0.22;
    const gap = headR * 0.06;

    ctx.save();
    // White chunky frame
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 3;

    // Bridge
    ctx.fillRect(-gap * 1.2, glassY - lensH * 0.25, gap * 2.4, lensH * 0.35);

    for (const sx of [-1, 1]) {
      const lx = sx === -1 ? -gap - lensW : gap;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(lx, glassY - lensH * 0.5, lensW, lensH, 8);
      ctx.fill();
      ctx.stroke();

      // Dark glossy lens
      ctx.fillStyle = '#1E1B4B';
      ctx.beginPath();
      ctx.roundRect(lx + 4, glassY - lensH * 0.5 + 4, lensW - 8, lensH - 8, 5);
      ctx.fill();

      // Diagonal disco reflection streak
      const sheen = isFrozen ? 0 : Math.sin(nowSec * 3.5) * 3;
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lx + 8 + sheen, glassY + lensH * 0.25);
      ctx.lineTo(lx + lensW * 0.55 + sheen, glassY - lensH * 0.25);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCrownEmblem(cx: number, cy: number, size: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-size * 0.72, size * 0.42);
    ctx.lineTo(-size * 0.85, -size * 0.35);
    ctx.lineTo(-size * 0.35, size * 0.05);
    ctx.lineTo(0, -size * 0.58);
    ctx.lineTo(size * 0.35, size * 0.05);
    ctx.lineTo(size * 0.85, -size * 0.35);
    ctx.lineTo(size * 0.72, size * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private updateAndDrawParticles(w: number, h: number, dtSec: number, isFrozen: boolean): void {
    const ctx = this.ctx;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!isFrozen) {
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.rot += p.vRot * dtSec;
        p.life += dtSec;
      }

      if (p.life >= p.maxLife || p.y < -0.05 || p.x < -0.05 || p.x > 1.05) {
        if (i < 24) {
          // Recycle ambient club particles cleanly
          p.x = Math.random();
          p.y = 0.78 + Math.random() * 0.15;
          p.vx = (Math.random() - 0.5) * 0.03;
          p.vy = -0.02 - Math.random() * 0.035;
          p.life = 0;
        } else {
          this.particles.splice(i, 1);
          continue;
        }
      }

      const px = p.x * w;
      const py = p.y * h;
      const fade = i >= 24 ? Math.max(0, 1 - p.life / p.maxLife) : 0.72;

      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(px, py);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;

      if (p.kind === 'orb') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'star') {
        this.drawCartoonStarPath(p.size * 0.62);
        ctx.fill();
      } else {
        // Music note glyph ♪
        ctx.font = `bold ${Math.round(p.size * 1.5)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('♪', 0, 0);
      }
      ctx.restore();
    }
  }

  private drawCartoonStarPath(r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : r * 0.46;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  public dispose(): void {
    this.particles = [];
  }
}
