export interface PaperCanoeDrawParams {
  x: number;
  y: number;
  scale: number;
  tilt: number;
  paddleAngle: number;
  paddleSide: -1 | 1;
  isPlayerTwo: boolean;
  boostTimer: number;
  bonkTimer: number;
  time: number;
}

export interface RiverSplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
}

function drawPaperOffsetShape(
  ctx: CanvasRenderingContext2D,
  drawPath: () => void,
  fill: string,
  shadowColor = 'rgba(15, 23, 42, 0.22)',
  offsetY = 5,
  borderColor = '#FFFDF5',
  borderWidth = 3,
): void {
  ctx.save();
  ctx.translate(0, offsetY);
  ctx.fillStyle = shadowColor;
  ctx.beginPath();
  drawPath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = fill;
  ctx.beginPath();
  drawPath();
  ctx.fill();

  if (borderWidth > 0) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = borderWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

export function drawPaperCloud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  const traceCloud = () => {
    ctx.arc(-28, 8, 22, 0, Math.PI * 2);
    ctx.arc(0, -6, 30, 0, Math.PI * 2);
    ctx.arc(30, 6, 23, 0, Math.PI * 2);
    ctx.rect(-32, 4, 64, 24);
  };

  ctx.save();
  ctx.translate(0, 5);
  ctx.fillStyle = 'rgba(14, 116, 144, 0.16)';
  ctx.beginPath();
  traceCloud();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#FFFDF8';
  ctx.beginPath();
  traceCloud();
  ctx.fill();
  ctx.restore();
}

export function drawPaperBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scrollDist: number,
  time: number,
): void {
  // 1. Warm cardstock sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.44);
  skyGrad.addColorStop(0, '#7DD3FC');
  skyGrad.addColorStop(1, '#E0F2FE');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h * 0.44);

  // 2. Paper Sun with cut-out triangles
  const sunX = w * 0.84;
  const sunY = h * 0.14;
  const sunR = Math.min(w, h) * 0.068;
  ctx.save();
  ctx.translate(sunX, sunY);
  ctx.rotate(time * 0.15);
  ctx.fillStyle = '#FDE047';
  const rayCount = 10;
  for (let i = 0; i < rayCount; i++) {
    const a = (i / rayCount) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(-sunR * 0.24, -sunR * 1.12);
    ctx.lineTo(0, -sunR * 1.52);
    ctx.lineTo(sunR * 0.24, -sunR * 1.12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  drawPaperOffsetShape(
    ctx,
    () => ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2),
    '#FACC15',
    'rgba(180, 83, 9, 0.22)',
    4,
    '#FEF9C3',
    3,
  );

  // 3. Parallax Paper Clouds
  const cloudPeriod = w + 260;
  for (let i = 0; i < 4; i++) {
    const rawX = ((i * (cloudPeriod / 4) - scrollDist * 0.08) % cloudPeriod + cloudPeriod) % cloudPeriod;
    const cx = rawX - 130;
    const cy = h * (0.09 + (i % 2) * 0.065);
    drawPaperCloud(ctx, cx, cy, Math.min(w / 1100, 1.1) * (0.72 + (i % 3) * 0.12));
  }

  // 4. Distant Layered Teal Paper Hills
  const horizonY = h * 0.34;
  ctx.fillStyle = '#2DD4BF';
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  const seg1 = Math.max(180, w / 5);
  const off1 = -(scrollDist * 0.16) % seg1;
  for (let x = off1 - seg1; x <= w + seg1; x += seg1) {
    ctx.quadraticCurveTo(x + seg1 * 0.5, horizonY - h * 0.13, x + seg1, horizonY);
  }
  ctx.lineTo(w, horizonY + 20);
  ctx.lineTo(0, horizonY + 20);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#CCFBF1';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 5. Closer Emerald Cardstock Hills & Paper Palms
  const hillBaseY = h * 0.36;
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.moveTo(0, hillBaseY);
  const seg2 = Math.max(150, w / 6);
  const off2 = -(scrollDist * 0.34) % seg2;
  for (let x = off2 - seg2; x <= w + seg2; x += seg2) {
    ctx.quadraticCurveTo(x + seg2 * 0.5, hillBaseY - h * 0.085, x + seg2, hillBaseY);
  }
  ctx.lineTo(w, hillBaseY + 24);
  ctx.lineTo(0, hillBaseY + 24);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ECFCCB';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Paper Palm silhouettes along top bank
  const palmSpan = 260;
  const palmStart = -(scrollDist * 0.52) % palmSpan;
  for (let px = palmStart - palmSpan; px <= w + palmSpan; px += palmSpan) {
    const py = h * 0.355;
    ctx.save();
    ctx.translate(px + 90, py);
    // Trunk
    ctx.fillStyle = '#92400E';
    ctx.strokeStyle = '#FEF3C7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-6, -48, 12, 50, 4);
    ctx.fill();
    ctx.stroke();

    // Cut-out palm fronds
    ctx.fillStyle = '#15803D';
    for (let f = 0; f < 5; f++) {
      const ang = -Math.PI * 0.85 + f * 0.42;
      ctx.save();
      ctx.translate(0, -46);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.ellipse(22, 0, 24, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}

export function drawPaperRiverAndBanks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scrollDist: number,
  time: number,
  riverTopY: number,
  riverBottomY: number,
  isTwoPlayers: boolean,
): void {
  // Turquoise Paper River
  const riverGrad = ctx.createLinearGradient(0, riverTopY, 0, riverBottomY);
  riverGrad.addColorStop(0, '#06B6D4');
  riverGrad.addColorStop(0.5, '#0EA5E9');
  riverGrad.addColorStop(1, '#0284C7');
  ctx.fillStyle = riverGrad;
  ctx.fillRect(0, riverTopY, w, riverBottomY - riverTopY);

  // Scalloped paper wave strips across river
  const waveColors = ['rgba(255, 255, 255, 0.22)', 'rgba(186, 230, 253, 0.28)'];
  const rowCount = 4;
  for (let r = 0; r < rowCount; r++) {
    const ry = riverTopY + ((riverBottomY - riverTopY) * (r + 0.55)) / (rowCount + 0.2);
    const waveW = 84;
    const speedMult = 0.85 + r * 0.08;
    const offset = (-(scrollDist * speedMult) % waveW + waveW) % waveW;
    ctx.strokeStyle = waveColors[r % waveColors.length];
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let x = offset - waveW; x <= w + waveW; x += waveW) {
      const bob = Math.sin(time * 3 + r + x * 0.02) * 3;
      ctx.moveTo(x + 8, ry + bob);
      ctx.quadraticCurveTo(x + waveW * 0.5, ry - 8 + bob, x + waveW - 8, ry + bob);
    }
    ctx.stroke();
  }

  // Two-player dashed white lane buoy divider
  if (isTwoPlayers) {
    const midY = (riverTopY + riverBottomY) * 0.5;
    const dashSpan = 72;
    const dashOff = (-(scrollDist * 0.95) % dashSpan + dashSpan) % dashSpan;
    ctx.strokeStyle = 'rgba(255, 253, 245, 0.68)';
    ctx.lineWidth = 4;
    ctx.setLineDash([28, 44]);
    ctx.lineDashOffset = -dashOff;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(w, midY);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Top Shore Sand & Paper Grass Trim
  ctx.fillStyle = '#FDE68A';
  ctx.fillRect(0, riverTopY - 12, w, 16);
  ctx.strokeStyle = '#FFFBEB';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, riverTopY + 4);
  ctx.lineTo(w, riverTopY + 4);
  ctx.stroke();

  // Foreground Bottom Grass Cardstock Strip
  ctx.fillStyle = '#16A34A';
  ctx.fillRect(0, riverBottomY, w, h - riverBottomY);
  ctx.fillStyle = '#86EFAC';
  ctx.fillRect(0, riverBottomY, w, 6);
  ctx.strokeStyle = '#FFFDF5';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, riverBottomY);
  ctx.lineTo(w, riverBottomY);
  ctx.stroke();
}

