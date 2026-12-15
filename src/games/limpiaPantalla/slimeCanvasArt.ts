export interface HiddenPrizeDef {
  id: 'dino' | 'treasure' | 'rocket' | 'unicorn' | 'trophy';
  title: string;
  emoji: string;
  subtitle: string;
}

export const HIDDEN_PRIZES: HiddenPrizeDef[] = [
  {
    id: 'dino',
    title: 'Dino Feliz de la Selva',
    emoji: '🦖',
    subtitle: '¡Has rescatado al dinosaurio tropical!',
  },
  {
    id: 'treasure',
    title: 'Cofre del Tesoro Mágico',
    emoji: '💎',
    subtitle: '¡Un botín lleno de gemas y monedas de oro!',
  },
  {
    id: 'rocket',
    title: 'Cohete Galáctico Moko',
    emoji: '🚀',
    subtitle: '¡Rumbo a las estrellas entre planetas!',
  },
  {
    id: 'unicorn',
    title: 'Unicornio Arcoíris',
    emoji: '🦄',
    subtitle: '¡Premio mágico sobre las nubes!',
  },
  {
    id: 'trophy',
    title: 'Copa de Campeones Moko',
    emoji: '🏆',
    subtitle: '¡Gran premio dorado de fiesta!',
  },
];

