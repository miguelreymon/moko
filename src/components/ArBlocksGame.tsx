import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Box, Brush, Camera, Keyboard, Play, RotateCcw, Star, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import { MokoBlocks3DRenderer, type ArBlockRenderItem } from '../three/arBlocks/mokoBlocks3d';
import type {
  GameStateSnapshot,
  MiniSkeletonPoint,
  TelemetryPacket,
} from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { observeElementResize } from '../utils/tvCompatPolyfills';
import { MokoMascotsPeeking } from './mokoMenu/MokoMenuArt';

interface ArBlocksGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount?: 1 | 2;
  onPlayerCountChange?: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
  localVideoRef?: RefObject<HTMLVideoElement | null>;
}

type Phase = 'READY' | 'COUNTDOWN' | 'JUDGING' | 'GAME_OVER';
type JudgeOutcome = 'SAFE' | 'HIT_P1' | 'HIT_P2' | 'HIT_BOTH';
type BlockVisualStyle = '3d' | '2d';

interface BlockRect extends ArBlockRenderItem {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  accent: string;
  darkShadow: string;
  faceMood: 'cheeky' | 'grumpy' | 'dizzy';
}

interface CollisionResult {
  touchedBlockIds: number[];
  hitPoints: Array<{ x: number; y: number }>;
  hasBody: boolean;
}

const CANVAS_W = 1280;
const CANVAS_H = 720;
const COUNTDOWN_SEC = 3.0;
const JUDGE_FREEZE_SEC = 0.95;
const STYLE_STORAGE_KEY = 'moko-ar-blocks-style';

// Authentic Moko Toy Palette (Royal Blue, Coral Red, Sunny Gold, Emerald Mint, Moko Violet)
const MOKO_BLOCK_PALETTE = [
  { fill: '#1166FF', accent: '#60A5FA', darkShadow: '#0038A8' },
  { fill: '#FF3B24', accent: '#FCA5A5', darkShadow: '#B91C1C' },
  { fill: '#F59E0B', accent: '#FDE047', darkShadow: '#B45309' },
  { fill: '#8B5CF6', accent: '#C4B5FD', darkShadow: '#5B21B6' },
  { fill: '#10B981', accent: '#6EE7B7', darkShadow: '#047857' },
  { fill: '#EC4899', accent: '#F9A8D4', darkShadow: '#9D174D' },
];

type LayoutTemplate = Array<{ x: number; y: number; w: number; h: number }>;

// 14 compact, well-spaced Moko toy block formations:
// Smaller cubes/tiles that keep >65% of the live camera open and never clash with the top HUD.
const BLOCK_LAYOUTS: LayoutTemplate[] = [
  // 1. Center safe aisle with compact side cubes
  [
    { x: 0.08, y: 0.28, w: 0.19, h: 0.30 },
    { x: 0.73, y: 0.28, w: 0.19, h: 0.30 },
    { x: 0.41, y: 0.18, w: 0.18, h: 0.17 },
  ],
  // 2. Center floating cube (dodge left or right)
  [
    { x: 0.40, y: 0.34, w: 0.20, h: 0.32 },
    { x: 0.09, y: 0.19, w: 0.16, h: 0.19 },
    { x: 0.75, y: 0.19, w: 0.16, h: 0.19 },
  ],
  // 3. Left zone open — 3 playful cubes on center-right
  [
    { x: 0.46, y: 0.25, w: 0.17, h: 0.26 },
    { x: 0.72, y: 0.22, w: 0.18, h: 0.30 },
    { x: 0.56, y: 0.62, w: 0.20, h: 0.24 },
  ],
  // 4. Right zone open — 3 playful cubes on center-left
  [
    { x: 0.10, y: 0.22, w: 0.18, h: 0.30 },
    { x: 0.37, y: 0.25, w: 0.17, h: 0.26 },
    { x: 0.24, y: 0.62, w: 0.20, h: 0.24 },
  ],
  // 5. Crouch canopy! 3 overhead blocks (duck underneath!)
  [
    { x: 0.16, y: 0.20, w: 0.20, h: 0.21 },
    { x: 0.40, y: 0.20, w: 0.20, h: 0.21 },
    { x: 0.64, y: 0.20, w: 0.20, h: 0.21 },
  ],
  // 6. Diagonal staircase right
  [
    { x: 0.09, y: 0.21, w: 0.17, h: 0.25 },
    { x: 0.30, y: 0.42, w: 0.17, h: 0.25 },
    { x: 0.11, y: 0.65, w: 0.17, h: 0.23 },
  ],
  // 7. Diagonal staircase left
  [
    { x: 0.74, y: 0.21, w: 0.17, h: 0.25 },
    { x: 0.53, y: 0.42, w: 0.17, h: 0.25 },
    { x: 0.72, y: 0.65, w: 0.17, h: 0.23 },
  ],
  // 8. Twin side windows (great for 1P or 2P)
  [
    { x: 0.23, y: 0.32, w: 0.15, h: 0.30 },
    { x: 0.62, y: 0.32, w: 0.15, h: 0.30 },
    { x: 0.42, y: 0.19, w: 0.16, h: 0.18 },
  ],
  // 9. Low corner hurdles (step to center)
  [
    { x: 0.08, y: 0.54, w: 0.21, h: 0.30 },
    { x: 0.71, y: 0.54, w: 0.21, h: 0.30 },
    { x: 0.41, y: 0.19, w: 0.18, h: 0.18 },
  ],
  // 10. Four floating mini-cubes (checkerboard)
  [
    { x: 0.11, y: 0.23, w: 0.15, h: 0.22 },
    { x: 0.42, y: 0.54, w: 0.16, h: 0.24 },
    { x: 0.74, y: 0.23, w: 0.15, h: 0.22 },
    { x: 0.42, y: 0.19, w: 0.16, h: 0.18 },
  ],
  // 11. Center totem (two stacked small cubes, wide left & right lanes)
  [
    { x: 0.42, y: 0.22, w: 0.16, h: 0.23 },
    { x: 0.42, y: 0.53, w: 0.16, h: 0.25 },
    { x: 0.08, y: 0.65, w: 0.15, h: 0.21 },
    { x: 0.77, y: 0.65, w: 0.15, h: 0.21 },
  ],
  // 12. High wings + mid center step
  [
    { x: 0.08, y: 0.21, w: 0.20, h: 0.23 },
    { x: 0.72, y: 0.21, w: 0.20, h: 0.23 },
    { x: 0.41, y: 0.61, w: 0.18, h: 0.24 },
  ],
  // 13. Asymmetric diamond
  [
    { x: 0.42, y: 0.20, w: 0.16, h: 0.21 },
    { x: 0.20, y: 0.44, w: 0.16, h: 0.24 },
    { x: 0.64, y: 0.44, w: 0.16, h: 0.24 },
  ],
  // 14. Playful quartet corners (center completely free!)
  [
    { x: 0.09, y: 0.22, w: 0.16, h: 0.22 },
    { x: 0.75, y: 0.22, w: 0.16, h: 0.22 },
    { x: 0.09, y: 0.62, w: 0.16, h: 0.22 },
    { x: 0.75, y: 0.62, w: 0.16, h: 0.22 },
  ],
];

