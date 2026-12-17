export type CompositorPhase =
  | 'READY'
  | 'INTRO_SHOWCASE'
  | 'INTRO_READY_Q'
  | 'COUNTDOWN'
  | 'PLAYING'
  | 'FINISHED';

export type CompositorAct =
  | 'TENT_RUN'
  | 'BOSS_PIE_BATTLE'
  | 'BOSS_EXPLODE'
  | 'CANNON_LOAD'
  | 'CANNON_FLY'
  | 'OUTDOOR_MENAGERIE'
  | 'TRAMPOLINE_LAUNCH'
  | 'SKY_TIGHTROPE'
  | 'ZIPLINE_FIREWORKS';

export type CompositorCue =
  | 'NONE'
  | 'JUMP'
  | 'DUCK'
  | 'LEFT'
  | 'RIGHT'
  | 'LOOK_BACK'
  | 'PIE_BATTLE'
  | 'CANNON_LOAD'
  | 'CANNON_FLY'
  | 'ANIMAL_GLANCE'
  | 'CAN_TOSS'
  | 'TRAMPOLINE'
  | 'SKY_TIGHTROPE'
  | 'ZIPLINE'
  | 'PODIUM';

export type CompositorFlashKind = 'none' | 'good' | 'bonk' | 'boom' | 'cream' | 'light';

