import type { MiniSkeletonPoint } from '../../types/game';

export type MirrorPoseId =
  | 'star'
  | 'crouch'
  | 'left'
  | 'right'
  | 'tpose'
  | 'trex'
  | 'jump';

export interface MirrorWallSpec {
  id: MirrorPoseId;
  title: string;
  cue: string;
  keyHint: string;
  wallColor: string;
  wallShade: string;
}

export const MIRROR_WALL_SPECS: MirrorWallSpec[] = [
  {
    id: 'star',
    title: '¡ESTRELLA!',
    cue: 'Sube los dos brazos arriba',
    keyHint: 'W / ↑',
    wallColor: '#FACC15',
    wallShade: '#CA8A04',
  },
  {
    id: 'crouch',
    title: '¡TÚNEL BAJO!',
    cue: 'Agáchate bien bajito',
    keyHint: 'S / ↓',
    wallColor: '#38BDF8',
    wallShade: '#0284C7',
  },
  {
    id: 'left',
    title: '¡A LA IZQUIERDA!',
    cue: 'Muévete al lado izquierdo',
    keyHint: 'A / ←',
    wallColor: '#4ADE80',
    wallShade: '#16A34A',
  },
  {
    id: 'right',
    title: '¡A LA DERECHA!',
    cue: 'Muévete al lado derecho',
    keyHint: 'D / →',
    wallColor: '#FB923C',
    wallShade: '#EA580C',
  },
  {
    id: 'tpose',
    title: '¡AVIÓN EN CRUZ!',
    cue: 'Abre los brazos en horizontal',
    keyHint: 'F',
    wallColor: '#C084FC',
    wallShade: '#7E22CE',
  },
  {
    id: 'trex',
    title: '¡ESTATUA T-REX!',
    cue: 'Brazos recogidos y quieto',
    keyHint: 'E',
    wallColor: '#F472B6',
    wallShade: '#DB2777',
  },
  {
    id: 'jump',
    title: '¡SALTO ESTELAR!',
    cue: 'Salta por la ventana alta',
    keyHint: 'Espacio',
    wallColor: '#FBBF24',
    wallShade: '#D97706',
  },
];