const SKELETON_LINKS: Array<[number, number]> = [
  [1, 2],
  [1, 3],
  [3, 5],
  [2, 4],
  [4, 6],
  [1, 7],
  [2, 8],
  [7, 8],
  [7, 9],
  [8, 10],
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function generateRoundBlocks(prevIdx: number): { blocks: BlockRect[]; layoutIdx: number } {
  let idx = Math.floor(Math.random() * BLOCK_LAYOUTS.length);
  if (idx === prevIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (BLOCK_LAYOUTS.length - 1))) % BLOCK_LAYOUTS.length;
  }
  const tpl = BLOCK_LAYOUTS[idx];
  const mirror = Math.random() < 0.5;
  const paletteOffset = Math.floor(Math.random() * MOKO_BLOCK_PALETTE.length);
  const jitterX = (Math.random() - 0.5) * 0.025;
  const jitterY = (Math.random() - 0.5) * 0.02;
  const moods: Array<'cheeky' | 'grumpy' | 'dizzy'> = ['cheeky', 'grumpy', 'dizzy'];

  const blocks: BlockRect[] = tpl.map((rect, i) => {
    const rawX = mirror ? 1 - rect.x - rect.w : rect.x;
    const x = clamp(rawX + jitterX, 0.03, 0.97 - rect.w);
    const y = clamp(rect.y + jitterY, 0.16, 0.93 - rect.h);
    const pal = MOKO_BLOCK_PALETTE[(paletteOffset + i) % MOKO_BLOCK_PALETTE.length];
    return {
      id: i + 1,
      x,
      y,
      w: rect.w,
      h: rect.h,
      fill: pal.fill,
      accent: pal.accent,
      darkShadow: pal.darkShadow,
      faceMood: moods[(paletteOffset + i) % moods.length],
    };
  });

  return { blocks, layoutIdx: idx };
}

function circleIntersectsRect(
  cx: number,
  cy: number,
  r: number,
  rect: BlockRect,
): boolean {
  const nearestX = clamp(cx, rect.x, rect.x + rect.w);
  const nearestY = clamp(cy, rect.y, rect.y + rect.h);
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  const dxPx = dx * 16;
  const dyPx = dy * 9;
  const rPx = r * 16;
  return dxPx * dxPx + dyPx * dyPx <= rPx * rPx;
}

function evaluateBodyVsBlocks(
  pts: MiniSkeletonPoint[] | undefined,
  blocks: BlockRect[],
): CollisionResult {
  if (!pts || pts.length < 11) {
    return { touchedBlockIds: [], hitPoints: [], hasBody: false };
  }

  const nose = pts[0];
  const lSh = pts[1];
  const rSh = pts[2];
  const lHip = pts[7];
  const rHip = pts[8];
  const lKnee = pts[9];
  const rKnee = pts[10];

  const visibleCount = pts.filter((p) => p && p.v >= 0.22).length;
  if (visibleCount < 4) {
    return { touchedBlockIds: [], hitPoints: [], hasBody: false };
  }

  const samples: Array<{ x: number; y: number; r: number }> = [];

  let headR = 0.034;
  if (lSh.v >= 0.22 && rSh.v >= 0.22) {
    const shDist = Math.hypot(lSh.x - rSh.x, (lSh.y - rSh.y) * (9 / 16));
    headR = clamp(shDist * 0.4, 0.026, 0.058);
  }
  if (nose.v >= 0.22) {
    samples.push({ x: nose.x, y: nose.y + headR * 0.18, r: headR });
  }

  for (const [a, b] of SKELETON_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    const isTorsoSide =
      (a === 1 && b === 7) || (a === 2 && b === 8) || (a === 1 && b === 2) || (a === 7 && b === 8);
    const segR = isTorsoSide ? 0.021 : 0.016;
    const steps = 5;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      samples.push({
        x: p1.x + (p2.x - p1.x) * t,
        y: p1.y + (p2.y - p1.y) * t,
        r: segR,
      });
    }
  }

  if (lSh.v >= 0.22 && rSh.v >= 0.22 && lHip.v >= 0.22 && rHip.v >= 0.22) {
    for (let u = 0.25; u <= 0.75; u += 0.25) {
      const topX = lSh.x + (rSh.x - lSh.x) * u;
      const topY = lSh.y + (rSh.y - lSh.y) * u;
      const botX = lHip.x + (rHip.x - lHip.x) * u;
      const botY = lHip.y + (rHip.y - lHip.y) * u;
      for (let v = 0.25; v <= 0.75; v += 0.25) {
        samples.push({
          x: topX + (botX - topX) * v,
          y: topY + (botY - topY) * v,
          r: 0.022,
        });
      }
    }
  }

  if (lHip.v >= 0.22 && lKnee.v >= 0.22) {
    const shinDy = clamp((lKnee.y - lHip.y) * 0.78, 0.04, 0.22);
    samples.push({ x: lKnee.x, y: clamp(lKnee.y + shinDy * 0.5, 0, 0.98), r: 0.016 });
    samples.push({ x: lKnee.x, y: clamp(lKnee.y + shinDy, 0, 0.98), r: 0.017 });
  }
  if (rHip.v >= 0.22 && rKnee.v >= 0.22) {
    const shinDy = clamp((rKnee.y - rHip.y) * 0.78, 0.04, 0.22);
    samples.push({ x: rKnee.x, y: clamp(rKnee.y + shinDy * 0.5, 0, 0.98), r: 0.016 });
    samples.push({ x: rKnee.x, y: clamp(rKnee.y + shinDy, 0, 0.98), r: 0.017 });
  }

  const touchedSet = new Set<number>();
  const hitPoints: Array<{ x: number; y: number }> = [];

  for (const blk of blocks) {
    let blockHit = false;
    for (const pt of samples) {
      if (circleIntersectsRect(pt.x, pt.y, pt.r, blk)) {
        if (!blockHit) {
          touchedSet.add(blk.id);
          blockHit = true;
        }
        if (hitPoints.length < 18) {
          hitPoints.push({ x: pt.x, y: pt.y });
        }
      }
    }
  }

  return {
    touchedBlockIds: Array.from(touchedSet),
    hitPoints,
    hasBody: true,
  };
}

function buildDummySkeleton(cx: number, cy: number, crouch: boolean): MiniSkeletonPoint[] {
  const hScale = crouch ? 0.56 : 1;
  const top = cy - 0.23 * hScale;
  const shY = top + 0.09 * hScale;
  const hipY = top + 0.26 * hScale;
  const kneeY = top + 0.4 * hScale;
  return [
    { x: cx, y: top, v: 0.95 },
    { x: cx - 0.042, y: shY, v: 0.95 },
    { x: cx + 0.042, y: shY, v: 0.95 },
    { x: cx - 0.072, y: shY + 0.08 * hScale, v: 0.95 },
    { x: cx + 0.072, y: shY + 0.08 * hScale, v: 0.95 },
    { x: cx - 0.082, y: shY + 0.15 * hScale, v: 0.95 },
    { x: cx + 0.082, y: shY + 0.15 * hScale, v: 0.95 },
    { x: cx - 0.03, y: hipY, v: 0.95 },
    { x: cx + 0.03, y: hipY, v: 0.95 },
    { x: cx - 0.034, y: kneeY, v: 0.95 },
    { x: cx + 0.034, y: kneeY, v: 0.95 },
  ];
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

const cachedSkyGradients = new WeakMap<CanvasRenderingContext2D, CanvasGradient>();
const cachedVigGradients = new WeakMap<CanvasRenderingContext2D, CanvasGradient>();

function getSkyGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
  let g = cachedSkyGradients.get(ctx);
  if (!g) {
    g = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
    g.addColorStop(0, '#0EA5E9');
    g.addColorStop(0.58, '#7DD3FC');
    g.addColorStop(1, '#E0F2FE');
    cachedSkyGradients.set(ctx, g);
  }
  return g;
}

function getVigGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
  let g = cachedVigGradients.get(ctx);
  if (!g) {
    g = ctx.createRadialGradient(
      CANVAS_W * 0.5,
      CANVAS_H * 0.5,
      CANVAS_H * 0.36,
      CANVAS_W * 0.5,
      CANVAS_H * 0.5,
      CANVAS_W * 0.75,
    );
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0, 34, 128, 0.22)');
    cachedVigGradients.set(ctx, g);
  }
  return g;
}

function drawMokoCartoonBackdrop(ctx: CanvasRenderingContext2D, now: number) {
  // Bright Moko Sky gradient (cached — zero per-frame gradient allocations)
  ctx.fillStyle = getSkyGradient(ctx);
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Soft sunlit rays from top center
  ctx.save();
  ctx.translate(CANVAS_W * 0.5, -60);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  for (let i = 0; i < 8; i++) {
    const a = -0.85 + i * 0.24 + Math.sin(now * 0.0004) * 0.03;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.sin(a) * 1100, Math.cos(a) * 1100);
    ctx.lineTo(Math.sin(a + 0.1) * 1100, Math.cos(a + 0.1) * 1100);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Fluffy Cartoon Clouds
  const drawCloud = (cx: number, cy: number, scale: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.beginPath();
    ctx.arc(-38, 10, 26, 0, Math.PI * 2);
    ctx.arc(0, -6, 36, 0, Math.PI * 2);
    ctx.arc(40, 10, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  const drift = Math.sin(now * 0.00035) * 18;
  drawCloud(210 + drift, 150, 1.25);
  drawCloud(1050 - drift, 175, 1.1);
  drawCloud(640 + drift * 0.6, 115, 0.85);

  // Rolling Moko Meadow Hills
  ctx.fillStyle = '#84CC16';
  ctx.beginPath();
  ctx.ellipse(320, CANVAS_H + 35, 520, 155, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#65A30D';
  ctx.beginPath();
  ctx.ellipse(980, CANVAS_H + 45, 540, 165, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#A3E635';
  ctx.beginPath();
  ctx.ellipse(640, CANVAS_H + 60, 760, 120, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawMoko2DCartoonBlock(
  ctx: CanvasRenderingContext2D,
  blk: BlockRect,
  idx: number,
  popScale: number,
  isTouched: boolean,
  showSafeGreen: boolean,
  now: number,
) {
  const pulse = 0.5 + 0.5 * Math.sin(now * 0.022);
  const rawW = blk.w * CANVAS_W;
  const rawH = blk.h * CANVAS_H;
  const floatY = Math.sin(now * 0.0034 + idx * 1.3) * 5;
  const shakeX = isTouched ? Math.sin(now * 0.065 + idx) * 6 : 0;

  const cx = blk.x * CANVAS_W + rawW * 0.5 + shakeX;
  const cy = blk.y * CANVAS_H + rawH * 0.5 + floatY;
  const w = rawW * popScale;
  const h = rawH * popScale;
  const x = cx - w * 0.5;
  const y = cy - h * 0.5;
  const radius = Math.min(28, Math.min(w, h) * 0.2);

  const mainFill = showSafeGreen
    ? '#10B981'
    : isTouched
      ? pulse > 0.5
        ? '#FF2D55'
        : '#EF4444'
      : blk.fill;
  const extrudeColor = showSafeGreen
    ? '#047857'
    : isTouched
      ? '#991B1B'
      : blk.darkShadow;
  const highlightColor = showSafeGreen
    ? '#6EE7B7'
    : isTouched
      ? '#FCA5A5'
      : blk.accent;

  ctx.save();

  // Soft ground/ambient shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  drawRoundedRectPath(ctx, x + 6, y + 14, w, h, radius);
  ctx.fill();

  // 3D Cartoon Bottom Extrude Lip (Moko toy block feel)
  ctx.fillStyle = extrudeColor;
  drawRoundedRectPath(ctx, x, y + 10, w, h, radius);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#0F172A';
  ctx.stroke();

  // Main Rounded Block Body
  ctx.fillStyle = mainFill;
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.fill();

  // Glossy specular sheen & subtle Moko dots clipped inside
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  // Top glossy curved reflection
  ctx.fillStyle = highlightColor;
  ctx.globalAlpha = 0.42;
  drawRoundedRectPath(ctx, x + 8, y + 6, w - 16, Math.max(16, h * 0.24), radius * 0.7);
  ctx.fill();

  // Subtle decorative Moko corner dots
  ctx.fillStyle = '#FFFFFF';
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.arc(x + 22, y + 22, 6, 0, Math.PI * 2);
  ctx.arc(x + w - 22, y + 22, 6, 0, Math.PI * 2);
  ctx.arc(x + 22, y + h - 22, 6, 0, Math.PI * 2);
  ctx.arc(x + w - 22, y + h - 22, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Outer Sticker White Border + Bold Ink Outline
  ctx.lineWidth = isTouched ? 9 : 7;
  ctx.strokeStyle = isTouched ? '#FACC15' : '#FFFDF8';
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.stroke();

  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#0F172A';
  drawRoundedRectPath(ctx, x, y, w, h, radius);
  ctx.stroke();

  // Cute Expressive Moko Cartoon Face in center
  const faceScale = clamp(Math.min(w, h) / 145, 0.58, 1.15);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(faceScale, faceScale);

  // Eyes
  const eyeX = 21;
  const eyeY = -8;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;

  ctx.beginPath();
  ctx.ellipse(-eyeX, eyeY, 12, 14.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(eyeX, eyeY, 12, 14.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (showSafeGreen) {
    // Happy curved celebration eyes
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY + 2, 6, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(eyeX, eyeY + 2, 6, Math.PI, 0);
    ctx.stroke();

    // Big happy grin
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(0, 14, 13, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  } else {
    // Pupils + glossy eye dots
    const lookX = Math.sin(now * 0.0025 + idx) * 2.5;
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-eyeX + lookX, eyeY + 1, 6.2, 0, Math.PI * 2);
    ctx.arc(eyeX + lookX, eyeY + 1, 6.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-eyeX + lookX - 2.2, eyeY - 2.2, 2.2, 0, Math.PI * 2);
    ctx.arc(eyeX + lookX - 2.2, eyeY - 2.2, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Cheeky / angry eyebrows
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    const browTilt = isTouched ? 7 : 4;
    ctx.beginPath();
    ctx.moveTo(-eyeX - 11, eyeY - 19 - browTilt * 0.4);
    ctx.lineTo(-eyeX + 10, eyeY - 15 + browTilt);
    ctx.moveTo(eyeX + 11, eyeY - 19 - browTilt * 0.4);
    ctx.lineTo(eyeX - 10, eyeY - 15 + browTilt);
    ctx.stroke();

    // Mouth
    if (isTouched) {
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.ellipse(0, 18, 10, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FB7185';
      ctx.beginPath();
      ctx.ellipse(0, 24, 6, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 14, 10, 0.15, Math.PI - 0.15);
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.restore();
}

function drawPlayerSkeletonOverlay(
  ctx: CanvasRenderingContext2D,
  pts: MiniSkeletonPoint[] | undefined,
  color: string,
  isTouching: boolean,
) {
  if (!pts || pts.length < 11) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Crisp white Moko sticker outline
  ctx.strokeStyle = '#FFFDF8';
  ctx.lineWidth = 12;
  for (const [a, b] of SKELETON_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * CANVAS_W, p1.y * CANVAS_H);
    ctx.lineTo(p2.x * CANVAS_W, p2.y * CANVAS_H);
    ctx.stroke();
  }

  // Colored Moko body silhouette
  ctx.strokeStyle = isTouching ? '#FF2D55' : color;
  ctx.lineWidth = 6.5;
  for (const [a, b] of SKELETON_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * CANVAS_W, p1.y * CANVAS_H);
    ctx.lineTo(p2.x * CANVAS_W, p2.y * CANVAS_H);
    ctx.stroke();
  }

  // Head ring + golden Moko mini-crown
  const nose = pts[0];
  const lSh = pts[1];
  const rSh = pts[2];
  if (nose.v >= 0.22) {
    let headR = 30;
    if (lSh.v >= 0.22 && rSh.v >= 0.22) {
      headR = clamp(
        Math.hypot(lSh.x - rSh.x, (lSh.y - rSh.y) * (9 / 16)) * CANVAS_W * 0.4,
        22,
        50,
      );
    }
    const hx = nose.x * CANVAS_W;
    const hy = nose.y * CANVAS_H + headR * 0.18;

    ctx.beginPath();
    ctx.arc(hx, hy, headR, 0, Math.PI * 2);
    ctx.lineWidth = 5.5;
    ctx.strokeStyle = '#FFFDF8';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(hx, hy, headR, 0, Math.PI * 2);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = isTouching ? '#FF2D55' : color;
    ctx.fillStyle = isTouching ? 'rgba(255, 45, 85, 0.22)' : 'rgba(17, 102, 255, 0.14)';
    ctx.fill();
    ctx.stroke();

    // Tiny golden Moko crown above head
    const cw = Math.max(20, headR * 0.68);
    const cy = hy - headR - 6;
    ctx.beginPath();
    ctx.moveTo(hx - cw * 0.55, cy);
    ctx.lineTo(hx - cw * 0.65, cy - cw * 0.55);
    ctx.lineTo(hx - cw * 0.2, cy - cw * 0.22);
    ctx.lineTo(hx, cy - cw * 0.68);
    ctx.lineTo(hx + cw * 0.2, cy - cw * 0.22);
    ctx.lineTo(hx + cw * 0.65, cy - cw * 0.55);
    ctx.lineTo(hx + cw * 0.55, cy);
    ctx.closePath();
    ctx.fillStyle = '#FACC15';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
  }

  // Cartoon rounded joints
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (!p || p.v < 0.22) continue;
    ctx.beginPath();
    ctx.arc(p.x * CANVAS_W, p.y * CANVAS_H, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isTouching ? '#FF2D55' : color;
    ctx.stroke();
  }
  ctx.restore();
}

export function ArBlocksGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount = 1,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
  localVideoRef,
}: ArBlocksGameProps) {
  const [phase, setPhase] = useState<Phase>('READY');
  const [rounds, setRounds] = useState(0);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['ar-blocks']?.bestScore ?? 0,
  );
  const [countdownDisplay, setCountdownDisplay] = useState(3);
  const [judgeOutcome, setJudgeOutcome] = useState<JudgeOutcome>('SAFE');
  const [hasLiveCamera, setHasLiveCamera] = useState(false);
  const [hasBodyDetected, setHasBodyDetected] = useState(false);
  const [touchWarning, setTouchWarning] = useState(false);
  const [useDummyControls, setUseDummyControls] = useState(false);
  const [visualStyle, setVisualStyle] = useState<BlockVisualStyle>(() => {
    try {
      const saved = window.localStorage.getItem(STYLE_STORAGE_KEY);
      return saved === '2d' ? '2d' : '3d';
    } catch {
      return '3d';
    }
  });
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeMountRef = useRef<HTMLDivElement | null>(null);
  const threeRendererRef = useRef<MokoBlocks3DRenderer | null>(null);

  const phaseRef = useRef<Phase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const visualStyleRef = useRef<BlockVisualStyle>(visualStyle);
  const externalPausedRef = useRef(externalPaused);
  playerCountRef.current = playerCount;
  visualStyleRef.current = visualStyle;
  externalPausedRef.current = externalPaused;

  const roundRef = useRef(0);
  const countdownLeftRef = useRef(COUNTDOWN_SEC);
  const judgeLeftRef = useRef(0);
  const lastBeatIntRef = useRef(4);
  const lastLayoutIdxRef = useRef(-1);
  const blocksRef = useRef<BlockRect[]>(generateRoundBlocks(-1).blocks);
  const judgeOutcomeRef = useRef<JudgeOutcome>('SAFE');
  const hitPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const touchedIdsRef = useRef<number[]>([]);
  const spawnPopRef = useRef(1);

  const livePreviewImgRef = useRef<HTMLImageElement | null>(null);
  const hasRemotePreviewRef = useRef(false);
  const lastPreviewAtRef = useRef(0);

  const latestP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const latestP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const lastValidSkelP1Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  const lastValidSkelP2Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  const dummyPosRef = useRef({ x: 0.5, y: 0.64, crouch: false });
  const dummyKeysRef = useRef({ left: false, right: false, down: false });

  const handleStyleChange = useCallback((next: BlockVisualStyle) => {
    setVisualStyle(next);
    try {
      window.localStorage.setItem(STYLE_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  }, []);

  // Initialize / dispose transparent 3D Three.js overlay when style === '3d'
  useEffect(() => {
    if (visualStyle !== '3d' || webglUnavailable) {
      threeRendererRef.current?.dispose();
      threeRendererRef.current = null;
      return;
    }

    const mount = threeMountRef.current;
    if (!mount) return;

    let renderer: MokoBlocks3DRenderer | null = null;
    try {
      renderer = new MokoBlocks3DRenderer(mount, () => {
        setWebglUnavailable(true);
        setVisualStyle('2d');
      });
      threeRendererRef.current = renderer;
    } catch {
      setWebglUnavailable(true);
      setVisualStyle('2d');
      return;
    }

    const stopResize = observeElementResize(mount, () => {
      renderer?.resize();
    });

    const unregister = registerMemoryCleanup(() => {
      renderer?.dispose();
    });

    return () => {
      unregister();
      stopResize();
      renderer?.dispose();
      threeRendererRef.current = null;
    };
  }, [visualStyle, webglUnavailable]);

  useEffect(() => {
    if (telemetryP1) {
      latestP1Ref.current = telemetryP1;
    }
  }, [telemetryP1]);

  useEffect(() => {
    if (telemetryP2) {
      latestP2Ref.current = telemetryP2;
    }
  }, [telemetryP2]);

  const emitSnapshot = useCallback(
    (status: GameStateSnapshot['status'], scoreVal: number, remSec: number) => {
      onGameStateChange?.({
        game: 'ar-blocks',
        status,
        jumps: scoreVal,
        remainingSec: Math.ceil(remSec),
        durationSec: 3,
        playerCount: playerCountRef.current,
      });
    },
    [onGameStateChange],
  );

  const spawnNextBlocks = useCallback(() => {
    const next = generateRoundBlocks(lastLayoutIdxRef.current);
    lastLayoutIdxRef.current = next.layoutIdx;
    blocksRef.current = next.blocks;
    spawnPopRef.current = 0;
  }, []);

  const startGame = useCallback(() => {
    roundRef.current = 0;
    setRounds(0);
    countdownLeftRef.current = COUNTDOWN_SEC;
    lastBeatIntRef.current = 4;
    touchedIdsRef.current = [];
    hitPointsRef.current = [];
    judgeOutcomeRef.current = 'SAFE';
    setTouchWarning(false);
    setJudgeOutcome('SAFE');
    setCountdownDisplay(3);
    spawnNextBlocks();
    phaseRef.current = 'COUNTDOWN';
    setPhase('COUNTDOWN');
    soundFx.playCountdownTick();
    emitSnapshot('COUNTDOWN', 0, COUNTDOWN_SEC);
  }, [emitSnapshot, spawnNextBlocks]);

  useRemoteGameCommands({
    onStartGame: () => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'GAME_OVER') {
        startGame();
      }
    },
  });

  useEffect(() => {
    emitSnapshot('READY', 0, COUNTDOWN_SEC);
  }, [emitSnapshot]);

  // Subscribe to telemetry bus & mobile camera frames
  useEffect(() => {
    const syncPacket = (pkt: TelemetryPacket) => {
      const now = performance.now();
      if (pkt.playerSlot === 2) {
        latestP2Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 11) {
          lastValidSkelP2Ref.current = { pts: pkt.skeleton, at: now };
        }
      } else {
        latestP1Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 11) {
          lastValidSkelP1Ref.current = { pts: pkt.skeleton, at: now };
        }
        if (pkt.p2?.skeleton && pkt.p2.skeleton.length >= 11) {
          lastValidSkelP2Ref.current = { pts: pkt.p2.skeleton, at: now };
        }
      }
    };

    const existing1 = liveTelemetryBus.getLatest(1);
    if (existing1) syncPacket(existing1);
    const existing2 = liveTelemetryBus.getLatest(2);
    if (existing2) syncPacket(existing2);

    const loadPreviewUrl = (url: string | null) => {
      if (!url) {
        hasRemotePreviewRef.current = false;
        return;
      }
      const img = new Image();
      img.onload = () => {
        livePreviewImgRef.current = img;
        hasRemotePreviewRef.current = true;
        lastPreviewAtRef.current = performance.now();
        setHasLiveCamera(true);
      };
      img.src = url;
    };

    const initPreview = liveTelemetryBus.getLatestPreviewFrame();
    if (initPreview) loadPreviewUrl(initPreview);

    const unsubTel = liveTelemetryBus.subscribeTelemetry(syncPacket);
    const unsubPrev = liveTelemetryBus.subscribePreviewFrame(loadPreviewUrl);

    return () => {
      unsubTel();
      unsubPrev();
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if (phaseRef.current === 'READY' || phaseRef.current === 'GAME_OVER') {
          e.preventDefault();
          startGame();
          return;
        }
      }
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        dummyKeysRef.current.left = true;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        dummyKeysRef.current.right = true;
      }
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        dummyKeysRef.current.down = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        dummyKeysRef.current.left = false;
      }
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        dummyKeysRef.current.right = false;
      }
      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        dummyKeysRef.current.down = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startGame]);

  // Main 60FPS loop (handles physics/collisions + 2D canvas + 3D WebGL overlay)
  useEffect(() => {
    let rafId = 0;
    let prevTs = performance.now();
    let uiSyncAccum = 0;

    const getSkeletons = (now: number) => {
      const p1Fresh =
        lastValidSkelP1Ref.current && now - lastValidSkelP1Ref.current.at <= 360
          ? lastValidSkelP1Ref.current.pts
          : undefined;
      const p2Fresh =
        lastValidSkelP2Ref.current && now - lastValidSkelP2Ref.current.at <= 360
          ? lastValidSkelP2Ref.current.pts
          : undefined;

      if (!p1Fresh && useDummyControls) {
        return {
          p1: buildDummySkeleton(
            dummyPosRef.current.x,
            dummyPosRef.current.y,
            dummyPosRef.current.crouch,
          ),
          p2: undefined,
        };
      }
      return { p1: p1Fresh, p2: p2Fresh };
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;

      if (dummyKeysRef.current.left) {
        dummyPosRef.current.x = clamp(dummyPosRef.current.x - dt * 0.55, 0.08, 0.92);
      }
      if (dummyKeysRef.current.right) {
        dummyPosRef.current.x = clamp(dummyPosRef.current.x + dt * 0.55, 0.08, 0.92);
      }
      dummyPosRef.current.crouch = dummyKeysRef.current.down;

      const localVideo = localVideoRef?.current;
      const localVideoActive = Boolean(
        localVideo && localVideo.readyState >= 2 && localVideo.videoWidth > 0,
      );
      const remoteCamActive =
        hasRemotePreviewRef.current && now - lastPreviewAtRef.current < 3500;
      const camActive = localVideoActive || remoteCamActive;

      const { p1, p2 } = getSkeletons(now);
      const blocks = blocksRef.current;

      const res1 = evaluateBodyVsBlocks(p1, blocks);
      const res2 =
        playerCountRef.current === 2
          ? evaluateBodyVsBlocks(p2, blocks)
          : { touchedBlockIds: [], hitPoints: [], hasBody: false };

      const activeTouched = Array.from(
        new Set([...res1.touchedBlockIds, ...res2.touchedBlockIds]),
      );
      const activeHits = [...res1.hitPoints, ...res2.hitPoints];

      spawnPopRef.current = Math.min(1, spawnPopRef.current + dt * 6);

      if (phaseRef.current === 'COUNTDOWN' && !externalPausedRef.current) {
        countdownLeftRef.current = Math.max(0, countdownLeftRef.current - dt);
        touchedIdsRef.current = activeTouched;
        hitPointsRef.current = activeHits;

        const ceilSec = Math.max(1, Math.ceil(countdownLeftRef.current));
        if (ceilSec !== lastBeatIntRef.current && countdownLeftRef.current > 0.02) {
          lastBeatIntRef.current = ceilSec;
          setCountdownDisplay(ceilSec);
          soundFx.playCountdownTick();
        }

        if (countdownLeftRef.current <= 0) {
          const p1Hit = res1.touchedBlockIds.length > 0;
          const p2Hit = playerCountRef.current === 2 && res2.touchedBlockIds.length > 0;

          let outcome: JudgeOutcome = 'SAFE';
          if (p1Hit && p2Hit) outcome = 'HIT_BOTH';
          else if (p1Hit) outcome = 'HIT_P1';
          else if (p2Hit) outcome = 'HIT_P2';

          judgeOutcomeRef.current = outcome;
          setJudgeOutcome(outcome);
          judgeLeftRef.current = JUDGE_FREEZE_SEC;
          phaseRef.current = 'JUDGING';
          setPhase('JUDGING');

          if (outcome === 'SAFE') {
            roundRef.current += 1;
            setRounds(roundRef.current);
            setBestScore((b) => Math.max(b, roundRef.current));
            soundFx.playResumeSuccess();
            emitSnapshot('PLAYING', roundRef.current, COUNTDOWN_SEC);

            if (threeRendererRef.current) {
              for (const blk of blocks) {
                threeRendererRef.current.spawnBurst(
                  blk.x + blk.w * 0.5,
                  blk.y + blk.h * 0.5,
                  '#10B981',
                  7,
                );
              }
            }
          } else {
            soundFx.playObstacleBonk();
            if (threeRendererRef.current) {
              for (const hp of activeHits.slice(0, 4)) {
                threeRendererRef.current.spawnBurst(hp.x, hp.y, '#FF2D55', 10);
              }
            }
          }
        }
      } else if (phaseRef.current === 'JUDGING' && !externalPausedRef.current) {
        judgeLeftRef.current -= dt;
        if (judgeLeftRef.current <= 0) {
          if (judgeOutcomeRef.current === 'SAFE') {
            spawnNextBlocks();
            countdownLeftRef.current = COUNTDOWN_SEC;
            lastBeatIntRef.current = 4;
            touchedIdsRef.current = [];
            hitPointsRef.current = [];
            setCountdownDisplay(3);
            phaseRef.current = 'COUNTDOWN';
            setPhase('COUNTDOWN');
            soundFx.playCountdownTick();
          } else {
            phaseRef.current = 'GAME_OVER';
            setPhase('GAME_OVER');
            const finalScore = roundRef.current;
            const res = recordMokoGameResult({
              game: 'ar-blocks',
              score: finalScore,
              playerCount: playerCountRef.current,
            });
            setBestScore(res.progress.records['ar-blocks']?.bestScore ?? finalScore);
            emitSnapshot('FINISHED', finalScore, 0);
          }
        }
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.14) {
        uiSyncAccum = 0;
        setHasLiveCamera(camActive);
        setHasBodyDetected(res1.hasBody || res2.hasBody);
        setTouchWarning(activeTouched.length > 0);
      }

      const popScale = 0.78 + 0.22 * Math.sin(spawnPopRef.current * Math.PI * 0.5);
      const showSafeGreen =
        phaseRef.current === 'JUDGING' && judgeOutcomeRef.current === 'SAFE';
      const blocksVisible = phaseRef.current !== 'READY';
      const render3D =
        visualStyleRef.current === '3d' && Boolean(threeRendererRef.current);

      // 1) Render 2D camera / Moko backdrop + skeleton + optional 2D cartoon blocks
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { alpha: false });
      if (canvas && ctx) {
        if (localVideoActive && localVideo) {
          ctx.save();
          ctx.translate(CANVAS_W, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(localVideo, 0, 0, CANVAS_W, CANVAS_H);
          ctx.restore();
        } else if (livePreviewImgRef.current && livePreviewImgRef.current.complete) {
          ctx.drawImage(livePreviewImgRef.current, 0, 0, CANVAS_W, CANVAS_H);
        } else {
          drawMokoCartoonBackdrop(ctx, now);
        }

        // Gentle cached vignette for contrast
        ctx.fillStyle = getVigGradient(ctx);
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // Draw 2D Moko Cartoon Blocks when in 2D mode (or WebGL fallback)
        if (blocksVisible && !render3D) {
          blocks.forEach((blk, idx) => {
            const isTouched = touchedIdsRef.current.includes(blk.id);
            drawMoko2DCartoonBlock(ctx, blk, idx, popScale, isTouched, showSafeGreen, now);
          });
        }

        // Draw Moko Player Skeleton(s)
        if (p1) {
          drawPlayerSkeletonOverlay(ctx, p1, '#1166FF', res1.touchedBlockIds.length > 0);
        }
        if (playerCountRef.current === 2 && p2) {
          drawPlayerSkeletonOverlay(ctx, p2, '#FF3B24', res2.touchedBlockIds.length > 0);
        }

        // Comic starburst dots where body touches a block
        for (const hp of hitPointsRef.current) {
          ctx.save();
          ctx.translate(hp.x * CANVAS_W, hp.y * CANVAS_H);
          ctx.fillStyle = '#FACC15';
          ctx.strokeStyle = '#FF2D55';
          ctx.lineWidth = 4;
          ctx.beginPath();
          for (let i = 0; i < 12; i++) {
            const r = i % 2 === 0 ? 18 : 9;
            const a = (Math.PI * 2 * i) / 12 + now * 0.008;
            if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2) Render 3D WebGL Moko Toy Blocks overlay when in 3D mode
      if (render3D && threeRendererRef.current) {
        threeRendererRef.current.render({
          blocks,
          visible: blocksVisible,
          touchedIds: touchedIdsRef.current,
          showSafeGreen,
          outcome: judgeOutcomeRef.current,
          popScale,
          nowMs: now,
          dtSec: dt,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [emitSnapshot, localVideoRef, spawnNextBlocks, useDummyControls]);

  const progressRatio =
    phase === 'COUNTDOWN' ? clamp(countdownLeftRef.current / COUNTDOWN_SEC, 0, 1) : 0;
  const stopwatchAngle = (1 - progressRatio) * 360;

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#061529] flex items-center justify-center overflow-hidden select-none'
          : 'relative w-full aspect-video bg-[#061529] rounded-3xl overflow-hidden border-4 border-[#93C5FD]/60 shadow-2xl select-none'
      }
    >
      {/* 16:9 Stage Container: 1:1 coordinate lock between camera feed, skeleton, 2D and 3D blocks */}
      <div className="relative w-full h-full max-w-full max-h-full aspect-video flex items-center justify-center bg-[#0EA5E9]">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="w-full h-full object-contain block"
        />

        {/* Transparent 3D Three.js Overlay aligned 1:1 with the 16:9 canvas */}
        <div
          ref={threeMountRef}
          className="pointer-events-none absolute inset-0 w-full h-full z-10"
          aria-hidden="true"
        />

        {/* MOKO BRAND TOP HUD */}
        {phase !== 'READY' && (
          <div
            className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 flex items-start justify-between gap-2 z-20 ${
              fullscreenLayout ? 'pr-40 sm:pr-44' : ''
            }`}
          >
            {/* Top-Left: Blue Spiky Mascot Rounds Counter */}
            <div className="relative flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_#002280]">
              {/* Comic yellow rays */}
              <div
                className="pointer-events-none absolute -top-2.5 -left-2 flex gap-1"
                aria-hidden="true"
              >
                <span className="block w-1.5 h-3.5 bg-[#FDE047] rounded-full -rotate-12" />
                <span className="block w-1.5 h-3 bg-[#FDE047] rounded-full rotate-12" />
              </div>

              <div className="scale-90 -my-2 -ml-1">
                <BlueHudHead />
              </div>
              <div className="leading-none">
                <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-sky-100">
                  Rondas
                </div>
                <div
                  className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-white leading-none"
                  style={{ textShadow: '0 2px 0 #002280' }}
                >
                  {rounds}
                </div>
              </div>
            </div>

            {/* Top-Center: Moko Cartoon Stopwatch + Golden Progress Bar + Status */}
            <div className="flex flex-col items-center gap-1.5">
              <div className="flex items-center gap-2">
                {/* Left Comic Rays */}
                <svg
                  viewBox="0 0 34 28"
                  className="hidden sm:block w-7 h-6 shrink-0 -rotate-6"
                  aria-hidden="true"
                >
                  <polygon
                    points="2,4 28,11 25,17 2,13"
                    fill="#FACC15"
                    stroke="#CA8A04"
                    strokeWidth="1.2"
                  />
                  <polygon
                    points="8,20 30,20 29,26 6,27"
                    fill="#FACC15"
                    stroke="#CA8A04"
                    strokeWidth="1.2"
                  />
                </svg>

                <div
                  className={`relative flex items-center border-[3px] rounded-full pl-11 sm:pl-12 pr-5 py-1 shadow-[0_5px_0_rgba(15,23,42,0.5)] transition-colors ${
                    phase === 'JUDGING'
                      ? judgeOutcome === 'SAFE'
                        ? 'bg-gradient-to-b from-[#22C55E] to-[#15803D] border-white'
                        : 'bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-white'
                      : touchWarning
                        ? 'bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[#FDE047]'
                        : 'bg-gradient-to-b from-[#1E3A8A] to-[#0F2461] border-[#93C5FD]'
                  }`}
                >
                  {/* Moko Cartoon Stopwatch */}
                  <svg
                    viewBox="0 0 56 60"
                    className="w-12 h-13 sm:w-13 sm:h-14 absolute -left-2.5 -top-1.5 drop-shadow"
                    aria-hidden="true"
                  >
                    <rect
                      x="22"
                      y="2"
                      width="12"
                      height="6"
                      rx="2.5"
                      fill="#0044CC"
                      stroke="#FFFFFF"
                      strokeWidth="1.8"
                    />
                    <rect
                      x="42"
                      y="10"
                      width="7"
                      height="5"
                      rx="1.5"
                      transform="rotate(42 45 12)"
                      fill="#0044CC"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                    <circle
                      cx="28"
                      cy="33"
                      r="20"
                      fill="#0055FF"
                      stroke="#FFFFFF"
                      strokeWidth="3"
                    />
                    <circle cx="28" cy="33" r="15" fill="#FFFDF8" />
                    <g transform={`rotate(${stopwatchAngle} 28 33)`}>
                      <line
                        x1="28"
                        y1="33"
                        x2="28"
                        y2="21"
                        stroke="#EF4444"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </g>
                    <circle cx="28" cy="33" r="3" fill="#0F172A" />
                  </svg>

                  {phase === 'COUNTDOWN' ? (
                    <div className="flex items-center gap-2.5">
                      <span
                        className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-[#FACC15] leading-none"
                        style={{ textShadow: '0 2px 0 #09153E' }}
                      >
                        {countdownDisplay}
                      </span>
                      <div className="text-left leading-tight">
                        <div className="font-cartoon text-sm sm:text-base font-bold text-white uppercase tracking-wide whitespace-nowrap">
                          {touchWarning ? '¡APÁRTATE!' : '¡COLÓCATE!'}
                        </div>
                        <div className="text-[10px] sm:text-[11px] font-bold text-sky-100/90 whitespace-nowrap">
                          Hueco libre
                        </div>
                      </div>
                    </div>
                  ) : phase === 'JUDGING' ? (
                    <div
                      className="font-cartoon text-lg sm:text-2xl font-bold text-white px-1 whitespace-nowrap"
                      style={{ textShadow: '0 2px 0 rgba(15,23,42,0.45)' }}
                    >
                      {judgeOutcome === 'SAFE'
                        ? '¡SALVADO! +1'
                        : judgeOutcome === 'HIT_P2'
                          ? '¡TOCÓ ROJO (J2)!'
                          : judgeOutcome === 'HIT_BOTH'
                            ? '¡TOCASTEIS!'
                            : '¡TOCASTE UN BLOQUE!'}
                    </div>
                  ) : (
                    <div className="font-cartoon text-lg sm:text-xl font-bold text-white px-1">
                      FIN DE PARTIDA
                    </div>
                  )}
                </div>

                {/* Right Comic Rays */}
                <svg
                  viewBox="0 0 34 28"
                  className="hidden sm:block w-7 h-6 shrink-0 rotate-6"
                  aria-hidden="true"
                >
                  <polygon
                    points="32,4 6,11 9,17 32,13"
                    fill="#FACC15"
                    stroke="#CA8A04"
                    strokeWidth="1.2"
                  />
                  <polygon
                    points="26,20 4,20 5,26 28,27"
                    fill="#FACC15"
                    stroke="#CA8A04"
                    strokeWidth="1.2"
                  />
                </svg>
              </div>

              {phase === 'COUNTDOWN' && (
                <div className="w-40 sm:w-56 h-3.5 rounded-full bg-[#0F2461] border-2 border-[#93C5FD] p-0.5 shadow-[0_3px_0_rgba(15,23,42,0.45)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-75 ${
                      touchWarning
                        ? 'bg-gradient-to-r from-[#FF5232] to-[#EF4444]'
                        : 'bg-gradient-to-r from-[#FDE047] via-[#FACC15] to-[#EAB308]'
                    }`}
                    style={{ width: `${Math.round(progressRatio * 100)}%` }}
                  />
                </div>
              )}
            </div>

            {/* Top-Right: Best Record (or Red Cloud J2 + Record in 2P mode) */}
            <div className="flex flex-col items-end gap-1.5">
              {playerCount === 2 ? (
                <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[3px] border-[#FCA5A5] rounded-full pl-2 pr-4 py-1 shadow-[0_5px_0_#7F1D1D]">
                  <div className="scale-90 -my-2 -ml-1">
                    <RedHudHead />
                  </div>
                  <div className="leading-none text-right">
                    <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase text-rose-100">
                      J2 Equipo
                    </div>
                    <div
                      className="font-cartoon tabular-nums text-xl sm:text-2xl font-bold text-white leading-none"
                      style={{ textShadow: '0 2px 0 #7F1D1D' }}
                    >
                      ★ {bestScore}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative flex items-center gap-2.5 bg-[#FFFDF8] border-[3px] border-[#FACC15] rounded-full pl-2.5 pr-5 py-1 shadow-[0_5px_0_#B45309]">
                  <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-2 border-white flex items-center justify-center shadow-sm">
                    <Trophy className="w-5 h-5 text-[#78350F]" />
                  </div>
                  <div className="leading-none text-right">
                    <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-[#B45309]">
                      Récord
                    </div>
                    <div className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-[#0044CC] leading-none">
                      {bestScore}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Quick 3D / 2D Dibujo Switcher during play (hidden in fullscreen TV mode for clean bottom) */}
        {!fullscreenLayout && phase !== 'READY' && !webglUnavailable && (
          <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 p-1 rounded-2xl bg-[#0F2461]/90 border-2 border-[#93C5FD] shadow-[0_4px_0_#002280]">
            <button
              type="button"
              onClick={() => handleStyleChange('3d')}
              className={`h-8 px-2.5 rounded-xl font-cartoon text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                visualStyle === '3d'
                  ? 'bg-[#FACC15] text-[#0F172A]'
                  : 'text-sky-100 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              3D
            </button>
            <button
              type="button"
              onClick={() => handleStyleChange('2d')}
              className={`h-8 px-2.5 rounded-xl font-cartoon text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                visualStyle === '2d'
                  ? 'bg-[#FACC15] text-[#0F172A]'
                  : 'text-sky-100 hover:text-white'
              }`}
            >
              <Brush className="w-3.5 h-3.5" />
              2D
            </button>
          </div>
        )}

        {/* Camera prompt if active without body in view */}
        {phase === 'COUNTDOWN' && hasLiveCamera && !hasBodyDetected && (
          <div
            className={`pointer-events-none ${
              fullscreenLayout ? 'top-24 sm:top-28' : 'bottom-16'
            } absolute left-1/2 -translate-x-1/2 z-20 bg-[#FFFDF8] border-[3px] border-[#0044CC] text-[#0044CC] px-5 py-1.5 rounded-full font-cartoon text-xs sm:text-sm font-bold shadow-[0_4px_0_#002280] whitespace-nowrap`}
          >
            ¡Colócate delante de la cámara para ver tu cuerpo!
          </div>
        )}

        {/* READY SCREEN (Authentic Moko Mascots + Cream Card + Style Switcher) */}
        {phase === 'READY' && (
          <div className="absolute inset-0 z-30 bg-[#061529]/55 flex items-center justify-center p-4">
            <div className="relative max-w-lg w-full pt-10">
              {/* Peeking Moko Mascots on top rim */}
              <div className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 w-56 sm:w-64 z-10">
                <MokoMascotsPeeking className="w-full h-auto drop-shadow-md" />
              </div>

              <div className="relative bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-7 pt-9 text-center shadow-[0_12px_0_#002280] space-y-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#0055FF]">
                    Moko Cámara AR · Récord: {bestScore} rondas
                  </div>

                  <div className="flex items-center justify-center gap-2">
                    <svg viewBox="0 0 34 28" className="w-7 h-6 shrink-0 -rotate-6" aria-hidden="true">
                      <polygon points="2,4 28,11 25,17 2,13" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
                      <polygon points="8,20 30,20 29,26 6,27" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
                    </svg>
                    <h1
                      className="font-cartoon text-2xl sm:text-4xl font-bold leading-none"
                      style={{
                        WebkitTextStroke: '5px #003BB5',
                        paintOrder: 'stroke fill',
                        textShadow: '0 4px 0 #002375',
                      }}
                    >
                      <span className="text-white">¡NO TOQUES </span>
                      <span className="text-[#FACC15]">LOS BLOQUES!</span>
                    </h1>
                    <svg viewBox="0 0 34 28" className="w-7 h-6 shrink-0 rotate-6" aria-hidden="true">
                      <polygon points="32,4 6,11 9,17 32,13" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
                      <polygon points="26,20 4,20 5,26 28,27" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
                    </svg>
                  </div>

                  <p className="text-sm text-slate-700 font-semibold leading-relaxed pt-1">
                    Cada <strong>3 segundos</strong> aparecen bloques Moko en tu cámara. ¡Muévete al
                    hueco libre antes de que el crono llegue a cero!
                  </p>
                </div>

                {/* Camera & Keyboard Fallback Info */}
                <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl px-4 py-2.5 text-xs font-bold text-slate-700 space-y-1.5">
                  <div className="flex items-center justify-center gap-2">
                    <Camera className="w-4 h-4 text-[#0055FF] shrink-0" />
                    {hasLiveCamera ? (
                      <span className="text-emerald-700 font-extrabold">
                        Cámara conectada en directo{' '}
                        {hasBodyDetected ? '· ¡Te vemos!' : '· Ponte frente a la cámara'}
                      </span>
                    ) : (
                      <span className="text-[#0044CC]">
                        Conecta tu móvil con el QR o activa tu webcam para salir en pantalla
                      </span>
                    )}
                  </div>

                  {!hasLiveCamera && (
                    <button
                      type="button"
                      onClick={() => setUseDummyControls((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#0044CC] hover:text-[#002B80] underline cursor-pointer"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      {useDummyControls
                        ? 'Silueta de prueba activa (usa Flechas / WASD)'
                        : 'Probar sin cámara con teclado (Flechas / WASD)'}
                    </button>
                  )}
                </div>

                {/* Visual Style + Player Count Selectors */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {!webglUnavailable && (
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
                      <button
                        type="button"
                        onClick={() => handleStyleChange('3d')}
                        className={`h-9 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          visualStyle === '3d'
                            ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002B80]'
                            : 'text-[#0044CC] hover:bg-white/70'
                        }`}
                      >
                        <Box className="w-3.5 h-3.5" />
                        Bloques 3D
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStyleChange('2d')}
                        className={`h-9 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          visualStyle === '2d'
                            ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002B80]'
                            : 'text-[#0044CC] hover:bg-white/70'
                        }`}
                      >
                        <Brush className="w-3.5 h-3.5" />
                        Dibujo 2D
                      </button>
                    </div>
                  )}

                  {onPlayerCountChange && (
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
                      <button
                        type="button"
                        onClick={() => onPlayerCountChange(1)}
                        className={`h-9 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          playerCount === 1
                            ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002B80]'
                            : 'text-[#0044CC] hover:bg-white/70'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" />
                        1 Jugador
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayerCountChange(2)}
                        className={`h-9 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          playerCount === 2
                            ? 'bg-[#F03A17] text-white shadow-[0_3px_0_#991B1B]'
                            : 'text-[#0044CC] hover:bg-white/70'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5" />
                        2 Jugadores
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={startGame}
                  className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#15803D] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
                >
                  <Play className="w-6 h-6 fill-white" />
                  ¡EMPEZAR A JUGAR!
                </button>
              </div>
            </div>
          </div>
        )}

        {/* GAME OVER SCREEN (Moko Cartoon Card) */}
        {phase === 'GAME_OVER' && !onGameStateChange && (
          <div className="absolute inset-0 z-30 bg-[#061529]/65 flex items-center justify-center p-4">
            <div className="relative max-w-md w-full pt-8">
              <div className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 w-52 z-10">
                <MokoMascotsPeeking className="w-full h-auto drop-shadow-md" />
              </div>

              <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#F03A17] rounded-[32px] p-6 sm:p-7 pt-9 text-center shadow-[0_12px_0_#991B1B] space-y-5">
                <div>
                  <h2
                    className="font-cartoon text-3xl sm:text-4xl font-bold leading-none"
                    style={{
                      WebkitTextStroke: '4px #991B1B',
                      paintOrder: 'stroke fill',
                      textShadow: '0 3px 0 #7F1D1D',
                    }}
                  >
                    <span className="text-white">
                      {judgeOutcome === 'HIT_P2'
                        ? '¡GANA JUGADOR 1!'
                        : judgeOutcome === 'HIT_P1' && playerCount === 2
                          ? '¡GANA JUGADOR 2!'
                          : '¡TOCASTE UN BLOQUE!'}
                    </span>
                  </h2>
                  <p className="text-sm text-slate-600 font-semibold mt-2">
                    {playerCount === 2 && judgeOutcome === 'HIT_BOTH'
                      ? 'Los dos tocasteis un bloque al terminar la cuenta atrás.'
                      : 'El cronómetro Moko llegó a cero mientras rozabas un bloque.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-gradient-to-b from-sky-50 to-sky-100 border-[3px] border-[#0044CC] rounded-2xl p-3 shadow-[0_4px_0_#002280]">
                    <div className="font-cartoon text-xs font-bold uppercase text-[#0044CC]">
                      Rondas
                    </div>
                    <div className="font-cartoon text-3xl sm:text-4xl font-bold text-[#003399] tabular-nums leading-tight">
                      {rounds}
                    </div>
                  </div>
                  <div className="bg-gradient-to-b from-amber-50 to-amber-100 border-[3px] border-[#F59E0B] rounded-2xl p-3 shadow-[0_4px_0_#B45309]">
                    <div className="font-cartoon text-xs font-bold uppercase text-[#B45309] inline-flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                      Récord
                    </div>
                    <div className="font-cartoon text-3xl sm:text-4xl font-bold text-[#B45309] tabular-nums leading-tight">
                      {bestScore}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={startGame}
                  className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#002280] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
                >
                  <RotateCcw className="w-6 h-6" />
                  ¡JUGAR OTRA VEZ!
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
