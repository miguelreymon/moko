import type { MotionAction } from '../../types/game';

export type DojoPose2DName = MotionAction | 'IDLE' | 'CELEBRATE';

export interface DojoRenderParams2D {
  playerCount: 1 | 2;
  holoPose: DojoPose2DName;
  p1Pose: DojoPose2DName;
  p2Pose: DojoPose2DName;
  p1RingFlash: number; // 0..1
  p2RingFlash: number; // 0..1
  nowMs: number;
  dtSec: number;
}

interface SakuraPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  size: number;
  color: string;
}

interface HitSparkle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  color: string;
  life: number;
  maxLife: number;
}

interface PoseTarget {
  offsetX: number;
  offsetY: number;
  torsoLean: number;
  lUpperAng: number; // radians from down (0 = straight down, -PI/2 = left out, PI = straight up)
  lForeAng: number;
  rUpperAng: number;
  rForeAng: number;
  lLegLift: number;
  rLegLift: number;
  lFootSpread: number;
  rFootSpread: number;
  crouch: number;
}

interface SmoothedPoseState {
  offsetX: number;
  offsetY: number;
  torsoLean: number;
  lUpperAng: number;
  lForeAng: number;
  rUpperAng: number;
  rForeAng: number;
  lLegLift: number;
  rLegLift: number;
  lFootSpread: number;
  rFootSpread: number;
  crouch: number;
  initialized: boolean;
}

const PETAL_COLORS = ['#F9A8D4', '#F472B6', '#FBCFE8', '#FDF2F8'];
const BURST_COLORS = ['#FACC15', '#4ADE80', '#38BDF8', '#FFFFFF', '#F472B6'];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createPoseState(): SmoothedPoseState {
  return {
    offsetX: 0,
    offsetY: 0,
    torsoLean: 0,
    lUpperAng: -0.45,
    lForeAng: -0.25,
    rUpperAng: 0.45,
    rForeAng: 0.25,
    lLegLift: 0,
    rLegLift: 0,
    lFootSpread: -0.2,
    rFootSpread: 0.2,
    crouch: 0,
    initialized: false,
  };
}