export function drawPaperStarBuoy(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  time: number,
): void {
  const bob = Math.sin(time * 5 + x * 0.03) * 4;
  ctx.save();
  ctx.translate(x, y + bob);

  // Water ripple ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, radius * 0.55, radius * 0.95, radius * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.rotate(Math.sin(time * 2.6 + x * 0.01) * 0.14);

  const traceStar = () => {
    const spikes = 5;
    const outer = radius;
    const inner = radius * 0.48;
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 === 0 ? outer : inner;
      const sx = Math.cos(ang) * rad;
      const sy = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
  };

  drawPaperOffsetShape(
    ctx,
    traceStar,
    '#FACC15',
    'rgba(180, 83, 9, 0.34)',
    5,
    '#FFFDF5',
    3.5,
  );

  // Cute glossy eye dots on star
  ctx.fillStyle = '#78350F';
  ctx.beginPath();
  ctx.arc(-radius * 0.16, -radius * 0.04, radius * 0.09, 0, Math.PI * 2);
  ctx.arc(radius * 0.16, -radius * 0.04, radius * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawPaperTurboCurrent(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  time: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  const pulse = 0.72 + Math.sin(time * 8) * 0.2;
  ctx.fillStyle = `rgba(167, 243, 208, ${pulse * 0.42})`;
  ctx.strokeStyle = '#ECFDF5';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(-width * 0.5, -height * 0.5, width, height, height * 0.45);
  ctx.fill();
  ctx.stroke();

  // Three chevrons pointing right
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = -1; i <= 1; i++) {
    const cx = i * (width * 0.24) + ((time * 40) % 12) - 6;
    ctx.beginPath();
    ctx.moveTo(cx - 8, -height * 0.24);
    ctx.lineTo(cx + 6, 0);
    ctx.lineTo(cx - 8, height * 0.24);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPaperLogObstacle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  time: number,
): void {
  const bob = Math.cos(time * 4.2 + x * 0.02) * 3;
  ctx.save();
  ctx.translate(x, y + bob);

  // Caution orange ring around water log
  ctx.strokeStyle = 'rgba(249, 115, 22, 0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, radius * 0.42, radius * 1.15, radius * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();

  const w = radius * 1.9;
  const h = radius * 0.92;
  drawPaperOffsetShape(
    ctx,
    () => ctx.roundRect(-w * 0.5, -h * 0.5, w, h, h * 0.42),
    '#92400E',
    'rgba(15, 23, 42, 0.28)',
    5,
    '#FEF3C7',
    3,
  );

  // Bark cut-out stripes & end grain circle
  ctx.fillStyle = '#B45309';
  ctx.beginPath();
  ctx.arc(w * 0.34, 0, h * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FDE68A';
  ctx.beginPath();
  ctx.arc(w * 0.34, 0, h * 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Tiny paper leaf on log
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.ellipse(-w * 0.14, -h * 0.52, radius * 0.26, radius * 0.14, -0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawPaperCanoeAndMoko(
  ctx: CanvasRenderingContext2D,
  p: PaperCanoeDrawParams,
): void {
  const {
    x,
    y,
    scale,
    tilt,
    paddleAngle,
    paddleSide,
    isPlayerTwo,
    boostTimer,
    bonkTimer,
    time,
  } = p;

  const hullPrimary = isPlayerTwo ? '#EF4444' : '#0055FF';
  const hullStripe = isPlayerTwo ? '#FDE047' : '#38BDF8';
  const mokoBody = isPlayerTwo ? '#F87171' : '#2563EB';
  const capColor = isPlayerTwo ? '#1D4ED8' : '#EF4444';

  const shakeX = bonkTimer > 0 ? Math.sin(time * 48) * 6 : 0;
  const bobY = Math.sin(time * 5.2 + (isPlayerTwo ? 1.7 : 0)) * 3;

  ctx.save();
  ctx.translate(x + shakeX, y + bobY);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);

  // Wake V-foam behind canoe
  const wakeLen = boostTimer > 0 ? 96 : 62;
  ctx.strokeStyle = boostTimer > 0 ? 'rgba(253, 224, 71, 0.85)' : 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = boostTimer > 0 ? 5 : 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-48, -6);
  ctx.lineTo(-48 - wakeLen, -20);
  ctx.moveTo(-48, 8);
  ctx.lineTo(-48 - wakeLen, 22);
  ctx.stroke();

  // Moko Mascot inside canoe
  drawPaperOffsetShape(
    ctx,
    () => ctx.arc(0, -18, 23, 0, Math.PI * 2),
    mokoBody,
    'rgba(15, 23, 42, 0.25)',
    3,
    '#FFFDF5',
    3,
  );

  // Cute Cap
  ctx.fillStyle = capColor;
  ctx.beginPath();
  ctx.ellipse(2, -37, 17, 7, -0.08, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(4, -39, 18, 5);

  // Eyes & Big Smile
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(-4, -21, 5.5, 0, Math.PI * 2);
  ctx.arc(9, -21, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(-3, -21, 2.8, 0, Math.PI * 2);
  ctx.arc(10, -21, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(3, -12, 6, 0.15, Math.PI - 0.15);
  ctx.stroke();

  // Paper Canoe Hull
  drawPaperOffsetShape(
    ctx,
    () => {
      ctx.moveTo(-62, -4);
      ctx.quadraticCurveTo(0, -12, 66, -4);
      ctx.quadraticCurveTo(50, 22, 0, 24);
      ctx.quadraticCurveTo(-50, 22, -62, -4);
      ctx.closePath();
    },
    hullPrimary,
    'rgba(15, 23, 42, 0.30)',
    6,
    '#FFFDF5',
    3.5,
  );

  // Canoe Accent Stripe & Number Badge
  ctx.fillStyle = hullStripe;
  ctx.beginPath();
  ctx.roundRect(-38, 4, 76, 7, 3.5);
  ctx.fill();

  ctx.fillStyle = '#FFFDF5';
  ctx.beginPath();
  ctx.arc(24, 7, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isPlayerTwo ? '2' : '1', 24, 7.5);

  // Animated Wooden Paddle (alternates sweep)
  ctx.save();
  ctx.translate(4, -8);
  ctx.rotate(paddleAngle * paddleSide);
  ctx.strokeStyle = '#FFFBEB';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-12, -26);
  ctx.lineTo(14, 34);
  ctx.stroke();

  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-12, -26);
  ctx.lineTo(14, 34);
  ctx.stroke();

  // Paddle Blade
  ctx.fillStyle = '#F59E0B';
  ctx.strokeStyle = '#FFFBEB';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(16, 38, 8, 13, -0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

export function drawSplashParticles(
  ctx: CanvasRenderingContext2D,
  particles: RiverSplashParticle[],
): void {
  for (let i = 0; i < particles.length; i++) {
    const pt = particles[i];
    if (pt.life <= 0) continue;
    const alpha = Math.max(0, pt.life / pt.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r * (0.4 + alpha * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
