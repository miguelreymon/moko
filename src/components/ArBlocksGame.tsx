import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { soundFx } from '../audio/soundEffects';
import type {
  GameStateSnapshot,
  MiniSkeletonPoint,
  TelemetryPacket,
} from '../types/game';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';

interface ArBlocksGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount?: 1 | 2;
  onPlayerCountChange?: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  fullscreenLayout?: boolean;
  localVideoRef?: RefObject<HTMLVideoElement | null>;
}

type Phase = 'READY' | 'COUNTDOWN' | 'JUDGING' | 'GAME_OVER';
type JudgeOutcome = 'SAFE' | 'HIT_P1' | 'HIT_P2' | 'HIT_BOTH';

interface BlockRect {
  id: number;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  fill: string;
  stroke: string;
  darkShadow: string;
  label: string;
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

const BLOCK_PALETTE = [
  { fill: '#FF3B30', stroke: '#FFFFFF', darkShadow: '#991B1B', label: 'BLOQUE 1' },
  { fill: '#FF9500', stroke: '#FFFFFF', darkShadow: '#9A3412', label: 'BLOQUE 2' },
  { fill: '#8B5CF6', stroke: '#FFFFFF', darkShadow: '#4C1D95', label: 'BLOQUE 3' },
  { fill: '#EC4899', stroke: '#FFFFFF', darkShadow: '#831843', label: 'BLOQUE 1' },
  { fill: '#0EA5E9', stroke: '#FFFFFF', darkShadow: '#075985', label: 'BLOQUE 2' },
  { fill: '#F43F5E', stroke: '#FFFFFF', darkShadow: '#881337', label: 'BLOQUE 3' },
];

type LayoutTemplate = Array<{ x: number; y: number; w: number; h: number }>;

// 12 varied 3-block layouts engineered so there is always clear space for 1 or 2 people
const BLOCK_LAYOUTS: LayoutTemplate[] = [
  // 1. Center safe aisle
  [
    { x: 0.04, y: 0.14, w: 0.27, h: 0.78 },
    { x: 0.69, y: 0.14, w: 0.27, h: 0.78 },
    { x: 0.35, y: 0.05, w: 0.30, h: 0.21 },
  ],
  // 2. Center pillar (left or right safe)
  [
    { x: 0.38, y: 0.16, w: 0.24, h: 0.78 },
    { x: 0.04, y: 0.05, w: 0.23, h: 0.22 },
    { x: 0.73, y: 0.05, w: 0.23, h: 0.22 },
  ],
  // 3. Left zone open
  [
    { x: 0.42, y: 0.16, w: 0.24, h: 0.76 },
    { x: 0.71, y: 0.12, w: 0.25, h: 0.80 },
    { x: 0.04, y: 0.05, w: 0.30, h: 0.22 },
  ],
  // 4. Right zone open
  [
    { x: 0.04, y: 0.12, w: 0.25, h: 0.80 },
    { x: 0.34, y: 0.16, w: 0.24, h: 0.76 },
    { x: 0.66, y: 0.05, w: 0.30, h: 0.22 },
  ],
  // 5. Crouch tunnel! Wide upper block + edges
  [
    { x: 0.16, y: 0.08, w: 0.68, h: 0.38 },
    { x: 0.03, y: 0.18, w: 0.11, h: 0.74 },
    { x: 0.86, y: 0.18, w: 0.11, h: 0.74 },
  ],
  // 6. Diagonal push right
  [
    { x: 0.05, y: 0.08, w: 0.30, h: 0.38 },
    { x: 0.33, y: 0.28, w: 0.28, h: 0.44 },
    { x: 0.06, y: 0.54, w: 0.30, h: 0.38 },
  ],
  // 7. Diagonal push left
  [
    { x: 0.65, y: 0.08, w: 0.30, h: 0.38 },
    { x: 0.39, y: 0.28, w: 0.28, h: 0.44 },
    { x: 0.64, y: 0.54, w: 0.30, h: 0.38 },
  ],
  // 8. Twin pillars with middle & side gaps
  [
    { x: 0.22, y: 0.16, w: 0.17, h: 0.76 },
    { x: 0.61, y: 0.16, w: 0.17, h: 0.76 },
    { x: 0.40, y: 0.05, w: 0.20, h: 0.22 },
  ],
  // 9. Twin low corners (stand tall in middle)
  [
    { x: 0.05, y: 0.44, w: 0.31, h: 0.48 },
    { x: 0.64, y: 0.44, w: 0.31, h: 0.48 },
    { x: 0.35, y: 0.05, w: 0.30, h: 0.21 },
  ],
  // 10. High ceiling wings (crouch or lower arms)
  [
    { x: 0.04, y: 0.07, w: 0.32, h: 0.36 },
    { x: 0.37, y: 0.07, w: 0.26, h: 0.39 },
    { x: 0.64, y: 0.07, w: 0.32, h: 0.36 },
  ],
  // 11. Two side windows (great for 1P or 2P!)
  [
    { x: 0.30, y: 0.06, w: 0.40, h: 0.23 },
    { x: 0.42, y: 0.29, w: 0.16, h: 0.63 },
    { x: 0.31, y: 0.70, w: 0.38, h: 0.22 },
  ],
  // 12. Floating trio checker
  [
    { x: 0.05, y: 0.12, w: 0.23, h: 0.44 },
    { x: 0.40, y: 0.40, w: 0.22, h: 0.50 },
    { x: 0.72, y: 0.12, w: 0.23, h: 0.44 },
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
  const paletteOffset = Math.floor(Math.random() * 3) * 3;
  const jitterX = (Math.random() - 0.5) * 0.03;
  const jitterY = (Math.random() - 0.5) * 0.025;

  const blocks: BlockRect[] = tpl.map((rect, i) => {
    const rawX = mirror ? 1 - rect.x - rect.w : rect.x;
    const x = clamp(rawX + jitterX, 0.02, 0.98 - rect.w);
    const y = clamp(rect.y + jitterY, 0.04, 0.96 - rect.h);
    const pal = BLOCK_PALETTE[(paletteOffset + i) % BLOCK_PALETTE.length];
    return {
      id: i + 1,
      x,
      y,
      w: rect.w,
      h: rect.h,
      fill: pal.fill,
      stroke: pal.stroke,
      darkShadow: pal.darkShadow,
      label: pal.label,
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
  // Convert to aspect-corrected squared distance (16:9 canvas)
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

  // Head circle
  let headR = 0.036;
  if (lSh.v >= 0.22 && rSh.v >= 0.22) {
    const shDist = Math.hypot(lSh.x - rSh.x, (lSh.y - rSh.y) * (9 / 16));
    headR = clamp(shDist * 0.42, 0.028, 0.062);
  }
  if (nose.v >= 0.22) {
    samples.push({ x: nose.x, y: nose.y + headR * 0.18, r: headR });
  }

  // Limb & torso bone segments
  for (const [a, b] of SKELETON_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    const isTorsoSide = (a === 1 && b === 7) || (a === 2 && b === 8) || (a === 1 && b === 2) || (a === 7 && b === 8);
    const segR = isTorsoSide ? 0.022 : 0.017;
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

  // Torso interior fill points so narrow/center blocks inside chest always register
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
          r: 0.024,
        });
      }
    }
  }

  // Extrapolate shins/ankles down from knees when visible
  if (lHip.v >= 0.22 && lKnee.v >= 0.22) {
    const shinDy = clamp((lKnee.y - lHip.y) * 0.78, 0.04, 0.22);
    samples.push({ x: lKnee.x, y: clamp(lKnee.y + shinDy * 0.5, 0, 0.98), r: 0.017 });
    samples.push({ x: lKnee.x, y: clamp(lKnee.y + shinDy, 0, 0.98), r: 0.018 });
  }
  if (rHip.v >= 0.22 && rKnee.v >= 0.22) {
    const shinDy = clamp((rKnee.y - rHip.y) * 0.78, 0.04, 0.22);
    samples.push({ x: rKnee.x, y: clamp(rKnee.y + shinDy * 0.5, 0, 0.98), r: 0.017 });
    samples.push({ x: rKnee.x, y: clamp(rKnee.y + shinDy, 0, 0.98), r: 0.018 });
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
  const hScale = crouch ? 0.58 : 1;
  const top = cy - 0.24 * hScale;
  const shY = top + 0.09 * hScale;
  const hipY = top + 0.27 * hScale;
  const kneeY = top + 0.42 * hScale;
  return [
    { x: cx, y: top, v: 0.95 }, // 0 nose
    { x: cx - 0.045, y: shY, v: 0.95 }, // 1 lSh
    { x: cx + 0.045, y: shY, v: 0.95 }, // 2 rSh
    { x: cx - 0.075, y: shY + 0.08 * hScale, v: 0.95 }, // 3 lElb
    { x: cx + 0.075, y: shY + 0.08 * hScale, v: 0.95 }, // 4 rElb
    { x: cx - 0.085, y: shY + 0.16 * hScale, v: 0.95 }, // 5 lWrist
    { x: cx + 0.085, y: shY + 0.16 * hScale, v: 0.95 }, // 6 rWrist
    { x: cx - 0.032, y: hipY, v: 0.95 }, // 7 lHip
    { x: cx + 0.032, y: hipY, v: 0.95 }, // 8 rHip
    { x: cx - 0.035, y: kneeY, v: 0.95 }, // 9 lKnee
    { x: cx + 0.035, y: kneeY, v: 0.95 }, // 10 rKnee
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

  // Dark outer outline
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 9;
  for (const [a, b] of SKELETON_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * CANVAS_W, p1.y * CANVAS_H);
    ctx.lineTo(p2.x * CANVAS_W, p2.y * CANVAS_H);
    ctx.stroke();
  }

  // Colored inner glow skeleton
  ctx.strokeStyle = isTouching ? '#FF2D55' : color;
  ctx.lineWidth = 5;
  for (const [a, b] of SKELETON_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * CANVAS_W, p1.y * CANVAS_H);
    ctx.lineTo(p2.x * CANVAS_W, p2.y * CANVAS_H);
    ctx.stroke();
  }

  // Head ring
  const nose = pts[0];
  const lSh = pts[1];
  const rSh = pts[2];
  if (nose.v >= 0.22) {
    let headR = 32;
    if (lSh.v >= 0.22 && rSh.v >= 0.22) {
      headR = clamp(Math.hypot(lSh.x - rSh.x, (lSh.y - rSh.y) * (9 / 16)) * CANVAS_W * 0.42, 24, 54);
    }
    ctx.beginPath();
    ctx.arc(nose.x * CANVAS_W, nose.y * CANVAS_H + headR * 0.18, headR, 0, Math.PI * 2);
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = isTouching ? '#FF2D55' : color;
    ctx.fillStyle = isTouching ? 'rgba(255, 45, 85, 0.22)' : 'rgba(56, 189, 248, 0.16)';
    ctx.fill();
    ctx.stroke();
  }

  // Joints
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (!p || p.v < 0.22) continue;
    ctx.beginPath();
    ctx.arc(p.x * CANVAS_W, p.y * CANVAS_H, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  }
  ctx.restore();
}

export function ArBlocksGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount = 1,
  onPlayerCountChange,
  onGameStateChange,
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<Phase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  playerCountRef.current = playerCount;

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