function drawCloud(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  ctx.arc(cx, cy, 24 * s, 0, Math.PI * 2);
  ctx.arc(cx - 22 * s, cy + 7 * s, 18 * s, 0, Math.PI * 2);
  ctx.arc(cx + 23 * s, cy + 7 * s, 19 * s, 0, Math.PI * 2);
  ctx.arc(cx - 9 * s, cy - 10 * s, 18 * s, 0, Math.PI * 2);
  ctx.arc(cx + 10 * s, cy - 8 * s, 16 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
  stroke?: string,
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.5, outerR * 0.14);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

function drawPalmTree(
  ctx: CanvasRenderingContext2D,
  baseX: number,
  baseY: number,
  scale: number,
  lean: number,
) {
  ctx.save();
  ctx.translate(baseX, baseY);
  ctx.scale(scale, scale);

  // Curved trunk
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.quadraticCurveTo(lean * 0.4 - 10, -90, lean - 7, -170);
  ctx.lineTo(lean + 7, -170);
  ctx.quadraticCurveTo(lean * 0.4 + 12, -90, 14, 0);
  ctx.closePath();
  ctx.fillStyle = '#B45309';
  ctx.fill();
  ctx.strokeStyle = '#78350F';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Coconuts
  ctx.fillStyle = '#78350F';
  ctx.beginPath();
  ctx.arc(lean - 7, -162, 9, 0, Math.PI * 2);
  ctx.arc(lean + 8, -162, 9, 0, Math.PI * 2);
  ctx.fill();

  // Palm fronds
  const frondAngles = [-2.5, -1.8, -0.9, -0.25, 0.35];
  for (const ang of frondAngles) {
    ctx.save();
    ctx.translate(lean, -170);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(45, -24, 92, 12);
    ctx.quadraticCurveTo(42, 6, 0, 0);
    ctx.fillStyle = '#22C55E';
    ctx.fill();
    ctx.strokeStyle = '#15803D';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

export function drawHiddenPrizeScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  prizeId: HiddenPrizeDef['id'],
  nowSec: number,
): void {
  const unit = Math.min(w, h) / 600;
  ctx.save();

  if (prizeId === 'dino') {
    // Sunny sky
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.78);
    sky.addColorStop(0, '#0EA5E9');
    sky.addColorStop(0.6, '#7DD3FC');
    sky.addColorStop(1, '#DCFCE7');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Sunbeams
    ctx.save();
    ctx.translate(w * 0.18, h * 0.18);
    ctx.rotate(nowSec * 0.08);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.2)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-40 * unit, -650 * unit);
      ctx.lineTo(40 * unit, -650 * unit);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Sun
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(w * 0.18, h * 0.18, 44 * unit, 0, Math.PI * 2);
    ctx.fill();

    // Clouds
    drawCloud(ctx, w * 0.36 + Math.sin(nowSec * 0.4) * 12 * unit, h * 0.19, unit * 1.15);
    drawCloud(ctx, w * 0.74 - Math.sin(nowSec * 0.35) * 14 * unit, h * 0.16, unit * 1.35);

    // Distant jungle hills
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.74);
    ctx.quadraticCurveTo(w * 0.25, h * 0.54, w * 0.55, h * 0.72);
    ctx.quadraticCurveTo(w * 0.8, h * 0.58, w, h * 0.7);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Palms
    drawPalmTree(ctx, w * 0.13, h * 0.85, unit * 1.35, -24);
    drawPalmTree(ctx, w * 0.87, h * 0.86, unit * 1.45, 22);

    // Meadow ground
    const ground = ctx.createLinearGradient(0, h * 0.7, 0, h);
    ground.addColorStop(0, '#22C55E');
    ground.addColorStop(1, '#15803D');
    ctx.fillStyle = ground;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);

    // Cute Cartoon Dino in Center
    const bob = Math.sin(nowSec * 2.6) * 6 * unit;
    ctx.save();
    ctx.translate(w * 0.5, h * 0.54 + bob);
    ctx.scale(unit * 1.15, unit * 1.15);

    // Shadow on ground
    ctx.fillStyle = 'rgba(20, 83, 45, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 145 - bob / (unit * 1.15), 95, 20, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tail
    ctx.beginPath();
    ctx.moveTo(42, 48);
    ctx.quadraticCurveTo(145, 28, 138, -28);
    ctx.quadraticCurveTo(118, -8, 92, 4);
    ctx.quadraticCurveTo(68, 12, 40, 12);
    ctx.closePath();
    ctx.fillStyle = '#4ADE80';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Spikes along back/tail
    const spikePts = [
      { x: 56, y: -42, r: -0.2 },
      { x: 76, y: -12, r: 0.1 },
      { x: 98, y: 2, r: 0.4 },
      { x: 122, y: -12, r: 0.2 },
    ];
    for (const sp of spikePts) {
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.r);
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(0, -18);
      ctx.lineTo(10, 0);
      ctx.closePath();
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.strokeStyle = '#14532D';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();
    }

    // Chubby Body
    ctx.beginPath();
    ctx.ellipse(6, 56, 68, 76, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#4ADE80';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Cream Belly
    ctx.beginPath();
    ctx.ellipse(-10, 62, 44, 56, -0.08, 0, Math.PI * 2);
    ctx.fillStyle = '#FEF08A';
    ctx.fill();

    // Belly stripes
    ctx.strokeStyle = '#CA8A04';
    ctx.lineWidth = 3;
    for (const sy of [34, 56, 78]) {
      ctx.beginPath();
      ctx.moveTo(-38, sy);
      ctx.quadraticCurveTo(-10, sy + 6, 18, sy);
      ctx.stroke();
    }

    // Legs
    for (const lx of [-28, 30]) {
      ctx.beginPath();
      ctx.roundRect(lx - 18, 108, 36, 36, 14);
      ctx.fillStyle = '#22C55E';
      ctx.fill();
      ctx.strokeStyle = '#14532D';
      ctx.lineWidth = 4.5;
      ctx.stroke();
    }

    // Little waving arms
    ctx.save();
    ctx.translate(-52, 26);
    ctx.rotate(Math.sin(nowSec * 5) * 0.22 - 0.3);
    ctx.beginPath();
    ctx.roundRect(-24, -10, 34, 20, 10);
    ctx.fillStyle = '#4ADE80';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    // Big Cute Dino Head
    ctx.beginPath();
    ctx.ellipse(-14, -46, 74, 58, -0.08, 0, Math.PI * 2);
    ctx.fillStyle = '#4ADE80';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Snout
    ctx.beginPath();
    ctx.ellipse(-64, -36, 42, 34, -0.08, 0, Math.PI * 2);
    ctx.fillStyle = '#4ADE80';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Cover seam inside head
    ctx.beginPath();
    ctx.ellipse(-28, -42, 54, 46, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#4ADE80';
    ctx.fill();

    // Cute nostrils
    ctx.fillStyle = '#14532D';
    ctx.beginPath();
    ctx.arc(-84, -48, 3.5, 0, Math.PI * 2);
    ctx.arc(-70, -50, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Big Happy Mouth
    ctx.beginPath();
    ctx.moveTo(-95, -24);
    ctx.quadraticCurveTo(-55, 16, -24, -14);
    ctx.quadraticCurveTo(-60, -18, -95, -24);
    ctx.fillStyle = '#E11D48';
    ctx.fill();
    ctx.strokeStyle = '#14532D';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Little white cartoon teeth
    ctx.fillStyle = '#FFFFFF';
    for (const tx of [-78, -62, -46]) {
      ctx.beginPath();
      ctx.moveTo(tx - 5, -22);
      ctx.lineTo(tx, -12);
      ctx.lineTo(tx + 5, -21);
      ctx.closePath();
      ctx.fill();
    }

    // Big Sparkly Eyes
    for (const ex of [-44, -4]) {
      const er = ex === -44 ? 17 : 20;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(ex, -64, er, er * 1.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#14532D';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.fillStyle = '#78350F';
      ctx.beginPath();
      ctx.arc(ex - 2, -62, er * 0.56, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(ex - 2, -62, er * 0.34, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex - 6, -68, er * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }

    // Rosy cheek
    ctx.fillStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-18, -32, 12, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  } else if (prizeId === 'treasure') {
    // Tropical treasure beach
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.68);
    sky.addColorStop(0, '#0284C7');
    sky.addColorStop(1, '#7DD3FC');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Ocean band
    ctx.fillStyle = '#0EA5E9';
    ctx.fillRect(0, h * 0.56, w, h * 0.16);

    // Golden sand island
    const sand = ctx.createLinearGradient(0, h * 0.66, 0, h);
    sand.addColorStop(0, '#FDE68A');
    sand.addColorStop(1, '#F59E0B');
    ctx.fillStyle = sand;
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.92, w * 0.68, h * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    drawCloud(ctx, w * 0.22, h * 0.18, unit * 1.2);
    drawCloud(ctx, w * 0.78, h * 0.22, unit * 1.1);

    // Golden glow behind chest
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.54, 20 * unit, w * 0.5, h * 0.54, 240 * unit);
    glow.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
    glow.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.6 + Math.sin(nowSec * 2.2) * 4 * unit);
    ctx.scale(unit * 1.15, unit * 1.15);

    // Chest open lid
    ctx.beginPath();
    ctx.roundRect(-115, -125, 230, 88, [46, 46, 12, 12]);
    ctx.fillStyle = '#92400E';
    ctx.fill();
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Gold bands on lid
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-95, -124, 22, 86);
    ctx.fillRect(73, -124, 22, 86);

    // Pile of gold coins & sparkling gems inside
    for (let i = 0; i < 16; i++) {
      const cx = -85 + (i % 8) * 24 + (i > 7 ? 10 : 0);
      const cy = -44 - Math.floor(i / 8) * 16 + Math.sin(i * 1.9) * 4;
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Diamonds & rubies
    drawStar(ctx, -45, -70, 22, 10, '#38BDF8', '#0284C7');
    drawStar(ctx, 42, -68, 22, 10, '#F43F5E', '#9F1239');
    drawStar(ctx, 0, -86, 26, 12, '#A855F7', '#581C87');

    // Chest base box
    ctx.beginPath();
    ctx.roundRect(-122, -40, 244, 125, 18);
    ctx.fillStyle = '#B45309';
    ctx.fill();
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Gold trim & lock
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(-120, -40, 240, 20);
    ctx.fillRect(-95, -40, 22, 124);
    ctx.fillRect(73, -40, 22, 124);
    ctx.beginPath();
    ctx.roundRect(-22, -32, 44, 50, 10);
    ctx.fillStyle = '#FDE047';
    ctx.fill();
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.restore();

    // Floating sparkles
    for (let i = 0; i < 6; i++) {
      const a = nowSec * 1.2 + i * 1.05;
      const sx = w * 0.5 + Math.cos(a) * 175 * unit;
      const sy = h * 0.45 + Math.sin(a * 1.3) * 85 * unit;
      drawStar(ctx, sx, sy, 14 * unit, 5 * unit, '#FEF08A');
    }
  } else if (prizeId === 'rocket') {
    // Deep cartoon space
    const space = ctx.createLinearGradient(0, 0, w, h);
    space.addColorStop(0, '#1E1B4B');
    space.addColorStop(0.5, '#312E81');
    space.addColorStop(1, '#4C1D95');
    ctx.fillStyle = space;
    ctx.fillRect(0, 0, w, h);

    // Twinkling stars
    for (let i = 0; i < 28; i++) {
      const sx = ((i * 197) % 100) * 0.01 * w;
      const sy = ((i * 131) % 100) * 0.01 * h;
      const pulse = 0.65 + 0.35 * Math.sin(nowSec * 3 + i);
      drawStar(ctx, sx, sy, 9 * unit * pulse, 4 * unit * pulse, '#FEF08A');
    }

    // Ringed planet
    ctx.save();
    ctx.translate(w * 0.78, h * 0.28);
    ctx.fillStyle = '#FB923C';
    ctx.beginPath();
    ctx.arc(0, 0, 54 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FDE047';
    ctx.lineWidth = 10 * unit;
    ctx.beginPath();
    ctx.ellipse(0, 0, 92 * unit, 22 * unit, -0.25, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Happy yellow moon
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.arc(w * 0.2, h * 0.26, 46 * unit, 0, Math.PI * 2);
    ctx.fill();

    // Moko Rocket
    ctx.save();
    ctx.translate(w * 0.5, h * 0.54 + Math.sin(nowSec * 3.5) * 9 * unit);
    ctx.rotate(-0.35);
    ctx.scale(unit * 1.15, unit * 1.15);

    // Exhaust flame
    const flicker = 1 + Math.sin(nowSec * 22) * 0.14;
    ctx.beginPath();
    ctx.moveTo(-26, 86);
    ctx.quadraticCurveTo(0, 175 * flicker, 26, 86);
    ctx.closePath();
    ctx.fillStyle = '#F97316';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-14, 86);
    ctx.quadraticCurveTo(0, 145 * flicker, 14, 86);
    ctx.closePath();
    ctx.fillStyle = '#FEF08A';
    ctx.fill();

    // Fins
    ctx.fillStyle = '#EF4444';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-45, 30);
    ctx.lineTo(-82, 92);
    ctx.lineTo(-35, 84);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(45, 30);
    ctx.lineTo(82, 92);
    ctx.lineTo(35, 84);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rocket body
    ctx.beginPath();
    ctx.ellipse(0, 0, 52, 108, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1D6BFF';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Nose cone
    ctx.beginPath();
    ctx.moveTo(-36, -68);
    ctx.quadraticCurveTo(0, -135, 36, -68);
    ctx.closePath();
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Window with cute Moko face
    ctx.beginPath();
    ctx.arc(0, -12, 30, 0, Math.PI * 2);
    ctx.fillStyle = '#BAE6FD';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-10, -15, 4.5, 0, Math.PI * 2);
    ctx.arc(10, -15, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -8, 8, 0.15, Math.PI - 0.15);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.restore();
  } else if (prizeId === 'unicorn') {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#38BDF8');
    sky.addColorStop(0.55, '#BAE6FD');
    sky.addColorStop(1, '#FCE7F3');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Rainbow arc
    const colors = ['#EF4444', '#F97316', '#FACC15', '#22C55E', '#3B82F6', '#A855F7'];
    colors.forEach((c, idx) => {
      ctx.beginPath();
      ctx.arc(w * 0.5, h * 0.85, (285 - idx * 20) * unit, Math.PI * 1.05, Math.PI * 1.95);
      ctx.strokeStyle = c;
      ctx.lineWidth = 22 * unit;
      ctx.stroke();
    });

    drawCloud(ctx, w * 0.2, h * 0.74, unit * 1.5);
    drawCloud(ctx, w * 0.8, h * 0.74, unit * 1.5);

    // Cute Unicorn in center
    ctx.save();
    ctx.translate(w * 0.5, h * 0.54 + Math.sin(nowSec * 3) * 8 * unit);
    ctx.scale(unit * 1.15, unit * 1.15);

    // Body
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#9333EA';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.ellipse(12, 42, 72, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rainbow mane
    const maneColors = ['#F43F5E', '#FACC15', '#38BDF8', '#A855F7'];
    maneColors.forEach((mc, i) => {
      ctx.fillStyle = mc;
      ctx.beginPath();
      ctx.arc(-8 + i * 12, -36 + i * 14, 18, 0, Math.PI * 2);
      ctx.fill();
    });

    // Head
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(-48, -28, 44, 34, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Golden horn
    ctx.beginPath();
    ctx.moveTo(-48, -56);
    ctx.lineTo(-76, -112);
    ctx.lineTo(-28, -62);
    ctx.closePath();
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Eye & blush
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-56, -34, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-58, -36, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(244, 114, 182, 0.5)';
    ctx.beginPath();
    ctx.ellipse(-42, -18, 10, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  } else {
    // 'trophy'
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1D4ED8');
    bg.addColorStop(0.6, '#38BDF8');
    bg.addColorStop(1, '#FDE047');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Balloons
    const balloons = [
      { x: 0.16, y: 0.34, c: '#EF4444' },
      { x: 0.27, y: 0.24, c: '#FACC15' },
      { x: 0.74, y: 0.25, c: '#22C55E' },
      { x: 0.85, y: 0.36, c: '#EC4899' },
    ];
    for (const b of balloons) {
      const by = h * b.y + Math.sin(nowSec * 2.2 + b.x * 10) * 8 * unit;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2.5 * unit;
      ctx.beginPath();
      ctx.moveTo(w * b.x, by + 40 * unit);
      ctx.lineTo(w * b.x, h * 0.82);
      ctx.stroke();
      ctx.fillStyle = b.c;
      ctx.beginPath();
      ctx.ellipse(w * b.x, by, 34 * unit, 42 * unit, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3 * unit;
      ctx.stroke();
    }

    // Giant Trophy
    ctx.save();
    ctx.translate(w * 0.5, h * 0.55 + Math.sin(nowSec * 2.5) * 5 * unit);
    ctx.scale(unit * 1.15, unit * 1.15);

    // Handles
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(-78, -42, 34, Math.PI * 0.4, Math.PI * 1.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(78, -42, 34, -Math.PI * 0.6, Math.PI * 0.6);
    ctx.stroke();

    // Cup
    ctx.beginPath();
    ctx.moveTo(-78, -86);
    ctx.lineTo(78, -86);
    ctx.quadraticCurveTo(72, 26, 0, 38);
    ctx.quadraticCurveTo(-72, 26, -78, -86);
    ctx.closePath();
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Stem & Base
    ctx.fillStyle = '#EAB308';
    ctx.fillRect(-18, 34, 36, 48);
    ctx.strokeRect(-18, 34, 36, 48);
    ctx.beginPath();
    ctx.roundRect(-64, 78, 128, 36, 10);
    ctx.fillStyle = '#92400E';
    ctx.fill();
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 4;
    ctx.stroke();

    drawStar(ctx, 0, -28, 32, 14, '#FFFDF5', '#B45309');
    ctx.restore();
  }

  ctx.restore();
}

export function paintInitialSlimeLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, w, h);

  // Rich toxic-cartoon lime green gradient base
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#5EE619');
  grad.addColorStop(0.5, '#76F221');
  grad.addColorStop(1, '#3CC913');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Organic thick slime patches for gooey depth
  const blobs = 42;
  for (let i = 0; i < blobs; i++) {
    const bx = (((i * 173 + 31) % 97) / 97) * w;
    const by = (((i * 229 + 53) % 89) / 89) * h;
    const br = (Math.min(w, h) * (0.07 + ((i * 19) % 10) * 0.012));
    ctx.fillStyle = i % 2 === 0 ? 'rgba(190, 242, 100, 0.35)' : 'rgba(21, 128, 61, 0.22)';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glossy slime bubbles & highlights
  for (let i = 0; i < 34; i++) {
    const x = (((i * 211 + 17) % 101) / 101) * w;
    const y = (((i * 157 + 43) % 97) / 97) * h;
    const r = Math.min(w, h) * (0.014 + ((i * 7) % 5) * 0.006);
    ctx.fillStyle = 'rgba(22, 163, 74, 0.38)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(x - r * 0.32, y - r * 0.32, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gooey drips hanging from the top edge
  const dripCount = 18;
  for (let i = 0; i < dripCount; i++) {
    const dx = ((i + 0.5) / dripCount) * w;
    const dLen = (0.06 + ((i * 37) % 10) * 0.012) * h;
    const dw = (w / dripCount) * 0.38;
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.roundRect(dx - dw * 0.5, -10, dw, dLen, dw * 0.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.arc(dx - dw * 0.16, dLen - dw * 0.45, dw * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function eraseSlimeStroke(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.96)';
  ctx.lineWidth = radius * 2;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  // Soft outer rim feathering
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = radius * 2.35;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  // Extra irregular wipe circle at tip
  ctx.fillStyle = 'rgba(0,0,0,1)';
  ctx.beginPath();
  ctx.arc(x1, y1, radius * 0.92, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function splatSlimeBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';

  // Main splash body
  const g = ctx.createRadialGradient(cx - radius * 0.2, cy - radius * 0.2, radius * 0.1, cx, cy, radius);
  g.addColorStop(0, '#84F72C');
  g.addColorStop(0.7, '#5EE619');
  g.addColorStop(1, '#22C55E');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const lobe = i % 2 === 0 ? 1.08 : 0.82;
    const px = cx + Math.cos(a) * radius * lobe;
    const py = cy + Math.sin(a) * radius * lobe;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Satellite droplets & drips
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const dist = radius * (1.05 + (i % 2) * 0.28);
    ctx.fillStyle = '#5EE619';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, radius * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glossy specular shine
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  ctx.beginPath();
  ctx.ellipse(cx - radius * 0.3, cy - radius * 0.32, radius * 0.25, radius * 0.14, -0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export type SlimeMonsterKind = 'purple' | 'orange' | 'gold';

export function drawSlimeMonster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  kind: SlimeMonsterKind,
  chargeFrac: number,
  popAmount: number,
  squished: boolean,
  nowSec: number,
): void {
  if (popAmount <= 0.01) return;
  ctx.save();
  ctx.translate(cx, cy);
  const scaleX = squished ? 1.28 : popAmount;
  const scaleY = squished ? 0.56 : popAmount;
  ctx.scale(scaleX, scaleY);

  // Urgent warning ring before throwing slime
  if (!squished) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.18, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = Math.max(4, r * 0.11);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(
      0,
      0,
      r * 1.18,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.min(1, chargeFrac),
    );
    ctx.strokeStyle = chargeFrac > 0.7 ? '#EF4444' : '#FACC15';
    ctx.lineWidth = Math.max(5, r * 0.13);
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  const bodyMain =
    kind === 'gold' ? '#FACC15' : kind === 'orange' ? '#F97316' : '#A855F7';
  const bodyDark =
    kind === 'gold' ? '#B45309' : kind === 'orange' ? '#C2410C' : '#6B21A8';

  // Furry spiky contour
  ctx.beginPath();
  const spikes = 16;
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? r * 1.02 : r * 0.87;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = bodyMain;
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(2.5, r * 0.06);
  ctx.stroke();

  // Horns (or golden crown)
  if (kind === 'gold') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 0.72);
    ctx.lineTo(-r * 0.32, -r * 1.12);
    ctx.lineTo(-r * 0.1, -r * 0.82);
    ctx.lineTo(0, -r * 1.18);
    ctx.lineTo(r * 0.1, -r * 0.82);
    ctx.lineTo(r * 0.32, -r * 1.12);
    ctx.lineTo(r * 0.4, -r * 0.72);
    ctx.closePath();
    ctx.fillStyle = '#FEF08A';
    ctx.fill();
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 3;
    ctx.stroke();
  } else {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * r * 0.56, -r * 0.62);
      ctx.rotate(side * 0.45);
      ctx.beginPath();
      ctx.moveTo(-r * 0.16, r * 0.05);
      ctx.quadraticCurveTo(0, -r * 0.55, r * 0.08, -r * 0.58);
      ctx.quadraticCurveTo(r * 0.2, -r * 0.2, r * 0.16, r * 0.05);
      ctx.closePath();
      ctx.fillStyle = '#F97316';
      ctx.fill();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  // Face
  if (squished) {
    // Dizzy X eyes
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(3, r * 0.08);
    ctx.lineCap = 'round';
    for (const ex of [-r * 0.28, r * 0.28]) {
      ctx.beginPath();
      ctx.moveTo(ex - r * 0.12, -r * 0.2);
      ctx.lineTo(ex + r * 0.12, 0);
      ctx.moveTo(ex + r * 0.12, -r * 0.2);
      ctx.lineTo(ex - r * 0.12, 0);
      ctx.stroke();
    }
  } else if (kind === 'orange') {
    // Big cyclops eye
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, -r * 0.16, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(Math.sin(nowSec * 4) * r * 0.08, -r * 0.16, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-r * 0.08, -r * 0.24, r * 0.06, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Two mischievous eyes
    for (const ex of [-r * 0.24, r * 0.24]) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(ex, -r * 0.16, r * 0.22, r * 0.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16A34A';
      ctx.beginPath();
      ctx.arc(ex, -r * 0.14, r * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(ex, -r * 0.14, r * 0.075, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ex - r * 0.05, -r * 0.21, r * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Open cheeky mouth
  ctx.beginPath();
  ctx.arc(0, r * 0.24, r * 0.38, 0, Math.PI);
  ctx.closePath();
  ctx.fillStyle = bodyDark;
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  for (const tx of [-r * 0.18, r * 0.18]) {
    ctx.beginPath();
    ctx.moveTo(tx - r * 0.08, r * 0.24);
    ctx.lineTo(tx, r * 0.42);
    ctx.lineTo(tx + r * 0.08, r * 0.24);
    ctx.closePath();
    ctx.fill();
  }

  // Slime ball held ready to throw!
  if (!squished && chargeFrac > 0.35) {
    const ballPulse = 0.88 + 0.15 * Math.sin(nowSec * 14);
    ctx.fillStyle = '#65E816';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(r * 0.68, r * 0.35, r * 0.24 * ballPulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawBonusBubble(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  popAmount: number,
  nowSec: number,
): void {
  if (popAmount <= 0.01) return;
  ctx.save();
  ctx.translate(cx, cy);
  const pulse = 1 + Math.sin(nowSec * 7) * 0.07;
  ctx.scale(popAmount * pulse, popAmount * pulse);

  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.55, 'rgba(56, 189, 248, 0.78)');
  g.addColorStop(1, 'rgba(14, 165, 233, 0.92)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(3, r * 0.09);
  ctx.stroke();

  drawStar(ctx, 0, 0, r * 0.48, r * 0.22, '#FACC15', '#FFFFFF');

  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.34, -r * 0.36, r * 0.22, r * 0.12, -0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawGlowingHand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  palette: 'blue' | 'red',
  speedNorm: number,
  slapPulse: number,
  isLeft: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  const scale = 1 + slapPulse * 0.2 + speedNorm * 0.12;
  ctx.scale((isLeft ? -1 : 1) * scale, scale);

  const glowColor = palette === 'blue' ? 'rgba(56, 189, 248, 0.6)' : 'rgba(251, 113, 133, 0.6)';
  const fillGrad = ctx.createLinearGradient(0, -radius, 0, radius);
  if (palette === 'blue') {
    fillGrad.addColorStop(0, '#E0F2FE');
    fillGrad.addColorStop(0.55, '#7DD3FC');
    fillGrad.addColorStop(1, '#38BDF8');
  } else {
    fillGrad.addColorStop(0, '#FFE4E6');
    fillGrad.addColorStop(0.55, '#FDA4AF');
    fillGrad.addColorStop(1, '#FB7185');
  }

  // Outer motion arcs (matching the attached screenshot!)
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = Math.max(4, radius * 0.14);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, -Math.PI * 0.72, -Math.PI * 0.28);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, Math.PI * 0.28, Math.PI * 0.72);
  ctx.stroke();

  // Soft aura
  ctx.shadowColor = palette === 'blue' ? '#0EA5E9' : '#F43F5E';
  ctx.shadowBlur = 18;

  // Cartoon open palm hand silhouette
  const s = radius / 44;
  ctx.scale(s, s);
  ctx.beginPath();
  // Thumb + 4 fingers open glove silhouette
  ctx.moveTo(-22, 34);
  ctx.lineTo(-34, 8);
  ctx.quadraticCurveTo(-40, -2, -30, -6);
  ctx.quadraticCurveTo(-22, -8, -18, 4);
  // Index
  ctx.lineTo(-22, -28);
  ctx.quadraticCurveTo(-22, -38, -14, -38);
  ctx.quadraticCurveTo(-6, -38, -6, -28);
  ctx.lineTo(-6, -8);
  // Middle
  ctx.lineTo(-4, -36);
  ctx.quadraticCurveTo(-4, -46, 4, -46);
  ctx.quadraticCurveTo(12, -46, 12, -36);
  ctx.lineTo(12, -8);
  // Ring
  ctx.lineTo(14, -32);
  ctx.quadraticCurveTo(14, -41, 22, -41);
  ctx.quadraticCurveTo(29, -41, 29, -31);
  ctx.lineTo(27, -4);
  // Pinky
  ctx.lineTo(31, -18);
  ctx.quadraticCurveTo(32, -26, 38, -24);
  ctx.quadraticCurveTo(44, -22, 42, -12);
  ctx.lineTo(32, 26);
  ctx.quadraticCurveTo(26, 42, 4, 42);
  ctx.quadraticCurveTo(-16, 42, -22, 34);
  ctx.closePath();

  ctx.fillStyle = fillGrad;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.restore();
}