export interface StageConfetti {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export function drawTheaterStageBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  flashStrength: number,
): void {
  // 1. Deep navy theater background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#070B18');
  bg.addColorStop(0.68, '#111B38');
  bg.addColorStop(1, '#1E293B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Overhead Golden Spotlight Beams
  const beamXs = [w * 0.25, w * 0.5, w * 0.75];
  for (let i = 0; i < beamXs.length; i++) {
    const sway = Math.sin(time * 1.1 + i * 1.8) * (w * 0.04);
    const bx = beamXs[i];
    const grad = ctx.createLinearGradient(bx, 0, bx + sway, h * 0.78);
    grad.addColorStop(0, 'rgba(253, 224, 71, 0.22)');
    grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - 16, 0);
    ctx.lineTo(bx + 16, 0);
    ctx.lineTo(bx + sway + w * 0.14, h * 0.78);
    ctx.lineTo(bx + sway - w * 0.14, h * 0.78);
    ctx.closePath();
    ctx.fill();
  }

  // 3. Stage Floor with Perspective Grid Lines
  const floorY = h * 0.68;
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, h);
  floorGrad.addColorStop(0, '#0F172A');
  floorGrad.addColorStop(0.4, '#1E1B4B');
  floorGrad.addColorStop(1, '#312E81');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, w, h - floorY);

  ctx.strokeStyle = 'rgba(96, 165, 250, 0.24)';
  ctx.lineWidth = 2;
  const horizonX = w * 0.5;
  for (let i = -5; i <= 5; i++) {
    ctx.beginPath();
    ctx.moveTo(horizonX + i * (w * 0.06), floorY);
    ctx.lineTo(horizonX + i * (w * 0.24), h);
    ctx.stroke();
  }
  for (let r = 1; r <= 4; r++) {
    const t = (r / 4) * (r / 4);
    const y = floorY + t * (h - floorY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Stage front light strip
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(0, floorY - 3, w, 4);

  // 4. Side Crimson Velvet Theater Curtains
  const curtainW = Math.max(44, w * 0.065);
  ctx.fillStyle = '#991B1B';
  ctx.fillRect(0, 0, curtainW, h);
  ctx.fillRect(w - curtainW, 0, curtainW, h);

  ctx.fillStyle = '#7F1D1D';
  ctx.fillRect(curtainW * 0.65, 0, curtainW * 0.35, h);
  ctx.fillRect(w - curtainW, 0, curtainW * 0.35, h);

  // Top marquee bulbs
  const bulbCount = 14;
  for (let i = 0; i < bulbCount; i++) {
    const bx = ((i + 0.5) / bulbCount) * w;
    const on = (i + Math.floor(time * 4)) % 2 === 0;
    ctx.fillStyle = on ? '#FEF08A' : '#CA8A04';
    ctx.beginPath();
    ctx.arc(bx, 10, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (flashStrength > 0.01) {
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.65, flashStrength)})`;
    ctx.fillRect(0, 0, w, h);
  }
}

function traceCutoutSilhouettePath(
  ctx: CanvasRenderingContext2D,
  pose: MirrorPoseId,
  cx: number,
  cy: number,
  u: number, // size unit relative to wall height
): void {
  const offsetX =
    pose === 'left' ? -u * 0.85 : pose === 'right' ? u * 0.85 : 0;
  const offsetY =
    pose === 'crouch' ? u * 0.28 : pose === 'jump' ? -u * 0.26 : 0;
  const px = cx + offsetX;
  const py = cy + offsetY;

  ctx.beginPath();
  if (pose === 'crouch') {
    // Wide low curved tunnel cutout
    ctx.roundRect(px - u * 0.52, py - u * 0.16, u * 1.04, u * 0.72, u * 0.34);
    ctx.closePath();
    return;
  }

  // Head circle
  ctx.arc(px, py - u * 0.44, u * 0.2, 0, Math.PI * 2);

  // Torso capsule
  const torsoH = pose === 'jump' ? u * 0.56 : u * 0.62;
  ctx.roundRect(px - u * 0.22, py - u * 0.24, u * 0.44, torsoH, u * 0.14);

  // Arms by pose
  if (pose === 'star' || pose === 'jump') {
    // Raised V-arms
    ctx.roundRect(px - u * 0.62, py - u * 0.62, u * 0.45, u * 0.17, u * 0.08);
    ctx.roundRect(px + u * 0.17, py - u * 0.62, u * 0.45, u * 0.17, u * 0.08);
  } else if (pose === 'tpose') {
    // Wide horizontal arms
    ctx.roundRect(px - u * 0.78, py - u * 0.2, u * 1.56, u * 0.18, u * 0.09);
  } else if (pose === 'trex') {
    // Short tucked dino arms
    ctx.roundRect(px - u * 0.38, py - u * 0.14, u * 0.76, u * 0.16, u * 0.08);
  } else {
    // Left / right standard doorway body arms slightly out
    ctx.roundRect(px - u * 0.44, py - u * 0.18, u * 0.88, u * 0.17, u * 0.08);
  }

  // Legs
  if (pose === 'star' || pose === 'jump') {
    ctx.roundRect(px - u * 0.32, py + u * 0.3, u * 0.2, u * 0.42, u * 0.09);
    ctx.roundRect(px + u * 0.12, py + u * 0.3, u * 0.2, u * 0.42, u * 0.09);
  } else {
    ctx.roundRect(px - u * 0.2, py + u * 0.3, u * 0.16, u * 0.44, u * 0.08);
    ctx.roundRect(px + u * 0.04, py + u * 0.3, u * 0.16, u * 0.44, u * 0.08);
  }
}

export function drawApproachingCardboardWall(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  spec: MirrorWallSpec,
  progress: number, // 0..1.05
  matched: boolean,
  isTwoPlayers: boolean,
  wobble: number,
): void {
  const scale = 0.24 + Math.min(1.06, progress) * 0.76;
  const wallW = w * 0.72 * scale;
  const wallH = h * 0.56 * scale;
  const cx = w * 0.5 + wobble;
  const floorContactY = h * (0.66 + Math.min(1.04, progress) * 0.23);
  const topY = floorContactY - wallH;

  ctx.save();
  // Soft shadow on floor under wall
  ctx.fillStyle = 'rgba(2, 6, 23, 0.5)';
  ctx.beginPath();
  ctx.ellipse(cx, floorContactY + 6 * scale, wallW * 0.48, 12 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // 3D Foam Wall Side Thickness
  const depth = 16 * scale;
  ctx.fillStyle = spec.wallShade;
  ctx.beginPath();
  ctx.roundRect(cx - wallW * 0.5 + depth, topY - depth * 0.4, wallW, wallH, 16 * scale);
  ctx.fill();

  // Main Front Foam Wall Body
  ctx.fillStyle = spec.wallColor;
  ctx.strokeStyle = matched ? '#22C55E' : '#FFFDF5';
  ctx.lineWidth = Math.max(2, (matched ? 6 : 4) * scale);
  ctx.beginPath();
  ctx.roundRect(cx - wallW * 0.5, topY, wallW, wallH, 16 * scale);
  ctx.fill();
  ctx.stroke();

  // Dark Stage Cutout Silhouette Window(s) inside the wall
  const drawSlot = (slotCx: number, slotScale: number) => {
    const u = wallH * 0.36 * slotScale;
    const slotCy = topY + wallH * 0.52;
    ctx.fillStyle = '#0B1228';
    traceCutoutSilhouettePath(ctx, spec.id, slotCx, slotCy, u);
    ctx.fill();

    ctx.strokeStyle = matched ? '#4ADE80' : '#FEF08A';
    ctx.lineWidth = Math.max(2, 4 * scale);
    ctx.stroke();
  };

  if (isTwoPlayers) {
    drawSlot(cx - wallW * 0.23, 0.88);
    drawSlot(cx + wallW * 0.23, 0.88);
  } else {
    drawSlot(cx, 1.0);
  }

  ctx.restore();
}

export function drawPlayerShadowAvatar(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  baseY: number,
  heightPx: number,
  pose: MirrorPoseId | 'idle',
  skeleton: MiniSkeletonPoint[] | null,
  outlineColor: string,
  matched: boolean,
): void {
  const glow = matched ? '#4ADE80' : outlineColor;

  if (skeleton && skeleton.length >= 11) {
    // Mirror real camera 11-point body silhouette!
    const nose = skeleton[0];
    const lSh = skeleton[1];
    const rSh = skeleton[2];
    const lEl = skeleton[3];
    const rEl = skeleton[4];
    const lWr = skeleton[5];
    const rWr = skeleton[6];
    const lHip = skeleton[7];
    const rHip = skeleton[8];
    const lKnee = skeleton[9];
    const rKnee = skeleton[10];

    const bodyCenter = (lHip.x + rHip.x) * 0.5;
    const shiftX = (0.5 - bodyCenter) * heightPx * 0.9; // mirrored horizontally
    const sx = (nx: number) => centerX + (0.5 - nx) * heightPx * 0.95 + shiftX * 0.25;
    const sy = (ny: number) => baseY - (0.95 - ny) * heightPx * 1.05;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawLimbs = (stroke: string, width: number) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.beginPath();
      // Torso triangle / spine
      ctx.moveTo(sx(lSh.x), sy(lSh.y));
      ctx.lineTo(sx(rSh.x), sy(rSh.y));
      ctx.lineTo(sx(rHip.x), sy(rHip.y));
      ctx.lineTo(sx(lHip.x), sy(lHip.y));
      ctx.closePath();

      // Left arm
      ctx.moveTo(sx(lSh.x), sy(lSh.y));
      ctx.lineTo(sx(lEl.x), sy(lEl.y));
      ctx.lineTo(sx(lWr.x), sy(lWr.y));

      // Right arm
      ctx.moveTo(sx(rSh.x), sy(rSh.y));
      ctx.lineTo(sx(rEl.x), sy(rEl.y));
      ctx.lineTo(sx(rWr.x), sy(rWr.y));

      // Left leg
      ctx.moveTo(sx(lHip.x), sy(lHip.y));
      ctx.lineTo(sx(lKnee.x), sy(lKnee.y));
      ctx.lineTo(sx(lKnee.x), Math.min(baseY, sy(lKnee.y) + heightPx * 0.22));

      // Right leg
      ctx.moveTo(sx(rHip.x), sy(rHip.y));
      ctx.lineTo(sx(rKnee.x), sy(rKnee.y));
      ctx.lineTo(sx(rKnee.x), Math.min(baseY, sy(rKnee.y) + heightPx * 0.22));
      ctx.stroke();
    };

    // Outer highlight glow + dark shadow body
    drawLimbs(glow, Math.max(16, heightPx * 0.14));
    drawLimbs('#0F172A', Math.max(11, heightPx * 0.1));

    // Shadow Head
    const hx = sx(nose.x);
    const hy = sy(nose.y);
    const hr = Math.max(14, heightPx * 0.12);
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = glow;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(hx, hy, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing playful shadow eyes
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(hx - hr * 0.34, hy - hr * 0.08, hr * 0.18, 0, Math.PI * 2);
    ctx.arc(hx + hr * 0.34, hy - hr * 0.08, hr * 0.18, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    return;
  }

  // Fallback stylized animated shadow puppet for keyboard / TV remote play
  const u = heightPx * 0.46;
  const poseToDraw: MirrorPoseId = pose === 'idle' ? 'left' : pose;
  const rawPx =
    pose === 'left'
      ? centerX - u * 0.85
      : pose === 'right'
        ? centerX + u * 0.85
        : centerX;
  const rawPy =
    pose === 'crouch'
      ? baseY - u * 0.45
      : pose === 'jump'
        ? baseY - u * 1.05
        : baseY - u * 0.72;

  ctx.save();
  ctx.fillStyle = '#0F172A';
  ctx.strokeStyle = glow;
  ctx.lineWidth = 5;

  if (pose === 'idle') {
    // Neutral standing puppet
    ctx.beginPath();
    ctx.arc(centerX, rawPy - u * 0.44, u * 0.2, 0, Math.PI * 2);
    ctx.roundRect(centerX - u * 0.21, rawPy - u * 0.24, u * 0.42, u * 0.58, u * 0.12);
    ctx.roundRect(centerX - u * 0.36, rawPy - u * 0.18, u * 0.14, u * 0.42, u * 0.07);
    ctx.roundRect(centerX + u * 0.22, rawPy - u * 0.18, u * 0.14, u * 0.42, u * 0.07);
    ctx.roundRect(centerX - u * 0.2, rawPy + u * 0.3, u * 0.16, u * 0.44, u * 0.08);
    ctx.roundRect(centerX + u * 0.04, rawPy + u * 0.3, u * 0.16, u * 0.44, u * 0.08);
    ctx.fill();
    ctx.stroke();
  } else {
    traceCutoutSilhouettePath(ctx, poseToDraw, centerX, baseY - u * 0.74, u);
    ctx.fill();
    ctx.stroke();
  }

  // Cute glowing eyes on head
  const headY =
    pose === 'crouch'
      ? rawPy - u * 0.08
      : (pose === 'idle' ? rawPy : baseY - u * 0.74 + (pose === 'jump' ? -u * 0.26 : 0)) - u * 0.44;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(rawPx - u * 0.07, headY, u * 0.036, 0, Math.PI * 2);
  ctx.arc(rawPx + u * 0.07, headY, u * 0.036, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawStageConfetti(
  ctx: CanvasRenderingContext2D,
  confetti: StageConfetti[],
): void {
  for (let i = 0; i < confetti.length; i++) {
    const c = confetti[i];
    if (c.life <= 0) continue;
    ctx.globalAlpha = Math.max(0, c.life / c.maxLife);
    ctx.fillStyle = c.color;
    ctx.fillRect(c.x - c.size * 0.5, c.y - c.size * 0.5, c.size, c.size * 0.7);
  }
  ctx.globalAlpha = 1;
}
