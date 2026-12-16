import { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, MousePointer, Pause, Play, RotateCcw, Sparkles, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  drawBonusBubble,
  drawGlowingHand,
  drawHiddenPrizeScene,
  drawSlimeMonster,
  eraseSlimeStroke,
  HIDDEN_PRIZES,
  paintInitialSlimeLayer,
  splatSlimeBlob,
  type SlimeMonsterKind,
} from '../games/limpiaPantalla/slimeCanvasArt';
import type { GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface LimpiaPantallaGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'REVEAL' | 'PAUSED' | 'FINISHED';

interface HandRuntime {
  nx: number;
  ny: number;
  prevNx: number;
  prevNy: number;
  speed: number;
  slap: number;
  active: boolean;
}

interface PopTargetSlot {
  id: number;
  nx: number;
  ny: number;
  stage: 'hidden' | 'rising' | 'up' | 'squished' | 'retreating';
  kind: 'monster' | 'bubble';
  monsterKind: SlimeMonsterKind;
  popAmount: number;
  upTimer: number;
  maxUpTime: number;
  squishTimer: number;
  cooldown: number;
}

interface SlimeProjectile {
  id: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number;
  duration: number;
  active: boolean;
}

interface WipeTrail {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  life: number;
  maxLife: number;
  color: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  life: number;
  maxLife: number;
}

const ROUND_SEC = 45;
const GRID_COLS = 24;
const GRID_ROWS = 14;
const REVEAL_THRESHOLD = 0.88;

// 8 Topo-Loco style pop-up anchors around the playfield (avoiding top HUD bar)
const POPUP_ANCHORS: { nx: number; ny: number }[] = [
  { nx: 0.12, ny: 0.32 },
  { nx: 0.88, ny: 0.32 },
  { nx: 0.11, ny: 0.62 },
  { nx: 0.89, ny: 0.62 },
  { nx: 0.28, ny: 0.78 },
  { nx: 0.72, ny: 0.78 },
  { nx: 0.32, ny: 0.34 },
  { nx: 0.68, ny: 0.34 },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function extractScreenHands(
  pts: MiniSkeletonPoint[] | undefined,
  isDualMode = false,
): {
  left: { nx: number; ny: number } | null;
  right: { nx: number; ny: number } | null;
} {
  if (!pts || pts.length < 7) return { left: null, right: null };

  const lw = pts[5]?.v >= 0.16 ? pts[5] : pts[3]?.v >= 0.22 ? pts[3] : null;
  const rw = pts[6]?.v >= 0.16 ? pts[6] : pts[4]?.v >= 0.22 ? pts[4] : null;

  const ls = pts[1];
  const rs = pts[2];
  const shCenterX = ls?.v >= 0.2 && rs?.v >= 0.2 ? (ls.x + rs.x) * 0.5 : 0.5;
  const shCenterY = ls?.v >= 0.2 && rs?.v >= 0.2 ? (ls.y + rs.y) * 0.5 : 0.44;

  const gainX = isDualMode ? 2.55 : 2.15;
  const offsetX = isDualMode ? 0.55 : 0.9;

  const mapPt = (p: MiniSkeletonPoint) => ({
    nx: clamp(0.5 + (p.x - shCenterX) * gainX + (shCenterX - 0.5) * offsetX, 0.05, 0.95),
    ny: clamp(0.52 + (p.y - shCenterY) * 2.45, 0.14, 0.93),
  });

  return {
    left: lw ? mapPt(lw) : null,
    right: rw ? mapPt(rw) : null,
  };
}

function pickBestHand(
  hands: { left: { nx: number; ny: number } | null; right: { nx: number; ny: number } | null },
  prev: { nx: number; ny: number },
): { nx: number; ny: number } | null {
  if (!hands.left) return hands.right;
  if (!hands.right) return hands.left;
  if (hands.left.ny < hands.right.ny - 0.09) return hands.left;
  if (hands.right.ny < hands.left.ny - 0.09) return hands.right;
  const dL = Math.hypot(hands.left.nx - prev.nx, hands.left.ny - prev.ny);
  const dR = Math.hypot(hands.right.nx - prev.nx, hands.right.ny - prev.ny);
  return dL > dR + 0.02 ? hands.left : hands.right;
}

function createInitialSlots(): PopTargetSlot[] {
  return POPUP_ANCHORS.map((pos, id) => ({
    id,
    nx: pos.nx,
    ny: pos.ny,
    stage: 'hidden',
    kind: 'monster',
    monsterKind: 'purple',
    popAmount: 0,
    upTimer: 0,
    maxUpTime: 2.2,
    squishTimer: 0,
    cooldown: 0.4 + id * 0.18,
  }));
}

function LimpiaPantallaLogoSvg() {
  return (
    <svg
      viewBox="0 0 420 112"
      className="w-52 sm:w-64 h-auto drop-shadow-[0_4px_0_rgba(20,83,45,0.55)]"
      role="img"
      aria-label="¡Limpia la Pantalla!"
    >
      <rect
        x="14"
        y="16"
        width="392"
        height="82"
        rx="24"
        fill="#16A34A"
        stroke="#FFFFFF"
        strokeWidth="5"
      />
      <rect
        x="22"
        y="22"
        width="376"
        height="70"
        rx="18"
        fill="#4ADE80"
      />
      <text
        x="210"
        y="53"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="28"
        fill="#FFFFFF"
        stroke="#14532D"
        strokeWidth="7"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        ¡LIMPIA LA
      </text>
      <text
        x="210"
        y="84"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="34"
        fill="#FACC15"
        stroke="#14532D"
        strokeWidth="8"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        PANTALLA!
      </text>
    </svg>
  );
}

export function LimpiaPantallaGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: LimpiaPantallaGameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const slimeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [combo, setCombo] = useState(0);
  const [cleanPct, setCleanPct] = useState(0);
  const [levelIdx, setLevelIdx] = useState(0);
  const [discoveredCount, setDiscoveredCount] = useState(0);
  const [finishReason, setFinishReason] = useState<'time' | 'hearts'>('time');
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['limpia-pantalla']?.bestScore ?? 0,
  );
  const [handsConnected, setHandsConnected] = useState(false);
  const [cueBanner, setCueBanner] = useState<{
    text: string;
    subtext?: string;
    tone: 'green' | 'gold' | 'red' | 'cyan';
  } | null>(null);

  const phaseRef = useRef<Phase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef<boolean>(externalPaused);
  playerCountRef.current = playerCount;
  onGameStateRef.current = onGameStateChange;
  externalPausedRef.current = externalPaused;

  const telP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const lastSkelP1Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  const lastSkelP2Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  if (telemetryP1) telP1Ref.current = telemetryP1;
  if (telemetryP2) telP2Ref.current = telemetryP2;

  const leftHandRef = useRef<HandRuntime>({
    nx: 0.3,
    ny: 0.6,
    prevNx: 0.3,
    prevNy: 0.6,
    speed: 0,
    slap: 0,
    active: true,
  });
  const rightHandRef = useRef<HandRuntime>({
    nx: 0.7,
    ny: 0.6,
    prevNx: 0.7,
    prevNy: 0.6,
    speed: 0,
    slap: 0,
    active: true,
  });

  const pointerRef = useRef<{
    nx: number;
    ny: number;
    activeAt: number;
    down: boolean;
    clickPending: boolean;
  }>({
    nx: 0.5,
    ny: 0.55,
    activeAt: 0,
    down: false,
    clickPending: false,
  });

  const keyStateRef = useRef({
    a: false,
    d: false,
    w: false,
    s: false,
    left: false,
    right: false,
    up: false,
    down: false,
  });

  const gridRef = useRef<Float32Array>(new Float32Array(GRID_COLS * GRID_ROWS).fill(1));
  const slotsRef = useRef<PopTargetSlot[]>(createInitialSlots());
  const projectilesRef = useRef<SlimeProjectile[]>([]);
  const trailsRef = useRef<WipeTrail[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const nextProjIdRef = useRef(1);

  const remainingRef = useRef(ROUND_SEC);
  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const heartsRef = useRef(3);
  const comboRef = useRef(0);
  const levelIdxRef = useRef(0);
  const discoveredRef = useRef(0);
  const spawnTimerRef = useRef(0.7);
  const revealTimerRef = useRef(0);
  const shakeTimerRef = useRef(0);
  const wipeSfxCooldownRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const cueTimerRef = useRef<number | null>(null);

  const showBanner = useCallback(
    (text: string, tone: 'green' | 'gold' | 'red' | 'cyan', subtext?: string, ms = 950) => {
      setCueBanner({ text, subtext, tone });
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
      cueTimerRef.current = window.setTimeout(() => {
        setCueBanner(null);
      }, ms);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    };
  }, []);

  // Subscribe to camera telemetry bus
  useEffect(() => {
    const syncTel = (pkt: TelemetryPacket) => {
      const now = performance.now();
      if (pkt.playerSlot === 2) {
        telP2Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 7) {
          lastSkelP2Ref.current = { pts: pkt.skeleton, at: now };
        }
      } else {
        telP1Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 7) {
          lastSkelP1Ref.current = { pts: pkt.skeleton, at: now };
        }
        if (pkt.p2?.skeleton && pkt.p2.skeleton.length >= 7) {
          lastSkelP2Ref.current = { pts: pkt.p2.skeleton, at: now };
        }
      }
    };

    const e1 = liveTelemetryBus.getLatest(1);
    if (e1) syncTel(e1);
    const e2 = liveTelemetryBus.getLatest(2);
    if (e2) syncTel(e2);
    return liveTelemetryBus.subscribeTelemetry(syncTel);
  }, []);

  const resetSlimeLayer = useCallback(() => {
    gridRef.current.fill(1);
    setCleanPct(0);
    const slimeCanvas = slimeCanvasRef.current;
    if (slimeCanvas && slimeCanvas.width > 0 && slimeCanvas.height > 0) {
      const sCtx = slimeCanvas.getContext('2d');
      if (sCtx) paintInitialSlimeLayer(sCtx, slimeCanvas.width, slimeCanvas.height);
    }
  }, []);

  const finishGame = useCallback((reason: 'time' | 'hearts') => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');
    setFinishReason(reason);

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const totalScore =
        score1Ref.current + (playerCountRef.current === 2 ? score2Ref.current : 0);
      const res = recordMokoGameResult({
        game: 'limpia-pantalla',
        score: totalScore,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records['limpia-pantalla']?.bestScore ?? totalScore);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: 'limpia-pantalla',
        status: 'FINISHED',
        jumps: score1Ref.current,
        jumpsP2: score2Ref.current,
        remainingSec: Math.max(0, Math.ceil(remainingRef.current)),
        durationSec: ROUND_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const startGameImmediate = useCallback(() => {
    remainingRef.current = ROUND_SEC;
    score1Ref.current = 0;
    score2Ref.current = 0;
    heartsRef.current = 3;
    comboRef.current = 0;
    levelIdxRef.current = 0;
    discoveredRef.current = 0;
    spawnTimerRef.current = 0.55;
    revealTimerRef.current = 0;
    shakeTimerRef.current = 0;
    recordedFinishRef.current = false;

    slotsRef.current = createInitialSlots();
    projectilesRef.current = [];
    trailsRef.current = [];
    particlesRef.current = [];
    resetSlimeLayer();

    setRemainingSec(ROUND_SEC);
    setScoreP1(0);
    setScoreP2(0);
    setHearts(3);
    setCombo(0);
    setLevelIdx(0);
    setDiscoveredCount(0);
    setCueBanner(null);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: 'limpia-pantalla',
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: 0,
      remainingSec: ROUND_SEC,
      durationSec: ROUND_SEC,
      playerCount: playerCountRef.current,
    });
  }, [resetSlimeLayer]);

  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: startGameImmediate,
    externalPaused,
  });

  const startGame = useCallback(() => {
    if (!isCountingDown) {
      beginCountdown();
    }
  }, [beginCountdown, isCountingDown]);

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startGame();
      }
    },
  });

  const togglePause = useCallback(() => {
    if (phaseRef.current === 'PLAYING') {
      phaseRef.current = 'PAUSED';
      setPhase('PAUSED');
    } else if (phaseRef.current === 'PAUSED') {
      phaseRef.current = 'PLAYING';
      setPhase('PLAYING');
    }
  }, []);

  useEffect(() => {
    onGameStateRef.current?.({
      game: 'limpia-pantalla',
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED' || phaseRef.current === 'REVEAL'
          ? 'PLAYING'
          : phaseRef.current,
      countdownSec: countdownSec ?? undefined,
      jumps: score1Ref.current,
      jumpsP2: playerCount === 2 ? score2Ref.current : undefined,
      remainingSec: Math.max(0, Math.ceil(remainingRef.current)),
      durationSec: ROUND_SEC,
      playerCount,
    });
  }, [playerCount, isCountingDown, countdownSec, phase]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
          e.preventDefault();
          startGame();
          return;
        }
        if (phaseRef.current === 'PLAYING' && e.code === 'Space') {
          e.preventDefault();
          pointerRef.current.clickPending = true;
          return;
        }
      }
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'PAUSED') {
          togglePause();
          return;
        }
      }
      if (phaseRef.current === 'PLAYING' && e.key >= '1' && e.key <= '8') {
        const idx = Number(e.key) - 1;
        const pos = POPUP_ANCHORS[idx];
        if (pos) {
          rightHandRef.current.nx = pos.nx;
          rightHandRef.current.ny = pos.ny;
          rightHandRef.current.slap = 1;
          pointerRef.current.clickPending = true;
        }
      }

      if (e.key === 'a' || e.key === 'A') keyStateRef.current.a = true;
      if (e.key === 'd' || e.key === 'D') keyStateRef.current.d = true;
      if (e.key === 'w' || e.key === 'W') keyStateRef.current.w = true;
      if (e.key === 's' || e.key === 'S') keyStateRef.current.s = true;
      if (e.key === 'ArrowLeft') keyStateRef.current.left = true;
      if (e.key === 'ArrowRight') keyStateRef.current.right = true;
      if (e.key === 'ArrowUp') keyStateRef.current.up = true;
      if (e.key === 'ArrowDown') keyStateRef.current.down = true;
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'a' || e.key === 'A') keyStateRef.current.a = false;
      if (e.key === 'd' || e.key === 'D') keyStateRef.current.d = false;
      if (e.key === 'w' || e.key === 'W') keyStateRef.current.w = false;
      if (e.key === 's' || e.key === 'S') keyStateRef.current.s = false;
      if (e.key === 'ArrowLeft') keyStateRef.current.left = false;
      if (e.key === 'ArrowRight') keyStateRef.current.right = false;
      if (e.key === 'ArrowUp') keyStateRef.current.up = false;
      if (e.key === 'ArrowDown') keyStateRef.current.down = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startGame, togglePause]);

  // Main 2D Canvas Engine: Slime Wipe + Monster Popups + Hidden Drawing Reveal
  useEffect(() => {
    const container = containerRef.current;
    const displayCanvas = displayCanvasRef.current;
    if (!container || !displayCanvas) return;

    const slimeCanvas = document.createElement('canvas');
    slimeCanvasRef.current = slimeCanvas;

    let canvasW = 0;
    let canvasH = 0;

    const syncCanvasSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(320, Math.round(rect.width * dpr));
      const nextH = Math.max(240, Math.round(rect.height * dpr));
      if (nextW === canvasW && nextH === canvasH) return;

      const prevCopy =
        canvasW > 0 && canvasH > 0 ? document.createElement('canvas') : null;
      if (prevCopy) {
        prevCopy.width = canvasW;
        prevCopy.height = canvasH;
        const pCtx = prevCopy.getContext('2d');
        if (pCtx) pCtx.drawImage(slimeCanvas, 0, 0);
      }

      canvasW = nextW;
      canvasH = nextH;
      displayCanvas.width = nextW;
      displayCanvas.height = nextH;
      slimeCanvas.width = nextW;
      slimeCanvas.height = nextH;

      const sCtx = slimeCanvas.getContext('2d');
      if (sCtx) {
        if (prevCopy) {
          sCtx.drawImage(prevCopy, 0, 0, nextW, nextH);
        } else {
          paintInitialSlimeLayer(sCtx, nextW, nextH);
        }
      }
    };

    syncCanvasSize();
    const ro = new ResizeObserver(syncCanvasSize);
    ro.observe(container);

    const addPoints = (side: 'left' | 'right', pts: number) => {
      if (playerCountRef.current === 2 && side === 'right') {
        score2Ref.current += pts;
        setScoreP2(score2Ref.current);
      } else {
        score1Ref.current += pts;
        setScoreP1(score1Ref.current);
      }
    };

    const spawnParticles = (
      x: number,
      y: number,
      count: number,
      colors: string[],
      speedScale = 1,
    ) => {
      const list = particlesRef.current;
      for (let i = 0; i < count; i++) {
        if (list.length > 160) list.shift();
        const ang = Math.random() * Math.PI * 2;
        const spd = (80 + Math.random() * 240) * speedScale;
        list.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 40,
          radius: 4 + Math.random() * 6,
          color: colors[i % colors.length],
          life: 0.45 + Math.random() * 0.25,
          maxLife: 0.7,
        });
      }
    };

    const computeCleanFraction = (): number => {
      const grid = gridRef.current;
      let slimeSum = 0;
      for (let i = 0; i < grid.length; i++) {
        slimeSum += grid[i];
      }
      return clamp(1 - slimeSum / grid.length, 0, 1);
    };

    const applySlimeClearArea = (
      nx0: number,
      ny0: number,
      nx1: number,
      ny1: number,
      normRadius: number,
      side: 'left' | 'right',
    ) => {
      const sCtx = slimeCanvas.getContext('2d');
      if (sCtx && canvasW > 0 && canvasH > 0) {
        eraseSlimeStroke(
          sCtx,
          nx0 * canvasW,
          ny0 * canvasH,
          nx1 * canvasW,
          ny1 * canvasH,
          normRadius * Math.min(canvasW, canvasH),
        );
      }

      const grid = gridRef.current;
      let clearedDelta = 0;
      const steps = 3;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const cx = nx0 + (nx1 - nx0) * t;
        const cy = ny0 + (ny1 - ny0) * t;

        const minCol = Math.max(0, Math.floor((cx - normRadius * 1.1) * GRID_COLS));
        const maxCol = Math.min(GRID_COLS - 1, Math.ceil((cx + normRadius * 1.1) * GRID_COLS));
        const minRow = Math.max(0, Math.floor((cy - normRadius * 1.1) * GRID_ROWS));
        const maxRow = Math.min(GRID_ROWS - 1, Math.ceil((cy + normRadius * 1.1) * GRID_ROWS));

        for (let r = minRow; r <= maxRow; r++) {
          const cellY = (r + 0.5) / GRID_ROWS;
          for (let c = minCol; c <= maxCol; c++) {
            const cellX = (c + 0.5) / GRID_COLS;
            const d = Math.hypot((cellX - cx) * (GRID_COLS / GRID_ROWS) * 0.62, cellY - cy);
            if (d <= normRadius * 1.12) {
              const idx = r * GRID_COLS + c;
              const prevVal = grid[idx];
              if (prevVal > 0.02) {
                const factor = d < normRadius * 0.7 ? 1 : 0.6;
                const nextVal = Math.max(0, prevVal - factor);
                clearedDelta += prevVal - nextVal;
                grid[idx] = nextVal;
              }
            }
          }
        }
      }

      if (clearedDelta > 0.08) {
        const wipePts = Math.max(1, Math.round(clearedDelta * 12));
        addPoints(side, wipePts);
      }
    };

    const applySlimeSplat = (nx: number, ny: number, normRadius: number) => {
      const sCtx = slimeCanvas.getContext('2d');
      if (sCtx && canvasW > 0 && canvasH > 0) {
        splatSlimeBlob(
          sCtx,
          nx * canvasW,
          ny * canvasH,
          normRadius * Math.min(canvasW, canvasH),
        );
      }

      const grid = gridRef.current;
      for (let r = 0; r < GRID_ROWS; r++) {
        const cellY = (r + 0.5) / GRID_ROWS;
        for (let c = 0; c < GRID_COLS; c++) {
          const cellX = (c + 0.5) / GRID_COLS;
          const d = Math.hypot((cellX - nx) * (GRID_COLS / GRID_ROWS) * 0.62, cellY - ny);
          if (d <= normRadius * 1.05) {
            const idx = r * GRID_COLS + c;
            grid[idx] = Math.min(1, grid[idx] + 0.92);
          }
        }
      }
    };

    const spawnPopupTarget = () => {
      const slots = slotsRef.current;
      const available = slots.filter((s) => s.stage === 'hidden' && s.cooldown <= 0);
      if (available.length === 0) return;

      const pick = available[Math.floor(Math.random() * available.length)];
      const pace = clamp(levelIdxRef.current * 0.16, 0, 0.45);
      const isBubble = Math.random() < 0.25;

      pick.kind = isBubble ? 'bubble' : 'monster';
      const roll = Math.random();
      pick.monsterKind = roll < 0.15 ? 'gold' : roll < 0.5 ? 'orange' : 'purple';
      pick.stage = 'rising';
      pick.popAmount = 0.04;
      pick.upTimer = 0;
      pick.squishTimer = 0;
      pick.maxUpTime = isBubble
        ? 2.15
        : pick.monsterKind === 'gold'
          ? clamp(1.7 - pace, 1.15, 1.75)
          : clamp(2.4 - pace, 1.5, 2.4);
    };

    const triggerRevealRound = () => {
      phaseRef.current = 'REVEAL';
      setPhase('REVEAL');
      revealTimerRef.current = 1.95;

      gridRef.current.fill(0);
      setCleanPct(100);
      const sCtx = slimeCanvas.getContext('2d');
      if (sCtx) sCtx.clearRect(0, 0, canvasW, canvasH);

      projectilesRef.current = [];
      for (const s of slotsRef.current) {
        s.stage = 'hidden';
        s.popAmount = 0;
      }

      const prize = HIDDEN_PRIZES[levelIdxRef.current % HIDDEN_PRIZES.length];
      discoveredRef.current += 1;
      setDiscoveredCount(discoveredRef.current);

      const bonusPts = 300 + levelIdxRef.current * 100;
      score1Ref.current += bonusPts;
      setScoreP1(score1Ref.current);

      if (heartsRef.current < 3) {
        heartsRef.current += 1;
        setHearts(heartsRef.current);
      }
      remainingRef.current = Math.min(60, remainingRef.current + 8);
      setRemainingSec(Math.ceil(remainingRef.current));

      spawnParticles(
        canvasW * 0.5,
        canvasH * 0.5,
        42,
        ['#FACC15', '#38BDF8', '#4ADE80', '#EC4899', '#FFFFFF'],
        1.45,
      );
      soundFx.playRevealSuccess();
      showBanner(
        `¡DESCUBIERTO! ${prize.emoji} ${prize.title}`,
        'gold',
        `+${bonusPts} pts · +8s · +1 ❤️`,
        1850,
      );
    };

    let rafId = 0;
    let prevTs = performance.now();
    let uiSyncAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;
      const nowSec = now / 1000;

      syncCanvasSize();

      // 1. Update Hands from Camera Pose Skeleton or Mouse/Touch/Keyboard
      const isDual = playerCountRef.current === 2;
      const p1Fresh =
        lastSkelP1Ref.current && now - lastSkelP1Ref.current.at <= 680
          ? lastSkelP1Ref.current.pts
          : undefined;
      const p2Fresh =
        lastSkelP2Ref.current && now - lastSkelP2Ref.current.at <= 680
          ? lastSkelP2Ref.current.pts
          : undefined;

      const h1 = extractScreenHands(p1Fresh, isDual);
      const h2 = extractScreenHands(p2Fresh, isDual);
      const hasCamHands = Boolean(
        h1.left || h1.right || (isDual && (h2.left || h2.right)),
      );

      const smooth = 1 - Math.exp(-24 * dt);
      leftHandRef.current.prevNx = leftHandRef.current.nx;
      leftHandRef.current.prevNy = leftHandRef.current.ny;
      rightHandRef.current.prevNx = rightHandRef.current.nx;
      rightHandRef.current.prevNy = rightHandRef.current.ny;

      if (isDual) {
        const best1 = pickBestHand(h1, leftHandRef.current);
        const best2 = pickBestHand(h2, rightHandRef.current);
        if (best1) {
          leftHandRef.current.nx += (best1.nx - leftHandRef.current.nx) * smooth;
          leftHandRef.current.ny += (best1.ny - leftHandRef.current.ny) * smooth;
          leftHandRef.current.active = true;
        }
        if (best2) {
          rightHandRef.current.nx += (best2.nx - rightHandRef.current.nx) * smooth;
          rightHandRef.current.ny += (best2.ny - rightHandRef.current.ny) * smooth;
          rightHandRef.current.active = true;
        }
      } else if (h1.left || h1.right) {
        if (h1.left) {
          leftHandRef.current.nx += (h1.left.nx - leftHandRef.current.nx) * smooth;
          leftHandRef.current.ny += (h1.left.ny - leftHandRef.current.ny) * smooth;
          leftHandRef.current.active = true;
        }
        if (h1.right) {
          rightHandRef.current.nx += (h1.right.nx - rightHandRef.current.nx) * smooth;
          rightHandRef.current.ny += (h1.right.ny - rightHandRef.current.ny) * smooth;
          rightHandRef.current.active = true;
        }
      } else if (now - pointerRef.current.activeAt < 3500) {
        rightHandRef.current.nx += (pointerRef.current.nx - rightHandRef.current.nx) * 0.65;
        rightHandRef.current.ny += (pointerRef.current.ny - rightHandRef.current.ny) * 0.65;
        rightHandRef.current.active = true;

        // Mirror gentle helper left hand when using mouse
        leftHandRef.current.nx +=
          (clamp(1 - pointerRef.current.nx, 0.08, 0.92) - leftHandRef.current.nx) * 0.16;
        leftHandRef.current.ny += (pointerRef.current.ny - leftHandRef.current.ny) * 0.16;
        leftHandRef.current.active = true;
      }

      // Keyboard movement fallback
      const ks = keyStateRef.current;
      const kSpd = 0.85 * dt;
      if (ks.a) leftHandRef.current.nx = clamp(leftHandRef.current.nx - kSpd, 0.05, 0.95);
      if (ks.d) leftHandRef.current.nx = clamp(leftHandRef.current.nx + kSpd, 0.05, 0.95);
      if (ks.w) leftHandRef.current.ny = clamp(leftHandRef.current.ny - kSpd, 0.14, 0.93);
      if (ks.s) leftHandRef.current.ny = clamp(leftHandRef.current.ny + kSpd, 0.14, 0.93);
      if (ks.left) rightHandRef.current.nx = clamp(rightHandRef.current.nx - kSpd, 0.05, 0.95);
      if (ks.right) rightHandRef.current.nx = clamp(rightHandRef.current.nx + kSpd, 0.05, 0.95);
      if (ks.up) rightHandRef.current.ny = clamp(rightHandRef.current.ny - kSpd, 0.14, 0.93);
      if (ks.down) rightHandRef.current.ny = clamp(rightHandRef.current.ny + kSpd, 0.14, 0.93);

      leftHandRef.current.speed =
        Math.hypot(
          leftHandRef.current.nx - leftHandRef.current.prevNx,
          leftHandRef.current.ny - leftHandRef.current.prevNy,
        ) / dt;
      rightHandRef.current.speed =
        Math.hypot(
          rightHandRef.current.nx - rightHandRef.current.prevNx,
          rightHandRef.current.ny - rightHandRef.current.prevNy,
        ) / dt;

      if (pointerRef.current.clickPending) {
        pointerRef.current.clickPending = false;
        rightHandRef.current.slap = 1;
      }
      leftHandRef.current.slap = Math.max(0, leftHandRef.current.slap - dt * 4.5);
      rightHandRef.current.slap = Math.max(0, rightHandRef.current.slap - dt * 4.5);

      wipeSfxCooldownRef.current = Math.max(0, wipeSfxCooldownRef.current - dt);
      shakeTimerRef.current = Math.max(0, shakeTimerRef.current - dt);

      // 2. Active Gameplay Loop
      const curPhase = phaseRef.current;
      if (curPhase === 'PLAYING' && !externalPausedRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        if (remainingRef.current <= 0) {
          setRemainingSec(0);
          finishGame('time');
        } else {
          // A. Wipe Slime with fast arm movement (camera hands OR pointer swipe/keyboard)
          const handsList: { side: 'left' | 'right'; h: HandRuntime }[] = [
            { side: 'left', h: leftHandRef.current },
            { side: 'right', h: rightHandRef.current },
          ];

          for (const { side, h } of handsList) {
            const movedDist = Math.hypot(h.nx - h.prevNx, h.ny - h.prevNy);
            const isWiping =
              (hasCamHands && h.speed > 0.14) ||
              (!hasCamHands &&
                (side === 'right' || movedDist > 0.004) &&
                (pointerRef.current.down ||
                  h.slap > 0.3 ||
                  h.speed > 0.16));

            if (isWiping && movedDist > 0.002) {
              const speedFactor = clamp(h.speed / 1.4, 0.25, 1.35);
              const wipeRadius = 0.068 + speedFactor * 0.045;
              applySlimeClearArea(h.prevNx, h.prevNy, h.nx, h.ny, wipeRadius, side);

              // Glowing wipe streak trail (matching the screenshot's luminous diagonal streak!)
              if (h.speed > 0.28) {
                trailsRef.current.push({
                  x0: h.prevNx * canvasW,
                  y0: h.prevNy * canvasH,
                  x1: h.nx * canvasW,
                  y1: h.ny * canvasH,
                  life: 0.26,
                  maxLife: 0.26,
                  color:
                    isDual && side === 'right'
                      ? '#FB7185'
                      : speedFactor > 0.85
                        ? '#FEF08A'
                        : '#38BDF8',
                });
                if (trailsRef.current.length > 36) trailsRef.current.shift();

                if (Math.random() < 0.42) {
                  spawnParticles(
                    h.nx * canvasW,
                    h.ny * canvasH,
                    2,
                    ['#BEF264', '#E0F2FE', '#FEF08A'],
                    0.55,
                  );
                }

                if (wipeSfxCooldownRef.current <= 0) {
                  wipeSfxCooldownRef.current = 0.13;
                  soundFx.playSlimeWipe();
                }
              }
            }
          }

          // B. Topo-Loco style Slime Monster & Bubble Spawner
          const slots = slotsRef.current;
          const activeCount = slots.filter((s) => s.stage !== 'hidden').length;
          const maxConcurrent = levelIdxRef.current >= 2 ? 3 : 2;
          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0 && activeCount < maxConcurrent) {
            spawnPopupTarget();
            const pace = clamp(1 - levelIdxRef.current * 0.12, 0.55, 1);
            spawnTimerRef.current = (0.75 + Math.random() * 0.65) * pace;
          }

          for (let i = 0; i < slots.length; i++) {
            const s = slots[i];
            s.cooldown = Math.max(0, s.cooldown - dt);

            if (s.stage === 'rising') {
              s.popAmount = Math.min(1, s.popAmount + dt * 6.5);
              if (s.popAmount >= 1) s.stage = 'up';
            } else if (s.stage === 'up') {
              s.upTimer += dt;
              if (s.upTimer >= s.maxUpTime) {
                if (s.kind === 'monster') {
                  // Monster shoots a slime bomb onto the screen!
                  projectilesRef.current.push({
                    id: nextProjIdRef.current++,
                    startX: s.nx,
                    startY: s.ny,
                    targetX: clamp(0.2 + Math.random() * 0.6, 0.18, 0.82),
                    targetY: clamp(0.28 + Math.random() * 0.48, 0.25, 0.78),
                    progress: 0,
                    duration: 0.72,
                    active: true,
                  });
                }
                s.stage = 'retreating';
              }
            } else if (s.stage === 'squished') {
              s.squishTimer -= dt;
              if (s.squishTimer <= 0) {
                s.stage = 'retreating';
              }
            } else if (s.stage === 'retreating') {
              s.popAmount = Math.max(0, s.popAmount - dt * 6);
              if (s.popAmount <= 0) {
                s.stage = 'hidden';
                s.cooldown = 0.6 + Math.random() * 0.8;
              }
            }

            // Check hand collision against popped target (touch/swipe/slap)
            if ((s.stage === 'rising' || s.stage === 'up') && s.popAmount >= 0.45) {
              const hitRadius = 0.105;
              const dL = Math.hypot(
                (leftHandRef.current.nx - s.nx) * 1.45,
                leftHandRef.current.ny - s.ny,
              );
              const dR = Math.hypot(
                (rightHandRef.current.nx - s.nx) * 1.45,
                rightHandRef.current.ny - s.ny,
              );

              const hitByL = dL < hitRadius && (hasCamHands || leftHandRef.current.speed > 0.12);
              const hitByR =
                dR < hitRadius &&
                (hasCamHands ||
                  rightHandRef.current.slap > 0.2 ||
                  rightHandRef.current.speed > 0.08 ||
                  pointerRef.current.down);

              if (hitByL || hitByR) {
                const winnerSide: 'left' | 'right' =
                  hitByL && (!hitByR || dL < dR) ? 'left' : 'right';

                s.stage = 'squished';
                s.squishTimer = 0.3;

                if (s.kind === 'bubble') {
                  comboRef.current += 1;
                  setCombo(comboRef.current);
                  const pts = 75 * Math.min(4, comboRef.current);
                  addPoints(winnerSide, pts);
                  applySlimeClearArea(s.nx, s.ny, s.nx, s.ny, 0.22, winnerSide);
                  spawnParticles(
                    s.nx * canvasW,
                    s.ny * canvasH,
                    18,
                    ['#38BDF8', '#FACC15', '#FFFFFF'],
                    1.15,
                  );
                  soundFx.playFruitPop();
                  showBanner(`¡BURBUJA TURBO! +${pts}`, 'cyan');
                } else {
                  comboRef.current += 1;
                  setCombo(comboRef.current);
                  const basePts = s.monsterKind === 'gold' ? 120 : 50;
                  const mult = Math.min(5, comboRef.current);
                  const pts = basePts * mult;
                  addPoints(winnerSide, pts);

                  if (s.monsterKind === 'gold') {
                    applySlimeClearArea(s.nx, s.ny, s.nx, s.ny, 0.2, winnerSide);
                  }

                  spawnParticles(
                    s.nx * canvasW,
                    s.ny * canvasH,
                    16,
                    s.monsterKind === 'gold'
                      ? ['#FACC15', '#FEF08A', '#FFFFFF']
                      : ['#C084FC', '#F97316', '#FFFFFF'],
                    1.1,
                  );
                  soundFx.playMonsterBonk();
                  showBanner(
                    comboRef.current >= 2
                      ? `¡MONSTRUO FUERA! x${comboRef.current}`
                      : '¡ZASCA! +50',
                    s.monsterKind === 'gold' ? 'gold' : 'green',
                  );
                }
              }
            }
          }

          // C. Flying Slime Projectiles (interceptable or splat!)
          const projs = projectilesRef.current;
          for (let i = projs.length - 1; i >= 0; i--) {
            const p = projs[i];
            if (!p.active) {
              projs.splice(i, 1);
              continue;
            }
            p.progress += dt / p.duration;
            const curX = p.startX + (p.targetX - p.startX) * p.progress;
            const curY =
              p.startY +
              (p.targetY - p.startY) * p.progress -
              Math.sin(p.progress * Math.PI) * 0.16;

            // Check mid-air slap intercept!
            const dL = Math.hypot((leftHandRef.current.nx - curX) * 1.45, leftHandRef.current.ny - curY);
            const dR = Math.hypot((rightHandRef.current.nx - curX) * 1.45, rightHandRef.current.ny - curY);
            if (dL < 0.095 || dR < 0.095) {
              p.active = false;
              const side = dL < dR ? 'left' : 'right';
              addPoints(side, 40);
              spawnParticles(
                curX * canvasW,
                curY * canvasH,
                12,
                ['#84F72C', '#FFFFFF', '#38BDF8'],
                1.0,
              );
              soundFx.playFruitPop();
              showBanner('¡SLIME BLOQUEADO! +40', 'cyan');
              continue;
            }

            if (p.progress >= 1) {
              p.active = false;
              applySlimeSplat(p.targetX, p.targetY, 0.21);
              comboRef.current = 0;
              setCombo(0);
              heartsRef.current = Math.max(0, heartsRef.current - 1);
              setHearts(heartsRef.current);
              shakeTimerRef.current = 0.28;
              spawnParticles(
                p.targetX * canvasW,
                p.targetY * canvasH,
                16,
                ['#65E816', '#22C55E', '#BEF264'],
                1.05,
              );
              soundFx.playSlimeSplat();
              showBanner('¡SPLASH! ¡Te han manchado!', 'red');

              if (heartsRef.current <= 0) {
                finishGame('hearts');
                break;
              }
            }
          }

          // D. Check Discovery Threshold
          const frac = computeCleanFraction();
          if (frac >= REVEAL_THRESHOLD) {
            triggerRevealRound();
          }
        }
      } else if (curPhase === 'REVEAL' && !externalPausedRef.current) {
        revealTimerRef.current -= dt;
        if (revealTimerRef.current <= 0) {
          levelIdxRef.current += 1;
          setLevelIdx(levelIdxRef.current);
          resetSlimeLayer();
          slotsRef.current = createInitialSlots();
          spawnTimerRef.current = 0.55;
          phaseRef.current = 'PLAYING';
          setPhase('PLAYING');
          soundFx.playCountdownTick();
        }
      }

      // Update trails & particles
      for (let i = trailsRef.current.length - 1; i >= 0; i--) {
        trailsRef.current[i].life -= dt;
        if (trailsRef.current[i].life <= 0) trailsRef.current.splice(i, 1);
      }
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const pt = particlesRef.current[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          particlesRef.current.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 320 * dt;
      }

      // 3. Render Full Composite Frame
      const dCtx = displayCanvas.getContext('2d');
      if (dCtx && canvasW > 0 && canvasH > 0) {
        dCtx.save();
        if (shakeTimerRef.current > 0) {
          const mag = (shakeTimerRef.current / 0.28) * 10;
          dCtx.translate(
            (Math.random() - 0.5) * mag,
            (Math.random() - 0.5) * mag,
          );
        }

        const currentPrize = HIDDEN_PRIZES[levelIdxRef.current % HIDDEN_PRIZES.length];
        drawHiddenPrizeScene(dCtx, canvasW, canvasH, currentPrize.id, nowSec);

        // Draw Slime Coating on top
        dCtx.drawImage(slimeCanvas, 0, 0);

        // Draw luminous fast-wipe slash streaks
        for (const tr of trailsRef.current) {
          const alpha = clamp(tr.life / tr.maxLife, 0, 1);
          dCtx.save();
          dCtx.globalAlpha = alpha * 0.92;
          dCtx.strokeStyle = tr.color;
          dCtx.lineCap = 'round';
          dCtx.lineWidth = Math.max(8, Math.min(canvasW, canvasH) * 0.025) * alpha;
          dCtx.shadowColor = tr.color;
          dCtx.shadowBlur = 16;
          dCtx.beginPath();
          dCtx.moveTo(tr.x0, tr.y0);
          dCtx.lineTo(tr.x1, tr.y1);
          dCtx.stroke();
          dCtx.restore();
        }

        // Draw Topo-Loco style Pop-Up Monsters & Bonus Bubbles
        const baseR = Math.min(canvasW, canvasH) * 0.088;
        for (const s of slotsRef.current) {
          if (s.stage === 'hidden') continue;
          const sx = s.nx * canvasW;
          const sy = s.ny * canvasH;
          if (s.kind === 'bubble') {
            drawBonusBubble(dCtx, sx, sy, baseR * 0.85, s.popAmount, nowSec);
          } else {
            drawSlimeMonster(
              dCtx,
              sx,
              sy,
              baseR,
              s.monsterKind,
              s.upTimer / s.maxUpTime,
              s.popAmount,
              s.stage === 'squished',
              nowSec,
            );
          }
        }

        // Draw Flying Slime Projectiles
        for (const p of projectilesRef.current) {
          const curX = p.startX + (p.targetX - p.startX) * p.progress;
          const curY =
            p.startY +
            (p.targetY - p.startY) * p.progress -
            Math.sin(p.progress * Math.PI) * 0.16;
          const px = curX * canvasW;
          const py = curY * canvasH;
          const pr = Math.min(canvasW, canvasH) * (0.042 + Math.sin(p.progress * Math.PI) * 0.025);

          dCtx.save();
          dCtx.fillStyle = '#65E816';
          dCtx.strokeStyle = '#FFFFFF';
          dCtx.lineWidth = 4;
          dCtx.shadowColor = '#22C55E';
          dCtx.shadowBlur = 14;
          dCtx.beginPath();
          dCtx.arc(px, py, pr, 0, Math.PI * 2);
          dCtx.fill();
          dCtx.stroke();
          dCtx.fillStyle = 'rgba(255,255,255,0.6)';
          dCtx.beginPath();
          dCtx.arc(px - pr * 0.3, py - pr * 0.3, pr * 0.25, 0, Math.PI * 2);
          dCtx.fill();
          dCtx.restore();
        }

        // Draw Particles
        for (const pt of particlesRef.current) {
          const alpha = clamp(pt.life / pt.maxLife, 0, 1);
          dCtx.save();
          dCtx.globalAlpha = alpha;
          dCtx.fillStyle = pt.color;
          dCtx.beginPath();
          dCtx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
          dCtx.fill();
          dCtx.restore();
        }

        // Draw Glowing Cartoon Hands
        const handRadius = Math.min(canvasW, canvasH) * 0.072;
        if (leftHandRef.current.active) {
          drawGlowingHand(
            dCtx,
            leftHandRef.current.nx * canvasW,
            leftHandRef.current.ny * canvasH,
            handRadius,
            'blue',
            clamp(leftHandRef.current.speed / 1.5, 0, 1),
            leftHandRef.current.slap,
            true,
          );
        }
        if (rightHandRef.current.active) {
          drawGlowingHand(
            dCtx,
            rightHandRef.current.nx * canvasW,
            rightHandRef.current.ny * canvasH,
            handRadius,
            isDual ? 'red' : 'blue',
            clamp(rightHandRef.current.speed / 1.5, 0, 1),
            rightHandRef.current.slap,
            false,
          );
        }

        dCtx.restore();
      }

      // 4. Periodic React HUD Sync
      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.12) {
        uiSyncAccum = 0;
        setHandsConnected(hasCamHands);
        const pctInt = Math.min(100, Math.round((computeCleanFraction() / REVEAL_THRESHOLD) * 100));
        setCleanPct(pctInt);
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'REVEAL') {
          const ceilSec = Math.max(0, Math.ceil(remainingRef.current));
          setRemainingSec(ceilSec);
          onGameStateRef.current?.({
            game: 'limpia-pantalla',
            status: 'PLAYING',
            jumps: score1Ref.current,
            jumpsP2: score2Ref.current,
            remainingSec: ceilSec,
            durationSec: ROUND_SEC,
            playerCount: playerCountRef.current,
          });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const unregisterCleanup = registerMemoryCleanup(() => {
      cancelAnimationFrame(rafId);
    });

    return () => {
      cancelAnimationFrame(rafId);
      unregisterCleanup();
      ro.disconnect();
      slimeCanvasRef.current = null;
    };
  }, [finishGame, resetSlimeLayer, showBanner]);

  const updatePointer = (
    clientX: number,
    clientY: number,
    rect: DOMRect,
    down: boolean,
    click: boolean,
  ) => {
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clamp((clientX - rect.left) / rect.width, 0.04, 0.96);
    const ny = clamp((clientY - rect.top) / rect.height, 0.08, 0.94);
    pointerRef.current = {
      nx,
      ny,
      activeAt: performance.now(),
      down,
      clickPending: click || pointerRef.current.clickPending,
    };
  };

  const totalScore = scoreP1 + (playerCount === 2 ? scoreP2 : 0);
  const currentPrize = HIDDEN_PRIZES[levelIdx % HIDDEN_PRIZES.length];

  return (
    <div
      ref={containerRef}
      onPointerMove={(e) =>
        updatePointer(
          e.clientX,
          e.clientY,
          e.currentTarget.getBoundingClientRect(),
          e.buttons > 0 || e.pointerType === 'touch',
          false,
        )
      }
      onPointerDown={(e) =>
        updatePointer(
          e.clientX,
          e.clientY,
          e.currentTarget.getBoundingClientRect(),
          true,
          true,
        )
      }
      onPointerUp={(e) =>
        updatePointer(
          e.clientX,
          e.clientY,
          e.currentTarget.getBoundingClientRect(),
          false,
          false,
        )
      }
      onPointerCancel={() => {
        pointerRef.current.down = false;
      }}
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#16A34A] overflow-hidden select-none touch-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-[#65E816]/80 bg-[#16A34A] shadow-2xl select-none touch-none'
      }
    >
      {/* Interactive Dual-Layer Cartoon + Slime + Monster Canvas */}
      <canvas ref={displayCanvasRef} className="absolute inset-0 w-full h-full block" />

      {/* TOP HUD (Blue Star Points + Stopwatch + 3 Red Hearts + Pause) */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-20 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Gold Star + PUNTOS Capsule */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2.5 pr-5 py-1 shadow-[0_5px_0_#002280]">
            <svg viewBox="0 0 40 40" className="w-8 h-8 sm:w-10 sm:h-10 drop-shadow" aria-hidden="true">
              <polygon
                points="20,3 25,14 37,15 28,23 30,36 20,30 10,36 12,23 3,15 15,14"
                fill="#FACC15"
                stroke="#B45309"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            </svg>
            <div className="leading-none text-center">
              <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-white">
                Puntos
              </div>
              <div
                className="font-cartoon tabular-nums text-2xl sm:text-4xl font-bold text-[#FDE047] leading-none"
                style={{ textShadow: '0 2px 0 #002280' }}
              >
                {scoreP1}
              </div>
            </div>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[3px] border-[#FCA5A5] rounded-full pl-2 pr-4 py-1 shadow-[0_5px_0_#7F1D1D]">
              <div className="scale-90 -my-2 -ml-1">
                <RedHudHead />
              </div>
              <div className="leading-none text-center">
                <div className="font-cartoon text-[10px] font-bold uppercase text-rose-100">
                  J2
                </div>
                <div
                  className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white leading-none"
                  style={{ textShadow: '0 2px 0 #7F1D1D' }}
                >
                  {scoreP2}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Top-Center: Stopwatch + Clock */}
        <div className="relative flex items-center bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-11 pr-5 py-1.5 shadow-[0_5px_0_#002280]">
          <svg
            viewBox="0 0 44 48"
            className="w-10 h-11 sm:w-11 sm:h-12 absolute -left-2 -top-1.5 drop-shadow"
            aria-hidden="true"
          >
            <rect
              x="17"
              y="1"
              width="10"
              height="5"
              rx="2"
              fill="#F59E0B"
              stroke="#FFFFFF"
              strokeWidth="1.5"
            />
            <circle cx="22" cy="26" r="16" fill="#FACC15" stroke="#FFFFFF" strokeWidth="2.5" />
            <circle cx="22" cy="26" r="12" fill="#FFFDF8" />
            <line x1="22" y1="26" x2="22" y2="17" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
            <line x1="22" y1="26" x2="28" y2="29" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span
            className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
            style={{ textShadow: '0 2px 0 #002280' }}
          >
            {formatClock(remainingSec)}
          </span>
        </div>

        {/* Top-Right: 3 Red Hearts + Pause Button */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 sm:gap-1.5 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full px-3 py-1.5 shadow-[0_5px_0_#002280]">
            {[0, 1, 2].map((idx) => {
              const filled = idx < hearts;
              return (
                <svg
                  key={idx}
                  viewBox="0 0 28 26"
                  className={`w-6 h-6 sm:w-7 sm:h-7 transition-transform duration-200 ${
                    filled ? 'scale-100' : 'scale-75 opacity-30'
                  }`}
                  aria-hidden="true"
                >
                  <path
                    d="M14 24.2C14 24.2 2.5 16.7 2.5 8.8C2.5 5 5.4 2.2 9 2.2C11.2 2.2 13.1 3.4 14 5C14.9 3.4 16.8 2.2 19 2.2C22.6 2.2 25.5 5 25.5 8.8C25.5 16.7 14 24.2 14 24.2Z"
                    fill={filled ? '#EF4444' : '#334155'}
                    stroke="#FFFFFF"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                </svg>
              );
            })}
          </div>

          {!fullscreenLayout && (phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePause();
              }}
              aria-label={phase === 'PAUSED' ? 'Reanudar partida' : 'Pausar partida'}
              className="pointer-events-auto w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] hover:brightness-105 active:translate-y-0.5 cursor-pointer"
            >
              {phase === 'PAUSED' ? (
                <Play className="w-5 h-5 fill-[#0033AA] ml-0.5" />
              ) : (
                <Pause className="w-5 h-5 fill-[#0033AA]" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* COMBO xN Starburst (matching attached screenshot!) */}
      {combo >= 2 && (phase === 'PLAYING' || phase === 'REVEAL') && (
        <div className="pointer-events-none absolute top-20 sm:top-24 left-3 sm:left-6 z-20 -rotate-6 animate-pop-in">
          <div className="bg-gradient-to-b from-[#FACC15] to-[#EF4444] border-[3px] border-white rounded-2xl px-3.5 py-1.5 shadow-[0_5px_0_#7F1D1D]">
            <div
              className="font-cartoon text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-white leading-none"
              style={{ textShadow: '0 2px 0 #7F1D1D' }}
            >
              Combo
            </div>
            <div
              className="font-cartoon tabular-nums text-2xl sm:text-4xl font-black text-[#FEF08A] leading-none"
              style={{ textShadow: '0 3px 0 #7F1D1D' }}
            >
              x{combo}
            </div>
          </div>
        </div>
      )}

      {/* Live Action / Discovery Banner */}
      {cueBanner && (phase === 'PLAYING' || phase === 'REVEAL') && (
        <div className="pointer-events-none absolute top-20 sm:top-24 left-1/2 -translate-x-1/2 z-20 animate-pop-in text-center">
          <div
            className={`px-5 py-1.5 rounded-full border-[3px] border-white font-cartoon text-base sm:text-2xl font-bold text-white shadow-[0_5px_0_rgba(15,23,42,0.45)] whitespace-nowrap ${
              cueBanner.tone === 'gold'
                ? 'bg-[#F59E0B]'
                : cueBanner.tone === 'red'
                  ? 'bg-[#EF4444]'
                  : cueBanner.tone === 'cyan'
                    ? 'bg-[#0EA5E9]'
                    : 'bg-[#16A34A]'
            }`}
            style={{ textShadow: '0 2px 0 rgba(15,23,42,0.45)' }}
          >
            {cueBanner.text}
          </div>
          {cueBanner.subtext && (
            <div className="mt-1 inline-block px-3 py-0.5 rounded-full bg-slate-950/80 text-[#FDE047] font-cartoon text-xs sm:text-sm font-bold">
              {cueBanner.subtext}
            </div>
          )}
        </div>
      )}

      {/* Bottom Clean-Progress Meter */}
      {(phase === 'PLAYING' || phase === 'REVEAL') && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[86%] max-w-md flex flex-col items-center gap-1">
          <div className="w-full h-5 rounded-full bg-slate-950/75 border-2 border-white/80 p-0.5 shadow-lg overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] via-[#4ADE80] to-[#FACC15] transition-all duration-150"
              style={{ width: `${Math.max(4, cleanPct)}%` }}
            />
          </div>
          <div className="flex items-center gap-2 px-3 py-0.5 rounded-full bg-slate-950/70 text-white font-cartoon text-[11px] sm:text-xs font-bold tracking-wide">
            <span>
              Dibujo #{levelIdx + 1}: {cleanPct}% limpio
            </span>
            <span className="text-[#FACC15]">·</span>
            <span className="text-[#7DD3FC]">
              {handsConnected ? '¡Mueve rápido los brazos!' : 'Desliza rápido o toca monstruos'}
            </span>
          </div>
        </div>
      )}

      {/* Subtle P1 head badge on ready */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute bottom-14 left-4 z-20 hidden sm:flex items-center gap-1.5 bg-slate-950/75 border-2 border-[#93C5FD] text-white px-3 py-1 rounded-full text-xs font-bold shadow">
          {handsConnected ? (
            <>
              <Hand className="w-3.5 h-3.5 text-[#FACC15]" />
              <span>Manos en cámara activas</span>
            </>
          ) : (
            <>
              <MousePointer className="w-3.5 h-3.5 text-[#FACC15]" />
              <span>Frota el slime y golpea a los monstruos</span>
            </>
          )}
        </div>
      )}

      {/* PAUSED OVERLAY */}
      {phase === 'PAUSED' && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 bg-[#061529]/55 flex items-center justify-center p-4"
        >
          <div className="bg-[#FFFDF8] border-[5px] border-[#16A34A] rounded-[32px] p-6 sm:p-8 max-w-sm w-full text-center shadow-[0_12px_0_#14532D] space-y-5">
            <h2 className="font-cartoon text-3xl font-bold text-[#14532D]">
              Juego en Pausa
            </h2>
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={togglePause}
                className="w-full h-12 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 text-white font-cartoon text-xl font-bold border-2 border-white shadow-[0_5px_0_#15803D] cursor-pointer"
              >
                Continuar
              </button>
              <button
                type="button"
                onClick={startGame}
                className="w-full h-11 rounded-2xl bg-emerald-100 hover:bg-emerald-200 text-[#14532D] font-cartoon text-base font-bold border-2 border-[#22C55E] cursor-pointer"
              >
                Reiniciar partida
              </button>
            </div>
          </div>
        </div>
      )}

      <GameCountdownOverlay seconds={countdownSec} />

      {/* READY SCREEN */}
      {phase === 'READY' && !isCountingDown && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 bg-[#061529]/50 flex items-center justify-center p-4"
        >
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#16A34A] rounded-[32px] p-5 sm:p-7 max-w-lg w-full text-center shadow-[0_12px_0_#14532D] space-y-4">
            <div className="flex justify-center -mt-3">
              <LimpiaPantallaLogoSvg />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#15803D]">
                Estilo Topo Loco + Slime · Récord: {bestScore} pts
              </div>
              <p className="text-sm text-slate-700 font-semibold leading-relaxed">
                ¡La pantalla está llena de slime! Mueve rápido los <strong>brazos</strong> para
                limpiarla y descubrir el dibujo secreto, y <strong>toca a los monstruos</strong>{' '}
                antes de que lancen más slime.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-extrabold">
              <div className="bg-lime-50 border-2 border-lime-400 rounded-xl py-2 px-1 text-[#15803D]">
                🧹 Frota rápido: Descubre el premio
              </div>
              <div className="bg-purple-50 border-2 border-purple-300 rounded-xl py-2 px-1 text-purple-800">
                👾 Toca monstruos: Evita manchas
              </div>
              <div className="bg-sky-50 border-2 border-sky-300 rounded-xl py-2 px-1 text-[#0369A1]">
                🫧 Burbujas: Limpieza turbo
              </div>
            </div>

            <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl px-4 py-2 text-xs font-bold text-[#0044CC] flex items-center justify-center gap-2">
              {handsConnected ? (
                <>
                  <Hand className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">
                    ¡Detección de manos lista! Agita tus brazos para limpiar el slime
                  </span>
                </>
              ) : (
                <>
                  <MousePointer className="w-4 h-4 shrink-0" />
                  <span>
                    Usa la cámara móvil con tus brazos, o arrastra / toca con ratón y pantalla
                  </span>
                </>
              )}
            </div>

            {/* 1P / 2P Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-emerald-50 border-2 border-[#22C55E] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002280]'
                    : 'text-[#14532D] hover:bg-white/80'
                }`}
              >
                <User className="w-4 h-4" />
                1 Jugador (2 Manos)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white shadow-[0_3px_0_#991B1B]'
                    : 'text-[#14532D] hover:bg-white/80'
                }`}
              >
                <Users className="w-4 h-4" />
                2 Jugadores (Equipo)
              </button>
            </div>

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#15803D] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-white" />
              ¡A LIMPIAR EL SLIME!
            </button>
          </div>
        </div>
      )}

      {/* FINISHED SCREEN */}
      {phase === 'FINISHED' && !isCountingDown && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 bg-[#061529]/65 flex items-center justify-center p-4"
        >
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#16A34A] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#14532D] space-y-5">
            <div>
              <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_5px_0_#B45309] flex items-center justify-center">
                {discoveredCount > 0 ? (
                  <Trophy className="w-9 h-9 text-[#78350F]" />
                ) : (
                  <Sparkles className="w-9 h-9 text-[#78350F]" />
                )}
              </div>
              <h2 className="font-cartoon text-3xl sm:text-4xl font-bold text-[#14532D] mt-3">
                {finishReason === 'hearts' ? '¡Demasiado Slime!' : '¡Tiempo Agotado!'}
              </h2>
              <p className="text-sm text-slate-600 font-semibold mt-1">
                {discoveredCount > 0
                  ? `¡Descubriste ${discoveredCount} ${
                      discoveredCount === 1 ? 'dibujo secreto' : 'dibujos secretos'
                    }! Último premio: ${currentPrize.emoji} ${currentPrize.title}`
                  : '¡Sigue moviendo rápido los brazos para descubrir los dibujos!'}
              </p>
            </div>

            {playerCount === 2 && (
              <div className="flex items-center justify-center gap-4 text-xs font-extrabold">
                <span className="inline-flex items-center gap-1.5 text-[#0044CC]">
                  <span className="scale-75 -my-2">
                    <BlueHudHead />
                  </span>
                  J1: {scoreP1}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#DC2626]">
                  <span className="scale-75 -my-2">
                    <RedHudHead />
                  </span>
                  J2: {scoreP2}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-sky-50 border-[3px] border-[#0044CC] rounded-2xl p-3 shadow-[0_4px_0_#002280]">
                <div className="font-cartoon text-xs font-bold uppercase text-[#0044CC]">
                  Puntos
                </div>
                <div className="font-cartoon text-4xl font-bold text-[#003399] tabular-nums">
                  {totalScore}
                </div>
              </div>
              <div className="bg-amber-50 border-[3px] border-[#F59E0B] rounded-2xl p-3 shadow-[0_4px_0_#B45309]">
                <div className="font-cartoon text-xs font-bold uppercase text-[#B45309]">
                  Récord
                </div>
                <div className="font-cartoon text-4xl font-bold text-[#B45309] tabular-nums">
                  {bestScore}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#15803D] border-[3px] border-white inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-6 h-6" />
              ¡JUGAR DE NUEVO!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