export interface CircusHudSnapshot {
  phase: CompositorPhase;
  currentAct: CompositorAct;
  activeCue: CompositorCue;
  progressPct: number;
  bossHp: number;
  countdownNum: number;
  cannonCountdown: number | null;
  canBallsUsed: number;
  trampolineChargePct: number;
  trampolineJumps: number;
  balanceMeter: number;
  armsCrossOk: boolean;
  flashKind: CompositorFlashKind;
  specialBanner: string | null;
  introElapsedSec: number;
  timeSec: number;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawBlueHudHeadVector(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  width: number,
  height: number,
): void {
  // Exact 1:1 replica of BlueHudHead (viewBox="0 0 110 90") from CharacterAssets.tsx
  ctx.save();
  ctx.translate(cx - width * 0.5, cy - height * 0.5);
  const sx = width / 110;
  const sy = height / 90;
  ctx.scale(sx, sy);

  // Crisp drop-shadow-[0_3px_0_rgba(15,23,42,0.75)] matching the live HUD
  const dropOffsetPx = Math.max(2, height * 0.065);
  ctx.shadowColor = 'rgba(15, 23, 42, 0.75)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = dropOffsetPx;

  // Spiky blue star-body silhouette with crisp white stroke
  ctx.beginPath();
  ctx.moveTo(55, 6);
  ctx.lineTo(68, 24);
  ctx.lineTo(90, 18);
  ctx.lineTo(84, 42);
  ctx.lineTo(104, 56);
  ctx.lineTo(86, 72);
  ctx.lineTo(94, 86);
  ctx.lineTo(16, 86);
  ctx.lineTo(24, 72);
  ctx.lineTo(6, 56);
  ctx.lineTo(26, 42);
  ctx.lineTo(20, 18);
  ctx.lineTo(42, 24);
  ctx.closePath();
  ctx.fillStyle = '#0055FF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();

  // Disable drop-shadow for interior facial features
  ctx.shadowColor = 'transparent';
  ctx.shadowOffsetY = 0;

  // Big oval white eyes
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.ellipse(44, 48, 8.5, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(66, 48, 8.5, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Dark pupils
  ctx.fillStyle = '#0B132B';
  ctx.beginPath();
  ctx.arc(46, 49, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(64, 49, 5, 0, Math.PI * 2);
  ctx.fill();

  // Open happy mouth + red tongue
  ctx.fillStyle = '#0B132B';
  ctx.beginPath();
  ctx.moveTo(45, 66);
  ctx.quadraticCurveTo(55, 76, 65, 66);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.ellipse(55, 70, 5, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Two cute blue feet at bottom with crisp white outline & matching drop-shadow
  ctx.shadowColor = 'rgba(15, 23, 42, 0.75)';
  ctx.shadowOffsetY = dropOffsetPx;
  ctx.fillStyle = '#0055FF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.ellipse(26, 82, 10, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(84, 82, 10, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawBossHeartVector(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
): void {
  ctx.save();
  ctx.translate(cx - w * 0.5, cy - h * 0.5);
  ctx.scale(w / 64, h / 58);

  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;

  const grad = ctx.createLinearGradient(12, 0, 52, 58);
  grad.addColorStop(0, '#ff8fa3');
  grad.addColorStop(0.28, '#ff2e38');
  grad.addColorStop(0.72, '#dc0e19');
  grad.addColorStop(1, '#7f080e');

  ctx.beginPath();
  ctx.moveTo(32, 54);
  ctx.bezierCurveTo(30, 52, 4, 36, 4, 18);
  ctx.bezierCurveTo(4, 8.5, 11.5, 2, 20.5, 2);
  ctx.bezierCurveTo(26.2, 2, 30.2, 5.2, 32, 8.8);
  ctx.bezierCurveTo(33.8, 5.2, 37.8, 2, 43.5, 2);
  ctx.bezierCurveTo(52.5, 2, 60, 8.5, 60, 18);
  ctx.bezierCurveTo(60, 36, 34, 52, 32, 54);
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#7f080e';
  ctx.stroke();

  // Glossy specular highlights
  ctx.save();
  ctx.translate(17.5, 14.5);
  ctx.rotate((-28 * Math.PI) / 180);
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 6.2, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.arc(12, 21, 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawArrowIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT',
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (dir === 'DOWN') ctx.rotate(Math.PI);
  else if (dir === 'LEFT') ctx.rotate(-Math.PI * 0.5);
  else if (dir === 'RIGHT') ctx.rotate(Math.PI * 0.5);

  const half = size * 0.42;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(4, size * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Vertical shaft
  ctx.beginPath();
  ctx.moveTo(0, half);
  ctx.lineTo(0, -half);
  // Arrow head
  ctx.moveTo(-half * 0.72, -half * 0.2);
  ctx.lineTo(0, -half);
  ctx.lineTo(half * 0.72, -half * 0.2);
  ctx.stroke();

  ctx.restore();
}

/**
 * Full-resolution 2D Video Compositor for YouTube exports.
 * Captures the live Ultra-4K WebGL frame synchronously after each render pass
 * and draws every HUD icon, sign, progress bar, boss HP bar, intro logo, and
 * visual effect cleanly onto the recorded MediaStream canvas.
 */
export class CircusVideoCompositor {
  public readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private logoImg: HTMLImageElement | null = null;
  private leftCharImg: HTMLImageElement | null = null;
  private rightCharImg: HTMLImageElement | null = null;
  private assetsReadyPromise: Promise<void>;
  private smoothNeedlePct = 0;

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    // Ensure even dimensions for H.264/VP9/VP8 encoders (YouTube 1080p/1440p standard)
    const evenW = Math.max(2, Math.floor(width / 2) * 2);
    const evenH = Math.max(2, Math.floor(height / 2) * 2);
    this.canvas.width = evenW;
    this.canvas.height = evenH;

    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize 2D video compositor context.');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';

    this.assetsReadyPromise = Promise.all([
      loadImageSafe('/assets/moko/moko-logo.png'),
      loadImageSafe('/assets/moko/moko-left.png'),
      loadImageSafe('/assets/moko/moko-right.png'),
    ]).then(([logo, left, right]) => {
      this.logoImg = logo;
      this.leftCharImg = left;
      this.rightCharImg = right;
    });
  }

  public waitForAssets(): Promise<void> {
    return this.assetsReadyPromise;
  }

  public compositeFrame(webglCanvas: HTMLCanvasElement, state: CircusHudSnapshot): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    // Scale unit relative to 1920x1080 so every HUD element has exact cinema proportions
    const u = Math.min(w / 1920, h / 1080);

    // 1. Copy exact Ultra-4K WebGL rendered frame (with all textures, ACES & Bloom!)
    ctx.drawImage(webglCanvas, 0, 0, w, h);

    // 2. Radial speed lines
    const showSpeedLines =
      state.phase === 'INTRO_SHOWCASE' ||
      state.phase === 'INTRO_READY_Q' ||
      (state.phase === 'PLAYING' &&
        state.activeCue !== 'SKY_TIGHTROPE' &&
        state.activeCue !== 'PIE_BATTLE' &&
        state.activeCue !== 'PODIUM');
    if (showSpeedLines) {
      const opacity =
        state.phase === 'INTRO_SHOWCASE' || state.phase === 'INTRO_READY_Q'
          ? 0.45
          : state.activeCue === 'CANNON_FLY' ||
              state.activeCue === 'TRAMPOLINE' ||
              state.activeCue === 'ZIPLINE'
            ? 0.5
            : 0.22;
      this.drawSpeedLines(w, h, opacity);
    }

    // 3. Screen flash / cream splat / boom vignette
    if (state.flashKind !== 'none') {
      this.drawFlashVignette(w, h, state.flashKind);
    }

    // 4. Playing HUD layers
    if (state.phase === 'PLAYING') {
      this.drawTopProgressBar(w, u, state.progressPct);

      if (state.currentAct === 'BOSS_PIE_BATTLE') {
        this.drawBossHpBar(w, h, u, state.bossHp);
      }

      if (state.activeCue === 'SKY_TIGHTROPE') {
        this.drawTightropeHud(w, h, u, state.balanceMeter, state.armsCrossOk);
      }

      if (state.activeCue === 'ZIPLINE') {
        this.drawZiplineHud(w, u);
      }

      if (state.activeCue === 'CANNON_LOAD' && state.cannonCountdown !== null) {
        this.drawCannonCountdown(w, h, u, state.cannonCountdown);
      }

      if (state.activeCue === 'CAN_TOSS') {
        this.drawCanTossHud(w, h, u, state.canBallsUsed);
      }

      if (state.currentAct === 'TRAMPOLINE_LAUNCH' && state.trampolineChargePct < 100) {
        this.drawTrampolineHud(w, h, u, state.trampolineChargePct, state.timeSec);
      }

      if (
        state.activeCue === 'JUMP' ||
        state.activeCue === 'DUCK' ||
        state.activeCue === 'LEFT' ||
        state.activeCue === 'RIGHT'
      ) {
        this.drawDirectionalSign(w, u, state.activeCue);
      }
    }

    // 5. YouTube Intro Scene 1: MOKO Logo + Flanking Characters
    if (state.phase === 'INTRO_SHOWCASE') {
      this.drawIntroShowcase(w, h, state.introElapsedSec);
    }

    // 6. YouTube Intro Scene 2: "¿ESTÁS PREPARADO?!"
    if (state.phase === 'INTRO_READY_Q') {
      this.drawIntroReadyQuestion(w, h, u, state.introElapsedSec);
    }

    // 7. Countdown Overlay (3-2-1)
    if (state.phase === 'COUNTDOWN') {
      this.drawCountdownOverlay(w, h, u, state.countdownNum);
    }
  }

  private drawSpeedLines(w: number, h: number, opacity: number): void {
    const ctx = this.ctx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const outerR = Math.hypot(cx, cy) * 1.05;
    const innerR = Math.min(w, h) * 0.44;
    const rayCount = 28;

    ctx.save();
    ctx.globalAlpha = opacity;
    for (let i = 0; i < rayCount; i++) {
      const a0 = (i / rayCount) * Math.PI * 2;
      const a1 = a0 + 0.022;
      const grad = ctx.createLinearGradient(
        cx + Math.cos(a0) * innerR,
        cy + Math.sin(a0) * innerR,
        cx + Math.cos(a0) * outerR,
        cy + Math.sin(a0) * outerR,
      );
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.28)');
      grad.addColorStop(1, 'rgba(255,255,255,0.62)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a0) * innerR, cy + Math.sin(a0) * innerR);
      ctx.lineTo(cx + Math.cos(a0) * outerR, cy + Math.sin(a0) * outerR);
      ctx.lineTo(cx + Math.cos(a1) * outerR, cy + Math.sin(a1) * outerR);
      ctx.lineTo(cx + Math.cos(a1) * innerR, cy + Math.sin(a1) * innerR);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFlashVignette(w: number, h: number, kind: CompositorFlashKind): void {
    const ctx = this.ctx;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);

    ctx.save();
    if (kind === 'light') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.fillRect(0, 0, w, h);
    } else if (kind === 'boom') {
      ctx.fillStyle = 'rgba(252, 211, 77, 0.36)';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(cx, cy, maxR * 0.3, cx, cy, maxR);
      g.addColorStop(0, 'rgba(249, 115, 22, 0)');
      g.addColorStop(1, 'rgba(249, 115, 22, 0.85)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (kind === 'cream') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createRadialGradient(cx, cy, maxR * 0.35, cx, cy, maxR);
      g.addColorStop(0, 'rgba(255, 255, 255, 0)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.85)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (kind === 'bonk') {
      const g = ctx.createRadialGradient(cx, cy, maxR * 0.35, cx, cy, maxR);
      g.addColorStop(0, 'rgba(239, 68, 68, 0)');
      g.addColorStop(1, 'rgba(239, 68, 68, 0.78)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (kind === 'good') {
      const g = ctx.createRadialGradient(cx, cy, maxR * 0.45, cx, cy, maxR);
      g.addColorStop(0, 'rgba(250, 204, 21, 0)');
      g.addColorStop(1, 'rgba(250, 204, 21, 0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  private drawTopProgressBar(w: number, u: number, progressPct: number): void {
    const ctx = this.ctx;
    const pct = Math.max(0, Math.min(100, progressPct));
    const barW = Math.min(w - 110 * u, 1120 * u);
    const barH = 32 * u;
    const barX = (w - barW) * 0.5;
    const barY = 30 * u;
    const rad = barH * 0.5;

    ctx.save();

    // Outer dark track + blue border
    ctx.shadowColor = 'rgba(15, 23, 42, 0.55)';
    ctx.shadowBlur = 14 * u;
    ctx.shadowOffsetY = 4 * u;
    drawRoundedRect(ctx, barX, barY, barW, barH, rad);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Golden fill inside
    if (pct > 0.5) {
      const fillW = Math.max(barH, (barW * pct) / 100);
      const fillGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      fillGrad.addColorStop(0, '#fde047');
      fillGrad.addColorStop(0.5, '#fbbf24');
      fillGrad.addColorStop(1, '#fde047');
      ctx.save();
      drawRoundedRect(ctx, barX + 3 * u, barY + 3 * u, barW - 6 * u, barH - 6 * u, rad - 3 * u);
      ctx.clip();
      ctx.fillStyle = fillGrad;
      ctx.fillRect(barX, barY, fillW, barH);
      ctx.restore();
    }

    // Blue border stroke
    drawRoundedRect(ctx, barX, barY, barW, barH, rad);
    ctx.lineWidth = 4 * u;
    ctx.strokeStyle = '#2563eb';
    ctx.stroke();

    // Finish flag circle on right end
    const flagCx = barX + barW - 4 * u;
    const flagCy = barY + barH * 0.5;
    const flagR = 24 * u;
    ctx.beginPath();
    ctx.arc(flagCx, flagCy, flagR, 0, Math.PI * 2);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = '#fde047';
    ctx.stroke();

    // Flag icon inside circle
    ctx.strokeStyle = '#fde047';
    ctx.fillStyle = '#fde047';
    ctx.lineWidth = 2.8 * u;
    ctx.beginPath();
    ctx.moveTo(flagCx - 7 * u, flagCy + 10 * u);
    ctx.lineTo(flagCx - 7 * u, flagCy - 10 * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(flagCx - 7 * u, flagCy - 10 * u);
    ctx.lineTo(flagCx + 9 * u, flagCy - 5 * u);
    ctx.lineTo(flagCx - 7 * u, flagCy + 1 * u);
    ctx.closePath();
    ctx.fill();

    // Exact BlueHudHead marker moving along the progress bar (w-14 h-12 -> 110:90 ratio)
    const headX = barX + (barW * pct) / 100;
    const headY = barY + barH * 0.5;
    drawBlueHudHeadVector(ctx, headX, headY, 74 * u, 60.5 * u);

    ctx.restore();
  }

  private drawBossHpBar(w: number, h: number, u: number, bossHp: number): void {
    const ctx = this.ctx;
    const hp = Math.max(0, Math.min(100, bossHp));
    const barW = Math.min(w - 160 * u, 760 * u);
    const barH = 44 * u;
    const barX = (w - barW) * 0.5 + 14 * u;
    const barY = 92 * u;

    ctx.save();

    // Golden bevel frame
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 18 * u;
    ctx.shadowOffsetY = 6 * u;
    const goldGrad = ctx.createLinearGradient(0, barY, 0, barY + barH);
    goldGrad.addColorStop(0, '#fef08a');
    goldGrad.addColorStop(0.5, '#fbbf24');
    goldGrad.addColorStop(1, '#b45309');
    drawRoundedRect(ctx, barX, barY, barW, barH, barH * 0.5);
    ctx.fillStyle = goldGrad;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Recessed warm brown groove
    const pad = 5 * u;
    const innerX = barX + pad;
    const innerY = barY + pad;
    const innerW = barW - pad * 2;
    const innerH = barH - pad * 2;
    const grooveGrad = ctx.createLinearGradient(0, innerY, 0, innerY + innerH);
    grooveGrad.addColorStop(0, '#3d1504');
    grooveGrad.addColorStop(0.5, '#6b2608');
    grooveGrad.addColorStop(1, '#87340d');
    drawRoundedRect(ctx, innerX, innerY, innerW, innerH, innerH * 0.5);
    ctx.fillStyle = grooveGrad;
    ctx.fill();

    // Glossy emerald-green HP fill
    if (hp > 0) {
      const hpPad = 3 * u;
      const fillMaxW = innerW - hpPad * 2;
      const fillW = Math.max(innerH * 0.6, (fillMaxW * hp) / 100);
      const fillX = innerX + hpPad;
      const fillY = innerY + hpPad;
      const fillH = innerH - hpPad * 2;

      ctx.save();
      drawRoundedRect(ctx, fillX, fillY, fillMaxW, fillH, fillH * 0.5);
      ctx.clip();

      const hpGrad = ctx.createLinearGradient(0, fillY, 0, fillY + fillH);
      hpGrad.addColorStop(0, '#a7f3d0');
      hpGrad.addColorStop(0.16, '#34d399');
      hpGrad.addColorStop(0.46, '#16a34a');
      hpGrad.addColorStop(0.78, '#15803d');
      hpGrad.addColorStop(1, '#064e3b');
      drawRoundedRect(ctx, fillX, fillY, fillW, fillH, fillH * 0.5);
      ctx.fillStyle = hpGrad;
      ctx.fill();

      // Top glossy shine bar
      const shineGrad = ctx.createLinearGradient(0, fillY, 0, fillY + fillH * 0.42);
      shineGrad.addColorStop(0, 'rgba(255,255,255,0.75)');
      shineGrad.addColorStop(1, 'rgba(255,255,255,0.06)');
      drawRoundedRect(ctx, fillX + 6 * u, fillY + 2 * u, Math.max(8 * u, fillW - 12 * u), fillH * 0.36, fillH * 0.2);
      ctx.fillStyle = shineGrad;
      ctx.fill();
      ctx.restore();
    }

    // Overlapping glossy 3D red heart on the left
    drawBossHeartVector(ctx, barX + 4 * u, barY + barH * 0.5, 74 * u, 68 * u);

    // Bottom "¡LANZA TARTAS!" badge
    const pillW = 310 * u;
    const pillH = 62 * u;
    const pillX = (w - pillW) * 0.5;
    const pillY = h - 102 * u;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 18 * u;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 22 * u);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3.2 * u;
    ctx.strokeStyle = '#fde047';
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.font = `900 ${Math.round(30 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🥧 ¡LANZA TARTAS!', w * 0.5, pillY + pillH * 0.52);

    ctx.restore();
  }

  private drawDirectionalSign(
    w: number,
    u: number,
    cue: 'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT',
  ): void {
    const ctx = this.ctx;
    const label =
      cue === 'JUMP'
        ? '¡SALTA!'
        : cue === 'DUCK'
          ? '¡AGÁCHATE!'
          : cue === 'LEFT'
            ? '¡IZQUIERDA!'
            : '¡DERECHA!';

    const bg =
      cue === 'JUMP'
        ? 'rgba(8, 47, 73, 0.92)'
        : cue === 'DUCK'
          ? 'rgba(69, 26, 3, 0.92)'
          : 'rgba(59, 7, 100, 0.92)';
    const border =
      cue === 'JUMP' ? '#67e8f9' : cue === 'DUCK' ? '#fde047' : '#f0abfc';
    const textCol =
      cue === 'JUMP' ? '#67e8f9' : cue === 'DUCK' ? '#fde047' : '#f5d0fe';

    const cardW = (cue === 'DUCK' || cue === 'LEFT' ? 320 : 285) * u;
    const cardH = 148 * u;
    const cardX = (w - cardW) * 0.5;
    const cardY = 152 * u;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 24 * u;
    ctx.shadowOffsetY = 8 * u;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 24 * u);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 6 * u;
    ctx.strokeStyle = border;
    ctx.stroke();

    const dir = cue === 'JUMP' ? 'UP' : cue === 'DUCK' ? 'DOWN' : cue;
    drawArrowIcon(ctx, w * 0.5, cardY + 52 * u, 60 * u, dir, textCol);

    ctx.fillStyle = textCol;
    ctx.font = `900 ${Math.round(42 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 6 * u;
    ctx.fillText(label, w * 0.5, cardY + 114 * u);

    ctx.restore();
  }

  private drawCanTossHud(w: number, h: number, u: number, canBallsUsed: number): void {
    const ctx = this.ctx;
    const remaining = Math.max(0, 3 - canBallsUsed);
    const text = `🎯 ¡DISPARA A LOS BOTES! · ${remaining} / 3`;
    const pillW = 470 * u;
    const pillH = 62 * u;
    const pillX = (w - pillW) * 0.5;
    const pillY = h - 102 * u;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 18 * u;
    drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 22 * u);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.9)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3.2 * u;
    ctx.strokeStyle = '#fde047';
    ctx.stroke();

    ctx.fillStyle = '#fde047';
    ctx.font = `900 ${Math.round(28 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w * 0.5, pillY + pillH * 0.52);
    ctx.restore();
  }

  private drawCannonCountdown(w: number, h: number, u: number, num: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `900 ${Math.round(180 * u)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#991b1b';
    ctx.fillText(String(num), w * 0.5, h * 0.5 + 12 * u);
    ctx.fillStyle = '#fde047';
    ctx.fillText(String(num), w * 0.5, h * 0.5);
    ctx.restore();
  }

  private drawTrampolineHud(
    w: number,
    h: number,
    u: number,
    chargePct: number,
    timeSec: number,
  ): void {
    const ctx = this.ctx;
    this.smoothNeedlePct += (chargePct - this.smoothNeedlePct) * 0.25;
    const pct = Math.max(0, Math.min(100, this.smoothNeedlePct));

    const cx = w * 0.5;
    const gaugeW = 430 * u;
    const gaugeH = 258 * u;
    const gaugeBottomY = h - 42 * u;
    const gaugeCy = gaugeBottomY - 46 * u;
    const scale = gaugeW / 240;

    ctx.save();

    // Animated "¡SALTA!" banner + arrows above speedometer
    const bounceY = Math.sin(timeSec * 10) * 6 * u;
    const textY = gaugeBottomY - gaugeH - 42 * u + bounceY;

    drawArrowIcon(ctx, cx - 220 * u, textY, 54 * u, 'UP', '#fde047');
    drawArrowIcon(ctx, cx + 220 * u, textY, 54 * u, 'UP', '#fde047');

    ctx.save();
    ctx.translate(cx, textY);
    ctx.transform(1, 0, -0.14, 1, 0, 0);
    ctx.font = `900 ${Math.round(88 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    ctx.lineWidth = 16 * u;
    ctx.strokeStyle = '#7c2d12';
    ctx.strokeText('¡SALTA!', 0, 8 * u);
    ctx.strokeStyle = '#1e1b4b';
    ctx.strokeText('¡SALTA!', 0, 0);

    const saltaGrad = ctx.createLinearGradient(0, -40 * u, 0, 40 * u);
    saltaGrad.addColorStop(0, '#fffef0');
    saltaGrad.addColorStop(0.38, '#fde047');
    saltaGrad.addColorStop(1, '#f97316');
    ctx.fillStyle = saltaGrad;
    ctx.fillText('¡SALTA!', 0, 0);
    ctx.restore();

    // Swirling turbo smoke puffs behind speedometer
    for (let i = 0; i < 6; i++) {
      const phase = (timeSec * 0.9 + i * 0.37) % 1;
      const side = i % 2 === 0 ? -1 : 1;
      const px = cx + side * (115 + phase * 85) * u;
      const py = gaugeBottomY - (28 + phase * 110) * u;
      const pr = (26 + phase * 34) * u;
      const alpha = (1 - phase) * 0.65;
      const sg = ctx.createRadialGradient(px, py, 0, px, py, pr);
      if (pct >= 65) {
        sg.addColorStop(0, `rgba(254, 240, 138, ${alpha})`);
        sg.addColorStop(0.55, `rgba(251, 146, 60, ${alpha * 0.45})`);
        sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      } else {
        sg.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        sg.addColorStop(0.55, `rgba(226, 232, 240, ${alpha * 0.45})`);
        sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      }
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Semi-circular 6-segment color speedometer
    ctx.save();
    ctx.translate(cx, gaugeCy);
    ctx.scale(scale, scale);

    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;

    // White semi-circular backing
    ctx.beginPath();
    ctx.arc(0, 0, 108, Math.PI, 0, false);
    ctx.lineTo(108, 9);
    ctx.lineTo(-108, 9);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // 6 segmented wedges
    const segments = [
      { a0: -89, a1: -62.5, color: '#009a44' },
      { a0: -58.5, a1: -32.5, color: '#8cc63f' },
      { a0: -28.5, a1: -2.5, color: '#f7ea1f' },
      { a0: 2.5, a1: 28.5, color: '#f7941d' },
      { a0: 32.5, a1: 58.5, color: '#f15a24' },
      { a0: 62.5, a1: 89, color: '#ed1c24' },
    ];
    const activeIdx = Math.min(5, Math.floor((pct / 100) * 5.99));
    segments.forEach((seg, idx) => {
      const r0 = ((seg.a0 - 90) * Math.PI) / 180;
      const r1 = ((seg.a1 - 90) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(0, 0, 99, r0, r1, false);
      ctx.arc(0, 0, 63, r1, r0, true);
      ctx.closePath();
      ctx.fillStyle = seg.color;
      ctx.fill();
      if (idx === activeIdx && pct > 0) {
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    });

    // Grey hub & bottom bar
    ctx.beginPath();
    ctx.moveTo(-108, 0);
    ctx.lineTo(-42, 0);
    ctx.arc(0, 0, 42, Math.PI, 0, false);
    ctx.lineTo(108, 0);
    ctx.strokeStyle = '#bcbec0';
    ctx.lineWidth = 6.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 32, Math.PI, 0, false);
    ctx.closePath();
    ctx.fillStyle = '#bcbec0';
    ctx.fill();

    // Rotating black needle
    const needleRad = ((-76 + (pct / 100) * 152) * Math.PI) / 180;
    ctx.save();
    ctx.rotate(needleRad);
    ctx.fillStyle = '#1c2128';
    drawRoundedRect(ctx, -4.2, 6, 8.4, 16, 1.5);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3.6, -4);
    ctx.lineTo(0, -78);
    ctx.lineTo(3.6, -4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4.8;
    ctx.strokeStyle = '#1c2128';
    ctx.stroke();
    ctx.restore();

    ctx.restore();
    ctx.restore();
  }

  private drawTightropeHud(
    w: number,
    h: number,
    u: number,
    balanceMeter: number,
    armsCrossOk: boolean,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = armsCrossOk ? 0.92 : 0.78;
    const cx = w * 0.5;
    const topY = 92 * u;

    ctx.save();
    ctx.translate(cx - 230 * u, topY);
    const sc = (460 * u) / 260;
    ctx.scale(sc, sc);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Head
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(130, 20, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // T-pose torso & outstretched arms
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(130, 32);
    ctx.lineTo(130, 68);
    ctx.moveTo(56, 44);
    ctx.lineTo(204, 44);
    ctx.stroke();

    // Left & Right open hands
    for (const hx of [34, 226]) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(hx, 44, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Yellow outward arrows
    ctx.strokeStyle = 'rgba(253,224,71,0.92)';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(78, 34);
    ctx.lineTo(68, 44);
    ctx.lineTo(78, 54);
    ctx.moveTo(182, 34);
    ctx.lineTo(192, 44);
    ctx.lineTo(182, 54);
    ctx.stroke();
    ctx.restore();

    // Label
    ctx.globalAlpha = 0.94;
    ctx.font = `900 ${Math.round(42 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('BRAZOS EN CRUZ', cx, topY + 178 * u);
    ctx.shadowBlur = 0;

    // Bottom balance meter
    const barW = 500 * u;
    const barH = 22 * u;
    const barX = (w - barW) * 0.5;
    const barY = h - 78 * u;
    drawRoundedRect(ctx, barX, barY, barW, barH, barH * 0.5);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.stroke();

    // Safe emerald center zone
    ctx.fillStyle = 'rgba(16, 185, 129, 0.58)';
    ctx.fillRect(barX + barW * 0.3, barY + 2 * u, barW * 0.4, barH - 4 * u);

    // Marker dot
    const markerX = barX + barW * (0.5 + Math.max(-1, Math.min(1, balanceMeter)) * 0.46);
    ctx.beginPath();
    ctx.arc(markerX, barY + barH * 0.5, barH * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = '#020617';
    ctx.stroke();

    ctx.restore();
  }

  private drawZiplineHud(w: number, u: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = 0.86;
    const cx = w * 0.5;
    const topY = 92 * u;

    ctx.save();
    ctx.translate(cx - 190 * u, topY);
    const sc = (380 * u) / 200;
    ctx.scale(sc, sc);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Overhead bar
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(28, 20);
    ctx.lineTo(172, 20);
    ctx.stroke();

    // Two gripping hands
    for (const hx of [64, 136]) {
      ctx.lineWidth = 3;
      drawRoundedRect(ctx, hx - 11, 34, 22, 24, 8);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(hx - 6, 34);
      ctx.lineTo(hx - 6, 21);
      ctx.moveTo(hx, 34);
      ctx.lineTo(hx, 20);
      ctx.moveTo(hx + 6, 34);
      ctx.lineTo(hx + 6, 21);
      ctx.moveTo(hx, 58);
      ctx.lineTo(hx, 82);
      ctx.stroke();
    }

    // Yellow upward arrow
    ctx.strokeStyle = 'rgba(253,224,71,0.92)';
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.moveTo(92, 52);
    ctx.lineTo(100, 40);
    ctx.lineTo(108, 52);
    ctx.moveTo(100, 42);
    ctx.lineTo(100, 72);
    ctx.stroke();
    ctx.restore();

    ctx.font = `900 ${Math.round(42 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CÓGETE ARRIBA', cx, topY + 196 * u);
    ctx.restore();
  }

  private drawIntroShowcase(w: number, h: number, elapsedSec: number): void {
    const ctx = this.ctx;
    const pop = Math.min(1, elapsedSec / 0.45);
    const ease = 1 - Math.pow(1 - pop, 3);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.58)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 12;

    if (this.logoImg && this.logoImg.naturalWidth > 0) {
      const targetW = Math.min(w * 0.38, 660) * (0.75 + ease * 0.25);
      const targetH = targetW * (this.logoImg.naturalHeight / this.logoImg.naturalWidth);
      ctx.globalAlpha = ease;
      ctx.drawImage(this.logoImg, (w - targetW) * 0.5, 28 + (1 - ease) * -40, targetW, targetH);
    }

    if (this.leftCharImg && this.leftCharImg.naturalWidth > 0) {
      const targetH = Math.min(h * 0.52, 540);
      const targetW = targetH * (this.leftCharImg.naturalWidth / this.leftCharImg.naturalHeight);
      const slideX = 36 - (1 - ease) * 140;
      ctx.globalAlpha = ease;
      ctx.drawImage(this.leftCharImg, slideX, h - targetH, targetW, targetH);
    }

    if (this.rightCharImg && this.rightCharImg.naturalWidth > 0) {
      const targetH = Math.min(h * 0.44, 440);
      const targetW = targetH * (this.rightCharImg.naturalWidth / this.rightCharImg.naturalHeight);
      const slideX = w - targetW - 36 + (1 - ease) * 140;
      ctx.globalAlpha = ease;
      ctx.drawImage(this.rightCharImg, slideX, h - targetH, targetW, targetH);
    }

    ctx.restore();
  }

  private drawIntroReadyQuestion(w: number, h: number, u: number, elapsedSec: number): void {
    const ctx = this.ctx;
    const pop = Math.min(1, elapsedSec / 0.35);
    const sc = 0.8 + 0.2 * (1 - Math.pow(1 - pop, 3));

    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(sc, sc);
    ctx.transform(1, 0, -0.14, 1, 0, 0);
    ctx.font = `900 ${Math.round(112 * u)}px Fredoka, Outfit, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Cyan neon glow + hard slate drop shadow
    ctx.shadowColor = 'rgba(45, 212, 191, 0.95)';
    ctx.shadowBlur = 32 * u;
    ctx.fillStyle = '#0f172a';
    ctx.fillText('¿ESTÁS PREPARADO?!', 0, 8 * u);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('¿ESTÁS PREPARADO?!', 0, 0);
    ctx.restore();
  }

  private drawCountdownOverlay(w: number, h: number, u: number, countdownNum: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
    ctx.fillRect(0, 0, w, h);

    ctx.font = `900 ${Math.round(196 * u)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#b91c1c';
    ctx.fillText(String(countdownNum), w * 0.5, h * 0.47 + 12 * u);
    ctx.fillStyle = '#fde047';
    ctx.fillText(String(countdownNum), w * 0.5, h * 0.47);

    ctx.font = `800 ${Math.round(38 * u)}px Outfit, system-ui, sans-serif`;
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('¡El Gran Circo Loco está a punto de empezar!', w * 0.5, h * 0.61);
    ctx.restore();
  }

  public dispose(): void {
    this.canvas.width = 1;
    this.canvas.height = 1;
  }
}