function computeTargetForPose(pose: DojoPose2DName, tSec: number, mirrorX: boolean): PoseTarget {
  const breath = Math.sin(tSec * 3.1) * 0.03;
  const s = mirrorX ? -1 : 1;

  switch (pose) {
    case 'PUNCH':
      return {
        offsetX: 0.04 * s,
        offsetY: 0,
        torsoLean: 0.14 * s,
        lUpperAng: -0.85 * s,
        lForeAng: -0.15 * s,
        rUpperAng: 1.48 * s,
        rForeAng: 1.55 * s,
        lLegLift: 0,
        rLegLift: 0,
        lFootSpread: -0.34,
        rFootSpread: 0.34,
        crouch: 0.35,
      };
    case 'HANDS_UP':
      return {
        offsetX: 0,
        offsetY: Math.abs(Math.sin(tSec * 4.5)) * 0.04,
        torsoLean: 0,
        lUpperAng: -2.65,
        lForeAng: -2.85,
        rUpperAng: 2.65,
        rForeAng: 2.85,
        lLegLift: 0,
        rLegLift: 0,
        lFootSpread: -0.22,
        rFootSpread: 0.22,
        crouch: 0,
      };
    case 'DUCK':
      return {
        offsetX: 0,
        offsetY: 0,
        torsoLean: 0.08 * s,
        lUpperAng: -1.1,
        lForeAng: -1.8,
        rUpperAng: 1.1,
        rForeAng: 1.8,
        lLegLift: 0,
        rLegLift: 0,
        lFootSpread: -0.38,
        rFootSpread: 0.38,
        crouch: 0.85,
      };
    case 'MOVE_LEFT':
      return {
        offsetX: -0.22,
        offsetY: 0.02,
        torsoLean: -0.24,
        lUpperAng: -1.7,
        lForeAng: -1.5,
        rUpperAng: 0.55,
        rForeAng: 0.9,
        lLegLift: 0.12,
        rLegLift: 0,
        lFootSpread: -0.36,
        rFootSpread: 0.14,
        crouch: 0.18,
      };
    case 'MOVE_RIGHT':
      return {
        offsetX: 0.22,
        offsetY: 0.02,
        torsoLean: 0.24,
        lUpperAng: -0.55,
        lForeAng: -0.9,
        rUpperAng: 1.7,
        rForeAng: 1.5,
        lLegLift: 0,
        rLegLift: 0.12,
        lFootSpread: -0.14,
        rFootSpread: 0.36,
        crouch: 0.18,
      };
    case 'JUMP': {
      const hop = 0.26 + Math.abs(Math.sin(tSec * 6.5)) * 0.14;
      return {
        offsetX: 0,
        offsetY: hop,
        torsoLean: 0,
        lUpperAng: -2.35,
        lForeAng: -2.6,
        rUpperAng: 2.35,
        rForeAng: 2.6,
        lLegLift: 0.38,
        rLegLift: 0.38,
        lFootSpread: -0.28,
        rFootSpread: 0.28,
        crouch: 0.15,
      };
    }
    case 'FREEZE':
      return {
        offsetX: 0,
        offsetY: 0.03,
        torsoLean: 0,
        lUpperAng: -1.55,
        lForeAng: -1.65,
        rUpperAng: 1.55,
        rForeAng: 1.65,
        lLegLift: 0,
        rLegLift: 0.55,
        lFootSpread: -0.05,
        rFootSpread: 0.24,
        crouch: 0,
      };
    case 'RUN_IN_PLACE': {
      const step = Math.sin(tSec * 11);
      return {
        offsetX: 0,
        offsetY: Math.abs(step) * 0.08,
        torsoLean: step * 0.08,
        lUpperAng: -0.8 + step * 0.75,
        lForeAng: -1.8 + step * 0.4,
        rUpperAng: 0.8 - step * 0.75,
        rForeAng: 1.8 - step * 0.4,
        lLegLift: Math.max(0, step) * 0.45,
        rLegLift: Math.max(0, -step) * 0.45,
        lFootSpread: -0.18,
        rFootSpread: 0.18,
        crouch: 0.1,
      };
    }
    case 'CELEBRATE': {
      const wave = Math.sin(tSec * 8);
      return {
        offsetX: 0,
        offsetY: Math.abs(wave) * 0.16,
        torsoLean: wave * 0.1,
        lUpperAng: -2.5 + wave * 0.25,
        lForeAng: -2.7 + wave * 0.3,
        rUpperAng: 2.5 - wave * 0.25,
        rForeAng: 2.7 - wave * 0.3,
        lLegLift: Math.max(0, wave) * 0.18,
        rLegLift: Math.max(0, -wave) * 0.18,
        lFootSpread: -0.24,
        rFootSpread: 0.24,
        crouch: 0,
      };
    }
    case 'IDLE':
    default:
      return {
        offsetX: 0,
        offsetY: breath * 0.4,
        torsoLean: breath * 0.4,
        lUpperAng: -0.58 + breath,
        lForeAng: -1.35,
        rUpperAng: 0.58 - breath,
        rForeAng: 1.35,
        lLegLift: 0,
        rLegLift: 0,
        lFootSpread: -0.22,
        rFootSpread: 0.22,
        crouch: 0.12,
      };
  }
}

export class PoseDojoScene2D {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 1280;
  private height = 720;
  private dpr = 1;

  private holoState: SmoothedPoseState = createPoseState();
  private p1State: SmoothedPoseState = createPoseState();
  private p2State: SmoothedPoseState = createPoseState();

  private petals: SakuraPetal[] = [];
  private bursts: HitSparkle[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;
    this.resize();
    this.seedPetals();
  }

  private seedPetals(): void {
    this.petals = [];
    for (let i = 0; i < 20; i++) {
      this.petals.push({
        x: Math.random(),
        y: Math.random() * 0.85,
        vx: 0.015 + Math.random() * 0.025,
        vy: 0.025 + Math.random() * 0.035,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 2.2,
        size: 5 + Math.random() * 6,
        color: PETAL_COLORS[i % PETAL_COLORS.length],
      });
    }
  }