  // Camera preview frame image + frozen frame when losing
  const livePreviewImgRef = useRef<HTMLImageElement | null>(null);
  const hasRemotePreviewRef = useRef(false);
  const lastPreviewAtRef = useRef(0);

  // Live telemetry cache (up to 350ms grace against single-frame drops)
  const latestP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const latestP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const lastValidSkelP1Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  const lastValidSkelP2Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  // Optional keyboard fallback avatar if playing without camera
  const dummyPosRef = useRef({ x: 0.5, y: 0.62, crouch: false });
  const dummyKeysRef = useRef({ left: false, right: false, down: false });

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
    emitSnapshot('PLAYING', 0, COUNTDOWN_SEC);
  }, [emitSnapshot, spawnNextBlocks]);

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

  // Keyboard shortcuts (Space/Enter to start/retry, Arrows/WASD for fallback tester)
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

  // Main 60FPS render + countdown + collision loop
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

      // Update optional test character movement
      if (dummyKeysRef.current.left) dummyPosRef.current.x = clamp(dummyPosRef.current.x - dt * 0.55, 0.08, 0.92);
      if (dummyKeysRef.current.right) dummyPosRef.current.x = clamp(dummyPosRef.current.x + dt * 0.55, 0.08, 0.92);
      dummyPosRef.current.crouch = dummyKeysRef.current.down;

      const localVideo = localVideoRef?.current;
      const localVideoActive = Boolean(localVideo && localVideo.readyState >= 2 && localVideo.videoWidth > 0);
      const remoteCamActive = hasRemotePreviewRef.current && now - lastPreviewAtRef.current < 3500;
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

      // Phase transitions
      if (phaseRef.current === 'COUNTDOWN') {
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
          // Evaluate final instant at 0!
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
          } else {
            soundFx.playObstacleBonk();
          }
        }
      } else if (phaseRef.current === 'JUDGING') {
        judgeLeftRef.current -= dt;
        if (judgeLeftRef.current <= 0) {
          if (judgeOutcomeRef.current === 'SAFE') {
            // Change block positions and start a fresh 3-second countdown!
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

      // Render 1280x720 AR scene onto canvas
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

        // 1) Real Camera Feed Background
        if (localVideoActive && localVideo) {
          ctx.save();
          ctx.translate(CANVAS_W, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(localVideo, 0, 0, CANVAS_W, CANVAS_H);
          ctx.restore();
        } else if (livePreviewImgRef.current && livePreviewImgRef.current.complete) {
          ctx.drawImage(livePreviewImgRef.current, 0, 0, CANVAS_W, CANVAS_H);
        } else {
          // Crisp fallback studio backdrop when camera hasn't arrived yet
          const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
          grad.addColorStop(0, '#0F172A');
          grad.addColorStop(1, '#1E293B');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

          // Subtle grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
          ctx.lineWidth = 2;
          for (let gx = 80; gx < CANVAS_W; gx += 80) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, CANVAS_H);
            ctx.stroke();
          }
          for (let gy = 80; gy < CANVAS_H; gy += 80) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(CANVAS_W, gy);
            ctx.stroke();
          }
        }

        // Slight vignette to make blocks & countdown pop over real living room lighting
        const vig = ctx.createRadialGradient(
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_H * 0.35,
          CANVAS_W * 0.5,
          CANVAS_H * 0.5,
          CANVAS_W * 0.72,
        );
        vig.addColorStop(0, 'rgba(0,0,0,0)');
        vig.addColorStop(1, 'rgba(2, 6, 23, 0.38)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

        // 2) Draw 3 Fixed Superimposed Blocks (visible during COUNTDOWN, JUDGING, and preview behind GAME_OVER)
        if (phaseRef.current !== 'READY') {
          const popScale = 0.82 + 0.18 * Math.sin(spawnPopRef.current * Math.PI * 0.5);
          const flashPulse = 0.5 + 0.5 * Math.sin(now * 0.022);
          const showSafeGreen =
            phaseRef.current === 'JUDGING' && judgeOutcomeRef.current === 'SAFE';

          for (const blk of blocks) {
            const isTouched = touchedIdsRef.current.includes(blk.id);
            const rawW = blk.w * CANVAS_W;
            const rawH = blk.h * CANVAS_H;
            const cx = blk.x * CANVAS_W + rawW * 0.5;
            const cy = blk.y * CANVAS_H + rawH * 0.5;
            const w = rawW * popScale;
            const h = rawH * popScale;
            const x = cx - w * 0.5;
            const y = cy - h * 0.5;

            ctx.save();

            // Outer drop shadow
            ctx.fillStyle = 'rgba(2, 6, 23, 0.45)';
            drawRoundedRectPath(ctx, x + 5, y + 8, w, h, 22);
            ctx.fill();

            // Block base body
            let fillCol = blk.fill;
            if (showSafeGreen) {
              fillCol = '#22C55E';
            } else if (isTouched) {
              fillCol = flashPulse > 0.5 ? '#FF1744' : '#DC2626';
            }

            ctx.globalAlpha = isTouched ? 0.92 : 0.82;
            ctx.fillStyle = fillCol;
            drawRoundedRectPath(ctx, x, y, w, h, 22);
            ctx.fill();
            ctx.globalAlpha = 1;

            // Diagonal warning stripes clipped inside block
            ctx.save();
            drawRoundedRectPath(ctx, x, y, w, h, 22);
            ctx.clip();
            ctx.fillStyle = isTouched
              ? 'rgba(255, 255, 255, 0.28)'
              : 'rgba(255, 255, 255, 0.14)';
            for (let sx = x - h; sx < x + w + h; sx += 44) {
              ctx.beginPath();
              ctx.moveTo(sx, y);
              ctx.lineTo(sx + 20, y);
              ctx.lineTo(sx + 20 - h * 0.55, y + h);
              ctx.lineTo(sx - h * 0.55, y + h);
              ctx.closePath();
              ctx.fill();
            }

            // Top glossy bevel highlight
            ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
            ctx.fillRect(x, y, w, Math.min(20, h * 0.18));
            ctx.restore();

            // Crisp thick border
            ctx.lineWidth = isTouched ? 8 : 5;
            ctx.strokeStyle = isTouched ? '#FACC15' : '#FFFFFF';
            drawRoundedRectPath(ctx, x, y, w, h, 22);
            ctx.stroke();

            // Center warning icon inside block
            ctx.fillStyle = '#FFFFFF';
            ctx.font = '900 26px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.shadowColor = 'rgba(0,0,0,0.6)';
            ctx.shadowBlur = 6;
            ctx.fillText(
              isTouched ? '💥 ¡TOCADO!' : showSafeGreen ? '✅ ¡LIBRE!' : '⛔ NO TOCAR',
              cx,
              cy,
            );

            ctx.restore();
          }
        }

        // 3) Draw Live Player Skeleton(s) Over Camera + Impact Dots
        if (p1) {
          drawPlayerSkeletonOverlay(ctx, p1, '#38BDF8', res1.touchedBlockIds.length > 0);
        }
        if (playerCountRef.current === 2 && p2) {
          drawPlayerSkeletonOverlay(ctx, p2, '#FB7185', res2.touchedBlockIds.length > 0);
        }

        // Impact sparks where body touches a block
        for (const hp of hitPointsRef.current) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(hp.x * CANVAS_W, hp.y * CANVAS_H, 16, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
          ctx.fill();
          ctx.lineWidth = 4;
          ctx.strokeStyle = '#FF1744';
          ctx.stroke();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [emitSnapshot, localVideoRef, spawnNextBlocks, useDummyControls]);

  const progressRatio =
    phase === 'COUNTDOWN' ? clamp(countdownLeftRef.current / COUNTDOWN_SEC, 0, 1) : 0;

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#061529] flex items-center justify-center overflow-hidden select-none'
          : 'relative w-full aspect-video bg-[#061529] rounded-3xl overflow-hidden border-4 border-sky-400/50 shadow-2xl select-none'
      }
    >
      {/* 16:9 Stage Container ensures 1:1 coordinate lock between camera feed, skeleton, and blocks */}
      <div className="relative w-full h-full max-w-full max-h-full aspect-video flex items-center justify-center bg-slate-950">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="w-full h-full object-contain block"
        />

        {/* TOP HUD: Round Counter, Center 3-Second Countdown, Record */}
        {phase !== 'READY' && (
          <div className="pointer-events-none absolute top-3 inset-x-4 flex items-start justify-between gap-3 z-20">
            {/* Rounds survived */}
            <div className="bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-white rounded-2xl px-4 py-2 shadow-[0_5px_0_#002280] text-white">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-100">
                Ronda
              </div>
              <div className="font-cartoon text-2xl sm:text-3xl font-extrabold tabular-nums leading-none">
                {rounds}
              </div>
            </div>

            {/* Big 3-Second Countdown Pill */}
            <div className="flex flex-col items-center">
              <div
                className={`border-[4px] border-white rounded-3xl px-6 py-2 shadow-[0_6px_0_rgba(15,23,42,0.55)] text-center transition-colors ${
                  phase === 'JUDGING'
                    ? judgeOutcome === 'SAFE'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-red-600 text-white'
                    : touchWarning
                      ? 'bg-red-600 text-white'
                      : 'bg-[#FACC15] text-slate-950'
                }`}
              >
                {phase === 'COUNTDOWN' ? (
                  <div className="flex items-center gap-3">
                    <span className="font-cartoon text-3xl sm:text-5xl font-extrabold tabular-nums leading-none">
                      {countdownDisplay}
                    </span>
                    <div className="text-left leading-tight">
                      <div className="font-cartoon text-sm sm:text-base font-extrabold uppercase">
                        {touchWarning ? '¡APÁRTATE!' : '¡COLÓCATE!'}
                      </div>
                      <div className="text-[11px] font-bold opacity-85">
                        Sin tocar los 3 bloques
                      </div>
                    </div>
                  </div>
                ) : phase === 'JUDGING' ? (
                  <div className="font-cartoon text-xl sm:text-3xl font-extrabold px-2">
                    {judgeOutcome === 'SAFE'
                      ? '🎉 ¡SALVADO! +1'
                      : judgeOutcome === 'HIT_P2'
                        ? '💥 ¡TOCÓ ROJO (J2)!'
                        : judgeOutcome === 'HIT_BOTH'
                          ? '💥 ¡TOCASTEIS!'
                          : '💥 ¡TOCASTE UN BLOQUE!'}
                  </div>
                ) : (
                  <div className="font-cartoon text-xl sm:text-2xl font-extrabold px-2">
                    FIN DE PARTIDA
                  </div>
                )}
              </div>

              {phase === 'COUNTDOWN' && (
                <div className="w-44 sm:w-56 h-2.5 mt-1.5 rounded-full bg-slate-950/80 border border-white/60 overflow-hidden">
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      touchWarning ? 'bg-red-500' : 'bg-lime-400'
                    }`}
                    style={{ width: `${Math.round(progressRatio * 100)}%` }}
                  />
                </div>
              )}
            </div>

            {/* Best Record */}
            <div className="bg-slate-950/85 border-[3px] border-amber-400 rounded-2xl px-4 py-2 shadow-lg text-right text-white">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                Récord
              </div>
              <div className="font-cartoon text-2xl sm:text-3xl font-extrabold tabular-nums leading-none">
                {bestScore}
              </div>
            </div>
          </div>
        )}

        {/* Helpful live camera prompt when camera is active but nobody stands in view */}
        {phase === 'COUNTDOWN' && hasLiveCamera && !hasBodyDetected && (
          <div className="pointer-events-none absolute bottom-16 left-1/2 -translate-x-1/2 z-20 bg-slate-950/85 border-2 border-amber-400 text-amber-200 px-4 py-1.5 rounded-2xl text-xs sm:text-sm font-extrabold shadow-lg whitespace-nowrap">
            ¡Colócate delante de la cámara para ver tu cuerpo!
          </div>
        )}

        {/* READY SCREEN */}
        {phase === 'READY' && (
          <div className="absolute inset-0 z-30 bg-slate-950/65 flex items-center justify-center p-4">
            <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-lg w-full text-center shadow-[0_12px_0_#002280] space-y-5">
              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-[#FF3B30] text-white text-xs font-extrabold uppercase tracking-wide">
                  Cámara AR en directo
                </span>
                <h1 className="font-cartoon text-3xl sm:text-4xl font-extrabold text-[#003399] mt-2">
                  ¡No Toques los Bloques!
                </h1>
                <p className="text-sm text-slate-600 font-semibold mt-1 leading-relaxed">
                  Tu imagen real sale en la pantalla. Cada <strong>3 segundos</strong> aparecen{' '}
                  <strong>3 bloques fijos</strong>: ¡muévete al hueco libre sin tocarlos!
                </p>
              </div>

              {/* Status indicator */}
              <div className="bg-sky-50 border-2 border-sky-200 rounded-2xl p-3 text-xs font-bold text-slate-700 space-y-2">
                {hasLiveCamera ? (
                  <div className="text-emerald-700 font-extrabold">
                    ✅ Cámara conectada en directo {hasBodyDetected ? '· ¡Te vemos!' : '· Ponte frente a la cámara'}
                  </div>
                ) : (
                  <div className="text-amber-700 font-extrabold">
                    📷 Conecta tu móvil con el código QR para ver tu imagen aquí en la TV
                  </div>
                )}

                {!hasLiveCamera && (
                  <button
                    type="button"
                    onClick={() => setUseDummyControls((v) => !v)}
                    className="text-[11px] font-extrabold text-blue-700 underline cursor-pointer"
                  >
                    {useDummyControls
                      ? 'Silueta de prueba activada (usa Flechas / WASD)'
                      : 'Activar silueta de prueba sin cámara (Flechas / WASD)'}
                  </button>
                )}
              </div>

              {/* 1P / 2P selector */}
              {onPlayerCountChange && (
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(1)}
                    className={`h-10 px-4 rounded-2xl font-extrabold text-xs border-2 transition-colors cursor-pointer ${
                      playerCount === 1
                        ? 'bg-[#0055FF] text-white border-[#003399]'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    1 Jugador
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(2)}
                    className={`h-10 px-4 rounded-2xl font-extrabold text-xs border-2 transition-colors cursor-pointer ${
                      playerCount === 2
                        ? 'bg-[#EC4899] text-white border-[#9D174D]'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    2 Jugadores
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={startGame}
                className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-extrabold shadow-[0_6px_0_#15803D] border-2 border-white transition-transform active:translate-y-0.5 cursor-pointer"
              >
                ¡EMPEZAR! (3s)
              </button>
            </div>
          </div>
        )}

        {/* GAME OVER SCREEN */}
        {phase === 'GAME_OVER' && (
          <div className="absolute inset-0 z-30 bg-slate-950/70 flex items-center justify-center p-4">
            <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#FF3B30] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#991B1B] space-y-5">
              <div>
                <div className="text-4xl">💥</div>
                <h2 className="font-cartoon text-3xl sm:text-4xl font-extrabold text-[#DC2626] mt-1">
                  {judgeOutcome === 'HIT_P2'
                    ? '¡Gana Jugador 1 (Azul)!'
                    : judgeOutcome === 'HIT_P1' && playerCount === 2
                      ? '¡Gana Jugador 2 (Rojo)!'
                      : '¡Tocaste un bloque!'}
                </h2>
                <p className="text-sm text-slate-600 font-semibold mt-1">
                  {playerCount === 2 && judgeOutcome === 'HIT_BOTH'
                    ? 'Los dos tocasteis un bloque al terminar la cuenta atrás.'
                    : 'El cronómetro llegó a cero mientras tocabas un bloque.'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-sky-50 border-2 border-sky-200 rounded-2xl p-3">
                  <div className="text-xs font-bold text-sky-700">Rondas superadas</div>
                  <div className="font-cartoon text-3xl font-extrabold text-slate-900 tabular-nums">
                    {rounds}
                  </div>
                </div>
                <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3">
                  <div className="text-xs font-bold text-amber-700">Tu récord</div>
                  <div className="font-cartoon text-3xl font-extrabold text-slate-900 tabular-nums">
                    {bestScore}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={startGame}
                className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#2563EB] to-[#1D4ED8] hover:brightness-110 text-white font-cartoon text-2xl font-extrabold shadow-[0_6px_0_#1E3A8A] border-2 border-white transition-transform active:translate-y-0.5 cursor-pointer"
              >
                ¡JUGAR OTRA VEZ!
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