  public spawnBurst(normX: number, normY: number): void {
    for (let i = 0; i < 16; i++) {
      const ang = (Math.PI * 2 * i) / 16 + Math.random() * 0.3;
      const spd = 0.09 + Math.random() * 0.2;
      this.bursts.push({
        x: normX,
        y: normY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.12,
        size: 8 + Math.random() * 9,
        rot: Math.random() * Math.PI * 2,
        color: BURST_COLORS[i % BURST_COLORS.length],
        life: 0,
        maxLife: 0.85 + Math.random() * 0.4,
      });
    }
    if (this.bursts.length > 60) {
      this.bursts.splice(0, this.bursts.length - 60);
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || window.innerWidth));
    const cssH = Math.max(220, Math.round(rect.height || window.innerHeight));
    const isTv =
      typeof navigator !== 'undefined' &&
      /Tizen|Web0S|SmartTV|SMART-TV|BRAVIA|AFT|CrKey/i.test(navigator.userAgent);
    this.dpr = Math.min(window.devicePixelRatio || 1, isTv ? 1.0 : 1.5);
    this.width = cssW;
    this.height = cssH;
    const tw = Math.round(cssW * this.dpr);
    const th = Math.round(cssH * this.dpr);
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
    }
  }

  private smoothPose(state: SmoothedPoseState, target: PoseTarget, dtSec: number): void {
    const k = state.initialized ? 1 - Math.exp(-15 * dtSec) : 1;
    state.initialized = true;
    state.offsetX += (target.offsetX - state.offsetX) * k;
    state.offsetY += (target.offsetY - state.offsetY) * k;
    state.torsoLean += (target.torsoLean - state.torsoLean) * k;
    state.lUpperAng += (target.lUpperAng - state.lUpperAng) * k;
    state.lForeAng += (target.lForeAng - state.lForeAng) * k;
    state.rUpperAng += (target.rUpperAng - state.rUpperAng) * k;
    state.rForeAng += (target.rForeAng - state.rForeAng) * k;
    state.lLegLift += (target.lLegLift - state.lLegLift) * k;
    state.rLegLift += (target.rLegLift - state.rLegLift) * k;
    state.lFootSpread += (target.lFootSpread - state.lFootSpread) * k;
    state.rFootSpread += (target.rFootSpread - state.rFootSpread) * k;
    state.crouch += (target.crouch - state.crouch) * k;
  }

  public render(params: DojoRenderParams2D): void {
    const { ctx, width: w, height: h } = this;
    const { playerCount, holoPose, p1Pose, p2Pose, p1RingFlash, p2RingFlash, nowMs, dtSec } = params;
    const nowSec = nowMs / 1000;

    this.smoothPose(this.holoState, computeTargetForPose(holoPose, nowSec, false), dtSec);
    this.smoothPose(this.p1State, computeTargetForPose(p1Pose, nowSec, false), dtSec);
    if (playerCount === 2) {
      this.smoothPose(this.p2State, computeTargetForPose(p2Pose, nowSec, true), dtSec);
    }

    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Drifting Sakura Petals behind characters
    this.updateAndDrawPetals(w, h, dtSec, nowSec);

    // 2. Center Glowing Blue Hologram Portal & Pose Silhouette
    const holoX = w * 0.5;
    const holoGroundY = h * 0.725;
    const holoScale = Math.min(w, h) * 0.28;
    this.drawHologramPortal(holoX, holoGroundY, holoScale, this.holoState, nowSec);

    // 3. Cartoon Karate Mascots on the golden wooden terrace floor
    const mokoScale = Math.min(w, h) * 0.31;
    const mokoY = h * 0.865;
    const p1X = playerCount === 2 ? w * 0.24 : w * 0.25;
    this.drawFloorRing(p1X, mokoY + 4, mokoScale * 0.45, p1RingFlash > 0 ? '#22C55E' : '#2563EB', p1RingFlash);
    this.drawCartoonKarateMoko(p1X, mokoY, mokoScale, this.p1State, 'blue', p1Pose);

    if (playerCount === 2) {
      const p2X = w * 0.76;
      this.drawFloorRing(p2X, mokoY + 4, mokoScale * 0.45, p2RingFlash > 0 ? '#22C55E' : '#F03A17', p2RingFlash);
      this.drawCartoonKarateMoko(p2X, mokoY, mokoScale, this.p2State, 'red', p2Pose);
    }

    // 4. Hit Sparkles & Stars
    this.updateAndDrawBursts(w, h, dtSec);

    ctx.restore();
  }

  private drawFloorRing(cx: number, cy: number, rx: number, color: string, flash: number): void {
    const ctx = this.ctx;
    const scale = 1 + Math.sin(flash * Math.PI * 2) * 0.08;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 6 + flash * 4;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * scale, rx * 0.22 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.84 * scale, rx * 0.18 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawHologramPortal(
    cx: number,
    groundY: number,
    scale: number,
    pose: SmoothedPoseState,
    nowSec: number,
  ): void {
    const ctx = this.ctx;
    const pulse = 1 + Math.sin(nowSec * 3.8) * 0.028;
    const ringR = scale * 0.62 * pulse;
    const centerY = groundY - scale * 0.56;

    ctx.save();
    // Hologram base platform glow
    const baseGlow = ctx.createRadialGradient(cx, groundY, 4, cx, groundY, ringR * 0.9);
    baseGlow.addColorStop(0, 'rgba(56, 189, 248, 0.75)');
    baseGlow.addColorStop(0.6, 'rgba(37, 99, 235, 0.35)');
    baseGlow.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = baseGlow;
    ctx.beginPath();
    ctx.ellipse(cx, groundY, ringR * 0.9, ringR * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    // Glowing cyan portal circle behind silhouette
    const portalGlow = ctx.createRadialGradient(cx, centerY, ringR * 0.2, cx, centerY, ringR * 1.15);
    portalGlow.addColorStop(0, 'rgba(125, 211, 252, 0.45)');
    portalGlow.addColorStop(0.7, 'rgba(37, 99, 235, 0.24)');
    portalGlow.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = portalGlow;
    ctx.beginPath();
    ctx.arc(cx, centerY, ringR * 1.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(224, 242, 254, 0.92)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, centerY, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(cx, centerY, ringR * 0.88, nowSec * 0.6, nowSec * 0.6 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Hologram Silhouette Figure demonstrating the pose
    const figX = cx + pose.offsetX * scale * 0.35;
    const footY = groundY - scale * 0.05 - pose.offsetY * scale * 0.42;
    const hipY = footY - scale * 0.33 + pose.crouch * scale * 0.22;

    ctx.fillStyle = 'rgba(37, 99, 235, 0.78)';
    ctx.strokeStyle = '#BAE6FD';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Legs
    for (const side of [-1, 1] as const) {
      const hx = figX + side * scale * 0.09;
      const fx = figX + (side === -1 ? pose.lFootSpread : pose.rFootSpread) * scale * 0.9;
      const fy = footY - (side === -1 ? pose.lLegLift : pose.rLegLift) * scale * 0.22;
      const kx = (hx + fx) * 0.5 + side * scale * 0.05;
      const ky = (hipY + fy) * 0.5 - pose.crouch * scale * 0.06;
      ctx.strokeStyle = '#BAE6FD';
      ctx.lineWidth = scale * 0.11;
      ctx.beginPath();
      ctx.moveTo(hx, hipY);
      ctx.lineTo(kx, ky);
      ctx.lineTo(fx, fy);
      ctx.stroke();

      ctx.strokeStyle = '#1D4ED8';
      ctx.lineWidth = scale * 0.085;
      ctx.stroke();
    }

    // Torso & Head
    ctx.save();
    ctx.translate(figX, hipY);
    ctx.rotate(pose.torsoLean);

    // Arms
    for (const side of [-1, 1] as const) {
      const shX = side * scale * 0.13;
      const shY = -scale * 0.27;
      const uAng = side === -1 ? pose.lUpperAng : pose.rUpperAng;
      const fAng = side === -1 ? pose.lForeAng : pose.rForeAng;
      const elX = shX + Math.sin(uAng) * scale * 0.18;
      const elY = shY + Math.cos(uAng) * scale * 0.18;
      const wrX = elX + Math.sin(fAng) * scale * 0.17;
      const wrY = elY + Math.cos(fAng) * scale * 0.17;

      ctx.strokeStyle = '#BAE6FD';
      ctx.lineWidth = scale * 0.1;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(elX, elY);
      ctx.lineTo(wrX, wrY);
      ctx.stroke();

      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = scale * 0.075;
      ctx.stroke();

      ctx.fillStyle = '#93C5FD';
      ctx.beginPath();
      ctx.arc(wrX, wrY, scale * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }

    // Torso capsule
    ctx.fillStyle = 'rgba(29, 78, 216, 0.88)';
    ctx.strokeStyle = '#BAE6FD';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-scale * 0.14, -scale * 0.32, scale * 0.28, scale * 0.34, 14);
    ctx.fill();
    ctx.stroke();

    // Head
    ctx.beginPath();
    ctx.arc(0, -scale * 0.48, scale * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  private drawCartoonKarateMoko(
    baseX: number,
    groundY: number,
    scale: number,
    pose: SmoothedPoseState,
    variant: 'blue' | 'red',
    activePose: DojoPose2DName,
  ): void {
    const ctx = this.ctx;
    const isBlue = variant === 'blue';
    const skinColor = isBlue ? '#0E5BFF' : '#F43F2C';
    const rimColor = isBlue ? '#60A5FA' : '#FB923C';
    const outline = isBlue ? '#002280' : '#7F1D1D';

    const cx = baseX + pose.offsetX * scale * 0.55;
    const jumpPx = pose.offsetY * scale * 0.55;
    const crouchPx = pose.crouch * scale * 0.2;
    const footY = groundY - jumpPx;
    const hipY = footY - scale * 0.28 + crouchPx;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Shadow on wooden planks
    const shScale = Math.max(0.5, 1 - pose.offsetY * 0.55);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, groundY + 4, scale * 0.34 * shScale, scale * 0.075 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Karate Gi Pants & Bare Cartoon Feet
    for (const side of [-1, 1] as const) {
      const hx = cx + side * scale * 0.1;
      const fx = cx + (side === -1 ? pose.lFootSpread : pose.rFootSpread) * scale;
      const fy = footY - (side === -1 ? pose.lLegLift : pose.rLegLift) * scale * 0.22 - scale * 0.03;
      const kx = (hx + fx) * 0.5 + side * scale * (0.07 + pose.crouch * 0.06);
      const ky = (hipY + fy) * 0.5 - pose.crouch * scale * 0.05;

      // White wide karate pant leg
      ctx.strokeStyle = outline;
      ctx.lineWidth = scale * 0.16;
      ctx.beginPath();
      ctx.moveTo(hx, hipY);
      ctx.lineTo(kx, ky);
      ctx.lineTo(fx, fy - scale * 0.02);
      ctx.stroke();

      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = scale * 0.125;
      ctx.stroke();

      // Blue/Red mascot foot
      ctx.fillStyle = skinColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(fx + side * scale * 0.025, fy + scale * 0.015, scale * 0.095, scale * 0.048, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Upper body pivot
    ctx.save();
    ctx.translate(cx, hipY);
    ctx.rotate(pose.torsoLean);

    // White Karate Gi Jacket
    const shirtTopY = -scale * 0.33;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(-scale * 0.21, shirtTopY, scale * 0.42, scale * 0.34, 16);
    ctx.fill();
    ctx.stroke();

    // V-neck lapel trim
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-scale * 0.11, shirtTopY + 3);
    ctx.lineTo(0, shirtTopY + scale * 0.16);
    ctx.lineTo(scale * 0.11, shirtTopY + 3);
    ctx.stroke();

    // Small golden crown crest on jacket chest
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.moveTo(scale * 0.05, shirtTopY + scale * 0.14);
    ctx.lineTo(scale * 0.04, shirtTopY + scale * 0.08);
    ctx.lineTo(scale * 0.08, shirtTopY + scale * 0.11);
    ctx.lineTo(scale * 0.11, shirtTopY + scale * 0.06);
    ctx.lineTo(scale * 0.14, shirtTopY + scale * 0.11);
    ctx.lineTo(scale * 0.17, shirtTopY + scale * 0.08);
    ctx.lineTo(scale * 0.16, shirtTopY + scale * 0.14);
    ctx.closePath();
    ctx.fill();

    // Black Karate Belt + Tie Tails
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-scale * 0.21, -scale * 0.06, scale * 0.42, scale * 0.065);
    ctx.beginPath();
    ctx.moveTo(-scale * 0.02, -scale * 0.01);
    ctx.lineTo(-scale * 0.1, scale * 0.12);
    ctx.lineTo(-scale * 0.03, scale * 0.13);
    ctx.lineTo(scale * 0.02, -scale * 0.01);
    ctx.lineTo(scale * 0.09, scale * 0.12);
    ctx.lineTo(scale * 0.02, scale * 0.13);
    ctx.closePath();
    ctx.fill();

    // Articulated Karate Arms & Hands
    for (const side of [-1, 1] as const) {
      const shX = side * scale * 0.2;
      const shY = shirtTopY + scale * 0.1;
      const uAng = side === -1 ? pose.lUpperAng : pose.rUpperAng;
      const fAng = side === -1 ? pose.lForeAng : pose.rForeAng;
      const elX = shX + Math.sin(uAng) * scale * 0.19;
      const elY = shY + Math.cos(uAng) * scale * 0.19;
      const wrX = elX + Math.sin(fAng) * scale * 0.18;
      const wrY = elY + Math.cos(fAng) * scale * 0.18;

      // White Gi sleeve upper arm
      ctx.strokeStyle = outline;
      ctx.lineWidth = scale * 0.14;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(elX, elY);
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = scale * 0.1;
      ctx.stroke();

      // Mascot forearm
      ctx.strokeStyle = outline;
      ctx.lineWidth = scale * 0.115;
      ctx.beginPath();
      ctx.moveTo(elX, elY);
      ctx.lineTo(wrX, wrY);
      ctx.stroke();

      ctx.strokeStyle = skinColor;
      ctx.lineWidth = scale * 0.08;
      ctx.stroke();

      // Fist / Karate Chop Hand
      ctx.fillStyle = skinColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(wrX, wrY, scale * 0.062, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Head (Blue Spiky or Red Cloud)
    ctx.save();
    ctx.translate(0, shirtTopY - scale * 0.23);
    const headR = scale * 0.33;
    ctx.fillStyle = skinColor;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 4;

    if (isBlue) {
      ctx.beginPath();
      for (let i = 0; i < 16; i++) {
        const ang = (i * Math.PI) / 8 - Math.PI / 2;
        const r = i % 2 === 0 ? headR * 1.24 : headR * 0.88;
        const px = Math.cos(ang) * r;
        const py = Math.sin(ang) * r * 0.94;
        if (i === 0) ctx.moveTo(px, py);
        else {
          const prevAng = ((i - 1) * Math.PI) / 8 - Math.PI / 2;
          const midAng = (prevAng + ang) * 0.5;
          ctx.quadraticCurveTo(Math.cos(midAng) * headR * 0.96, Math.sin(midAng) * headR * 0.94, px, py);
        }
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, headR * 0.92, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.arc(Math.cos(ang) * headR * 0.68, Math.sin(ang) * headR * 0.62, headR * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 0, headR * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle rim shine
    ctx.fillStyle = rimColor;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(-headR * 0.2, -headR * 0.38, headR * 0.42, headR * 0.18, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Expressive Cartoon Eyes
    const exOff = headR * 0.34;
    for (const ex of [-exOff, exOff]) {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = outline;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.ellipse(ex, -headR * 0.04, headR * 0.25, headR * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#090D16';
      ctx.beginPath();
      ctx.arc(ex + (isBlue ? 2 : -2), -headR * 0.03, headR * 0.145, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex - headR * 0.04, -headR * 0.09, headR * 0.048, 0, Math.PI * 2);
      ctx.fill();
    }

    // Determined / Happy Karate Shout Mouth
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    if (activePose === 'CELEBRATE' || activePose === 'HANDS_UP') {
      ctx.arc(0, headR * 0.28, headR * 0.19, 0, Math.PI);
    } else {
      ctx.ellipse(0, headR * 0.33, headR * 0.16, headR * 0.12, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    ctx.fillStyle = '#F43F5E';
    ctx.beginPath();
    ctx.ellipse(0, headR * 0.38, headR * 0.1, headR * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore(); // head
    ctx.restore(); // torso
    ctx.restore();
  }

  private updateAndDrawPetals(w: number, h: number, dtSec: number, nowSec: number): void {
    const ctx = this.ctx;
    for (const p of this.petals) {
      p.x += p.vx * dtSec + Math.sin(nowSec * 1.6 + p.rot) * 0.008 * dtSec;
      p.y += p.vy * dtSec;
      p.rot += p.vRot * dtSec;

      if (p.y > 0.92 || p.x > 1.05) {
        p.x = Math.random() * 0.9;
        p.y = -0.04;
      }

      ctx.save();
      ctx.translate(p.x * w, p.y * h);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private updateAndDrawBursts(w: number, h: number, dtSec: number): void {
    const ctx = this.ctx;
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.x += b.vx * dtSec;
      b.y += b.vy * dtSec;
      b.vy += 0.28 * dtSec;
      b.rot += 4 * dtSec;
      b.life += dtSec;

      if (b.life >= b.maxLife) {
        this.bursts.splice(i, 1);
        continue;
      }

      const alpha = clamp(1 - b.life / b.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(b.x * w, b.y * h);
      ctx.rotate(b.rot);
      ctx.fillStyle = b.color;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const ang = (k * Math.PI) / 5 - Math.PI / 2;
        const rad = k % 2 === 0 ? b.size : b.size * 0.45;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  public dispose(): void {
    this.petals = [];
    this.bursts = [];
  }
}
