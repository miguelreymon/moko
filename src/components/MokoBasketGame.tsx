import { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, Hand, MousePointer, Pause, Play, RotateCcw, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  BASKET_BACKBOARD_CENTER_Y,
  BASKET_BACKBOARD_Z,
  BASKET_GLOVE_PLANE_Z,
  BASKET_RIM_RADIUS,
  BASKET_RIM_Y,
  BASKET_RIM_Z,
  BasketWorld3D,
  type AimArcVisual,
  type BasketBallVisual,
  type BasketGloveState,
} from '../three/mokoBasket/basketWorld3d';
import type { GameId, GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { observeElementResize } from '../utils/tvCompatPolyfills';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface MokoBasketGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';
type BasketMode = 'match' | 'training';
type GloveKey = 'p1L' | 'p1R' | 'p2L' | 'p2R';

interface SimBall extends BasketBallVisual {
  state: 'ready' | 'held' | 'flying';
  owner: 1 | 2;
  heldTime: number;
  minYWhileHeld: number;
  touchedBoardOrRim: boolean;
  scored: boolean;
  rimCooldown: number;
  bounces: number;
  ttl: number;
  baseReadyX: number;
}

interface GloveKinematics {
  target: BasketGloveState;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
}

const ROUND_SEC = 60;
const GRAVITY = -14.8;
const GRAB_RADIUS = 0.94;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number, countUp = false): string {
  const s = Math.max(0, countUp ? Math.floor(sec) : Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function mapSkeletonToBasketHands(
  channel: StabilizedHandChannel,
  pts: MiniSkeletonPoint[] | undefined,
  nowMs: number,
  isDualMode = false,
): {
  left: { x: number; y: number } | null;
  right: { x: number; y: number } | null;
} {
  const frame = channel.extractRaw(pts, nowMs);
  if (!frame.left && !frame.right) {
    return { left: null, right: null };
  }

  const armGainX = isDualMode ? 1.32 : 1.38;
  const offsetGainX = 0.85;

  const mapPoint = (p: MiniSkeletonPoint) => {
    const relX = (p.x - frame.shCenterX) * armGainX + (frame.shCenterX - 0.5) * offsetGainX;
    const worldX = clamp(relX * 7.8, -3.15, 3.15);
    const relY = frame.shCenterY - p.y;
    const worldY = clamp(1.52 + relY * 4.5, 0.45, 3.05);
    return { x: worldX, y: worldY };
  };

  return {
    left: frame.left ? mapPoint(frame.left) : null,
    right: frame.right ? mapPoint(frame.right) : null,
  };
}

function computeShotVelocity(
  ballX: number,
  ballY: number,
  gloveVx: number,
  gloveVy: number,
  hoopX: number,
): { vx: number; vy: number; vz: number } {
  // Faster upward flick yields a crisper flight time while keeping a high, friendly arc
  const flightT = clamp(0.88 - clamp((gloveVy - 1.8) * 0.035, -0.06, 0.14), 0.72, 0.94);
  const offsetX = clamp((ballX - hoopX) * 0.34 + gloveVx * 0.16, -1.25, 1.25);
  const targetX = hoopX + offsetX;
  const targetY = BASKET_RIM_Y + 0.18 + clamp((gloveVy - 2.4) * 0.08, -0.06, 0.24);
  const targetZ = BASKET_RIM_Z;

  const vx = (targetX - ballX) / flightT;
  const vz = (targetZ - BASKET_GLOVE_PLANE_Z) / flightT;
  const vy = (targetY - ballY - 0.5 * GRAVITY * flightT * flightT) / flightT;
  return { vx, vy, vz };
}

function MokoBasketLogoSvg() {
  return (
    <svg
      viewBox="0 0 380 112"
      className="w-44 sm:w-64 md:w-72 h-auto"
      role="img"
      aria-label="Moko Basket 3D"
    >
      <defs>
        <linearGradient id="mbGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>

      <g fill="#FACC15" stroke="#0033AA" strokeWidth="2.5" strokeLinejoin="round">
        <path d="M18,54 L66,30 L72,39 L24,61 Z" />
        <path d="M8,74 L68,54 L71,64 L13,82 Z" />
        <path d="M26,95 L74,78 L78,86 L34,102 Z" />
      </g>

      {/* Flying Basketball */}
      <g transform="translate(88, 44)">
        <circle cx="0" cy="0" r="26" fill="#F97316" stroke="#0033AA" strokeWidth="5" />
        <line x1="-25" y1="0" x2="25" y2="0" stroke="#1E1B18" strokeWidth="3.2" />
        <line x1="0" y1="-25" x2="0" y2="25" stroke="#1E1B18" strokeWidth="3.2" />
        <path d="M-16,-20 Q-3,0 -16,20" fill="none" stroke="#1E1B18" strokeWidth="3" />
        <path d="M16,-20 Q3,0 16,20" fill="none" stroke="#1E1B18" strokeWidth="3" />
      </g>

      <text
        x="232"
        y="42"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="34"
        letterSpacing="1"
        fill="#FFFFFF"
        stroke="#0033AA"
        strokeWidth="9"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        MOKO
      </text>

      <text
        x="224"
        y="88"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="44"
        letterSpacing="1"
        fill="url(#mbGold)"
        stroke="#0033AA"
        strokeWidth="10"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        BASKET 3D
      </text>
    </svg>
  );
}

export function MokoBasketGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: MokoBasketGameProps) {
  const gameId: GameId = 'moko-basket';
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<BasketWorld3D | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [basketMode, setBasketMode] = useState<BasketMode>('match');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [basketsMade, setBasketsMade] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records[gameId]?.bestScore ?? 0,
  );
  const [cueBanner, setCueBanner] = useState<{
    text: string;
    tone: 'swish' | 'gold' | 'miss';
  } | null>(null);
  const [handsConnected, setHandsConnected] = useState(false);
  const [webglError, setWebglError] = useState(false);

  const phaseRef = useRef<Phase>('READY');
  const basketModeRef = useRef<BasketMode>('match');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef<boolean>(externalPaused);
  basketModeRef.current = basketMode;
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

  const makeGloveKin = (x: number, y: number, tiltZ: number): GloveKinematics => ({
    target: { x, y, flash: 0, recoil: 0, tiltZ, holding: false },
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
  });

  const glovesRef = useRef<Record<GloveKey, GloveKinematics>>({
    p1L: makeGloveKin(playerCount === 2 ? -2.15 : -1.1, 1.35, 0.14),
    p1R: makeGloveKin(playerCount === 2 ? -0.75 : 1.1, 1.35, -0.14),
    p2L: makeGloveKin(0.75, 1.35, 0.14),
    p2R: makeGloveKin(2.15, 1.35, -0.14),
  });

  const pointerPosRef = useRef<{
    x: number;
    y: number;
    down: boolean;
    justReleased: boolean;
    spread: boolean;
    activeAt: number;
  }>({
    x: 0.5,
    y: 0.62,
    down: false,
    justReleased: false,
    spread: false,
    activeAt: 0,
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
    shootPressed: false,
  });

  const ballsRef = useRef<SimBall[]>([]);
  const nextBallIdRef = useRef(1);
  const respawnTimerP1Ref = useRef(0);
  const respawnTimerP2Ref = useRef(0);
  const shotIndexRef = useRef(0);
  const hoopXRef = useRef(0);
  const elapsedRef = useRef(0);
  const remainingRef = useRef(ROUND_SEC);
  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const basketsMadeRef = useRef(0);
  const comboRef = useRef(0);
  const cueTimerRef = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);

  const showBanner = useCallback((text: string, tone: 'swish' | 'gold' | 'miss') => {
    setCueBanner({ text, tone });
    if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    cueTimerRef.current = window.setTimeout(() => {
      setCueBanner(null);
    }, 1050);
  }, []);

  useEffect(() => {
    worldRef.current?.setPlayerColors(playerCount);
    if (playerCount === 2) {
      glovesRef.current.p1L.target.x = -2.15;
      glovesRef.current.p1R.target.x = -0.75;
      glovesRef.current.p2L.target.x = 0.75;
      glovesRef.current.p2R.target.x = 2.15;
    } else {
      glovesRef.current.p1L.target.x = -1.1;
      glovesRef.current.p1R.target.x = 1.1;
    }
  }, [playerCount]);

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

  const spawnReadyBall = useCallback((owner: 1 | 2) => {
    const laneOffsets1P = [0, -1.15, 1.15, -0.65, 0.65];
    const idx = shotIndexRef.current++;
    const x =
      playerCountRef.current === 2
        ? owner === 1
          ? -1.45 + ((idx % 3) - 1) * 0.55
          : 1.45 + ((idx % 3) - 1) * 0.55
        : laneOffsets1P[idx % laneOffsets1P.length];
    const isGolden = Math.random() < 0.2;
    ballsRef.current.push({
      id: nextBallIdRef.current++,
      x,
      y: 1.05,
      z: BASKET_GLOVE_PLANE_Z,
      vx: 0,
      vy: 0,
      vz: 0,
      isGolden,
      heldBy: null,
      spinX: 0,
      spinY: 0.9,
      state: 'ready',
      owner,
      heldTime: 0,
      minYWhileHeld: 1.05,
      touchedBoardOrRim: false,
      scored: false,
      rimCooldown: 0,
      bounces: 0,
      ttl: 3.5,
      baseReadyX: x,
    });
  }, []);

  const finishGame = useCallback(() => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const bestOfMatch =
        playerCountRef.current === 2
          ? Math.max(score1Ref.current, score2Ref.current)
          : score1Ref.current;
      const isTraining = basketModeRef.current === 'training';
      const res = recordMokoGameResult({
        game: gameId,
        score: bestOfMatch,
        playerCount: playerCountRef.current,
      });
      const nextBest = res.progress.records[gameId]?.bestScore ?? bestOfMatch;
      setBestScore(nextBest);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: gameId,
        status: 'FINISHED',
        jumps: score1Ref.current,
        jumpsP2: score2Ref.current,
        bestScore: nextBest,
        remainingSec: isTraining ? Math.floor(remainingRef.current) : 0,
        durationSec: isTraining ? 0 : ROUND_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const startGameImmediate = useCallback(() => {
    const isTraining = basketModeRef.current === 'training';
    const initialSec = isTraining ? 0 : ROUND_SEC;
    ballsRef.current = [];
    respawnTimerP1Ref.current = 0;
    respawnTimerP2Ref.current = 0;
    shotIndexRef.current = 0;
    hoopXRef.current = 0;
    elapsedRef.current = 0;
    remainingRef.current = initialSec;
    score1Ref.current = 0;
    score2Ref.current = 0;
    basketsMadeRef.current = 0;
    comboRef.current = 0;
    recordedFinishRef.current = false;

    for (const k of ['p1L', 'p1R', 'p2L', 'p2R'] as GloveKey[]) {
      glovesRef.current[k].target.holding = false;
      glovesRef.current[k].target.flash = 0;
      glovesRef.current[k].target.recoil = 0;
    }

    setRemainingSec(initialSec);
    setScoreP1(0);
    setScoreP2(0);
    setBasketsMade(0);
    setCombo(0);
    setCueBanner(null);

    spawnReadyBall(1);
    if (playerCountRef.current === 2) {
      spawnReadyBall(2);
    }

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: gameId,
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: 0,
      remainingSec: initialSec,
      durationSec: isTraining ? 0 : ROUND_SEC,
      playerCount: playerCountRef.current,
    });
  }, [spawnReadyBall]);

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
    const isTraining = basketMode === 'training';
    onGameStateRef.current?.({
      game: gameId,
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED'
          ? 'PLAYING'
          : phaseRef.current,
      countdownSec: countdownSec ?? undefined,
      jumps: score1Ref.current,
      jumpsP2: playerCount === 2 ? score2Ref.current : undefined,
      remainingSec: isTraining ? Math.floor(remainingRef.current) : Math.max(0, Math.ceil(remainingRef.current)),
      durationSec: isTraining ? 0 : ROUND_SEC,
      playerCount,
    });
  }, [playerCount, basketMode, isCountingDown, countdownSec, phase]);

  // Keyboard controls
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
          keyStateRef.current.shootPressed = true;
          return;
        }
      }
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'PAUSED') {
          togglePause();
          return;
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

  // Main Three.js + Gameplay Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let world: BasketWorld3D;
    try {
      world = new BasketWorld3D(mount, playerCountRef.current, () => setWebglError(true));
      worldRef.current = world;
    } catch {
      setWebglError(true);
      return;
    }

    const stopResize = observeElementResize(mount, () => world.resize());
    const unregisterCleanup = registerMemoryCleanup(() => world.dispose());

    let rafId = 0;
    let prevTs = performance.now();
    let uiSyncAccum = 0;
    const handCh1 = new StabilizedHandChannel();
    const handCh2 = new StabilizedHandChannel();

    const p1AimVisual: AimArcVisual = {
      visible: false,
      startX: 0,
      startY: 0,
      startZ: BASKET_GLOVE_PLANE_Z,
      vx: 0,
      vy: 0,
      vz: 0,
      colorHex: 0x38bdf8,
    };
    const p2AimVisual: AimArcVisual = {
      visible: false,
      startX: 0,
      startY: 0,
      startZ: BASKET_GLOVE_PLANE_Z,
      vx: 0,
      vy: 0,
      vz: 0,
      colorHex: 0xf87171,
    };

    const launchBallFromGlove = (ball: SimBall, gloveKey: GloveKey, boostVy = 0) => {
      const gk = glovesRef.current[gloveKey];
      const effVy = Math.max(gk.vy, boostVy);
      const vel = computeShotVelocity(ball.x, ball.y, gk.vx, effVy, hoopXRef.current);
      ball.state = 'flying';
      ball.heldBy = null;
      ball.vx = vel.vx;
      ball.vy = vel.vy;
      ball.vz = vel.vz;
      ball.spinX = -9.5;
      ball.spinY = (Math.random() - 0.5) * 3.0;
      ball.touchedBoardOrRim = false;
      ball.scored = false;
      ball.rimCooldown = 0;
      ball.bounces = 0;
      ball.ttl = 3.6;

      gk.target.holding = false;
      gk.target.recoil = 1.0;
      gk.target.flash = 0.8;
      soundFx.playBasketThrow();

      if (ball.owner === 1) {
        respawnTimerP1Ref.current = 0.52;
      } else {
        respawnTimerP2Ref.current = 0.52;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;

      const isDual = playerCountRef.current === 2;
      const g = glovesRef.current;

      // 1. Track Glove Targets from Camera Skeleton + Mouse/Touch/Keyboard Fallback
      const p1Fresh =
        lastSkelP1Ref.current && now - lastSkelP1Ref.current.at <= 450
          ? lastSkelP1Ref.current.pts
          : undefined;
      const p2Fresh =
        lastSkelP2Ref.current && now - lastSkelP2Ref.current.at <= 450
          ? lastSkelP2Ref.current.pts
          : undefined;

      const hands1 = mapSkeletonToBasketHands(handCh1, p1Fresh, now, isDual);
      const hands2 = mapSkeletonToBasketHands(handCh2, p2Fresh, now, isDual);
      const hasCamHands = Boolean(
        hands1.left || hands1.right || (isDual && (hands2.left || hands2.right)),
      );

      const smooth = 1 - Math.exp(-32 * dt);
      if (isDual && hasCamHands) {
        if (hands1.left) {
          g.p1L.target.x += (hands1.left.x - g.p1L.target.x) * smooth;
          g.p1L.target.y += (hands1.left.y - g.p1L.target.y) * smooth;
        }
        if (hands1.right) {
          g.p1R.target.x += (hands1.right.x - g.p1R.target.x) * smooth;
          g.p1R.target.y += (hands1.right.y - g.p1R.target.y) * smooth;
        }
        if (hands2.left) {
          g.p2L.target.x += (hands2.left.x - g.p2L.target.x) * smooth;
          g.p2L.target.y += (hands2.left.y - g.p2L.target.y) * smooth;
        }
        if (hands2.right) {
          g.p2R.target.x += (hands2.right.x - g.p2R.target.x) * smooth;
          g.p2R.target.y += (hands2.right.y - g.p2R.target.y) * smooth;
        }
      } else if (!isDual && (hands1.left || hands1.right)) {
        if (hands1.left) {
          g.p1L.target.x += (hands1.left.x - g.p1L.target.x) * smooth;
          g.p1L.target.y += (hands1.left.y - g.p1L.target.y) * smooth;
        }
        if (hands1.right) {
          g.p1R.target.x += (hands1.right.x - g.p1R.target.x) * smooth;
          g.p1R.target.y += (hands1.right.y - g.p1R.target.y) * smooth;
        }
      } else if (now - pointerPosRef.current.activeAt < 3500) {
        const centerX = clamp((pointerPosRef.current.x - 0.5) * 6.0, -3.0, 3.0);
        const centerY = clamp(2.88 - pointerPosRef.current.y * 2.35, 0.45, 3.0);
        const halfSpread = pointerPosRef.current.down ? 0.34 : 0.65;
        if (isDual && pointerPosRef.current.spread) {
          g.p2L.target.x = clamp(centerX - 0.48, -3.15, 3.15);
          g.p2L.target.y = centerY;
          g.p2R.target.x = clamp(centerX + 0.48, -3.15, 3.15);
          g.p2R.target.y = centerY;
        } else {
          g.p1L.target.x = clamp(centerX - halfSpread, -3.15, 3.15);
          g.p1L.target.y = centerY;
          g.p1R.target.x = clamp(centerX + halfSpread, -3.15, 3.15);
          g.p1R.target.y = centerY;
        }
      }

      const ks = keyStateRef.current;
      const keySpeed = 4.6 * dt;
      if (isDual) {
        if (ks.a) {
          g.p1L.target.x = clamp(g.p1L.target.x - keySpeed, -3.15, 3.15);
          g.p1R.target.x = clamp(g.p1R.target.x - keySpeed, -3.15, 3.15);
        }
        if (ks.d) {
          g.p1L.target.x = clamp(g.p1L.target.x + keySpeed, -3.15, 3.15);
          g.p1R.target.x = clamp(g.p1R.target.x + keySpeed, -3.15, 3.15);
        }
        if (ks.w) {
          g.p1L.target.y = clamp(g.p1L.target.y + keySpeed, 0.45, 3.05);
          g.p1R.target.y = clamp(g.p1R.target.y + keySpeed, 0.45, 3.05);
        }
        if (ks.s) {
          g.p1L.target.y = clamp(g.p1L.target.y - keySpeed, 0.45, 3.05);
          g.p1R.target.y = clamp(g.p1R.target.y - keySpeed, 0.45, 3.05);
        }
        if (ks.left) {
          g.p2L.target.x = clamp(g.p2L.target.x - keySpeed, -3.15, 3.15);
          g.p2R.target.x = clamp(g.p2R.target.x - keySpeed, -3.15, 3.15);
        }
        if (ks.right) {
          g.p2L.target.x = clamp(g.p2L.target.x + keySpeed, -3.15, 3.15);
          g.p2R.target.x = clamp(g.p2R.target.x + keySpeed, -3.15, 3.15);
        }
        if (ks.up) {
          g.p2L.target.y = clamp(g.p2L.target.y + keySpeed, 0.45, 3.05);
          g.p2R.target.y = clamp(g.p2R.target.y + keySpeed, 0.45, 3.05);
        }
        if (ks.down) {
          g.p2L.target.y = clamp(g.p2L.target.y - keySpeed, 0.45, 3.05);
          g.p2R.target.y = clamp(g.p2R.target.y - keySpeed, 0.45, 3.05);
        }
      } else {
        if (ks.a) g.p1L.target.x = clamp(g.p1L.target.x - keySpeed, -3.15, 3.15);
        if (ks.d) g.p1L.target.x = clamp(g.p1L.target.x + keySpeed, -3.15, 3.15);
        if (ks.w) g.p1L.target.y = clamp(g.p1L.target.y + keySpeed, 0.45, 3.05);
        if (ks.s) g.p1L.target.y = clamp(g.p1L.target.y - keySpeed, 0.45, 3.05);
        if (ks.left) g.p1R.target.x = clamp(g.p1R.target.x - keySpeed, -3.15, 3.15);
        if (ks.right) g.p1R.target.x = clamp(g.p1R.target.x + keySpeed, -3.15, 3.15);
        if (ks.up) g.p1R.target.y = clamp(g.p1R.target.y + keySpeed, 0.45, 3.05);
        if (ks.down) g.p1R.target.y = clamp(g.p1R.target.y - keySpeed, 0.45, 3.05);
      }

      // Compute smoothed glove velocities & decay flash/recoil
      const velSmooth = 1 - Math.exp(-18 * dt);
      for (const k of ['p1L', 'p1R', 'p2L', 'p2R'] as GloveKey[]) {
        const gk = g[k];
        const instVx = (gk.target.x - gk.prevX) / dt;
        const instVy = (gk.target.y - gk.prevY) / dt;
        gk.vx += (instVx - gk.vx) * velSmooth;
        gk.vy += (instVy - gk.vy) * velSmooth;
        gk.prevX = gk.target.x;
        gk.prevY = gk.target.y;

        const baseTilt = k === 'p1L' || k === 'p2L' ? 0.1 : -0.1;
        gk.target.tiltZ = clamp(-gk.target.x * 0.08 + baseTilt, -0.35, 0.35);
        gk.target.flash = Math.max(0, gk.target.flash - dt * 3.2);
        gk.target.recoil = Math.max(0, gk.target.recoil - dt * 4.2);
      }

      p1AimVisual.visible = false;
      p2AimVisual.visible = false;

      // 2. Gameplay Loop
      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        const isTraining = basketModeRef.current === 'training';
        let roundActive = true;
        elapsedRef.current += dt;

        if (isTraining) {
          remainingRef.current += dt;
        } else {
          remainingRef.current = Math.max(0, remainingRef.current - dt);
          if (remainingRef.current <= 0) {
            setRemainingSec(0);
            finishGame();
            roundActive = false;
          }
        }

        if (roundActive) {
          // Dynamic moving hoop challenge after 10 points or final 24s!
          const totalPts = score1Ref.current + score2Ref.current;
          if (totalPts >= 10 || (!isTraining && remainingRef.current <= 24)) {
            const speed = totalPts >= 20 ? 1.35 : 0.95;
            hoopXRef.current = Math.sin(elapsedRef.current * speed) * 1.65;
          } else {
            hoopXRef.current = 0;
          }

          // Ball respawns for each active player
          if (respawnTimerP1Ref.current > 0) {
            respawnTimerP1Ref.current -= dt;
            if (respawnTimerP1Ref.current <= 0) {
              const hasActiveP1 = ballsRef.current.some(
                (b) => b.owner === 1 && (b.state === 'ready' || b.state === 'held'),
              );
              if (!hasActiveP1) spawnReadyBall(1);
            }
          }
          if (isDual && respawnTimerP2Ref.current > 0) {
            respawnTimerP2Ref.current -= dt;
            if (respawnTimerP2Ref.current <= 0) {
              const hasActiveP2 = ballsRef.current.some(
                (b) => b.owner === 2 && (b.state === 'ready' || b.state === 'held'),
              );
              if (!hasActiveP2) spawnReadyBall(2);
            }
          }

          const shootSpace = ks.shootPressed;
          ks.shootPressed = false;
          const pointerReleased = pointerPosRef.current.justReleased;
          pointerPosRef.current.justReleased = false;

          const balls = ballsRef.current;
          for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];

            if (b.state === 'ready') {
              // Gentle hover animation on ready tee
              b.y = 1.05 + Math.sin(now * 0.004 + b.id) * 0.07;
              b.x = b.baseReadyX;
              b.z = BASKET_GLOVE_PLANE_Z;

              // Check grab proximity with owner's gloves
              const candidateKeys: GloveKey[] =
                b.owner === 2 ? ['p2L', 'p2R'] : ['p1L', 'p1R'];
              let grabbedBy: GloveKey | null = null;
              let bestDist = Infinity;

              for (const ck of candidateKeys) {
                const gk = g[ck];
                if (gk.target.holding) continue;
                const d = Math.hypot(gk.target.x - b.x, gk.target.y - b.y);
                if (d <= GRAB_RADIUS && d < bestDist) {
                  bestDist = d;
                  grabbedBy = ck;
                }
              }

              // Keyboard Space convenience: auto-grab nearest P1 ball and throw
              if (!grabbedBy && shootSpace && b.owner === 1 && !g.p1R.target.holding) {
                grabbedBy = 'p1R';
              }

              if (grabbedBy) {
                b.state = 'held';
                b.heldBy = grabbedBy;
                b.heldTime = 0;
                b.minYWhileHeld = g[grabbedBy].target.y;
                g[grabbedBy].target.holding = true;
                g[grabbedBy].target.flash = 0.55;
                soundFx.playBallGrab();
                if (shootSpace && grabbedBy === 'p1R') {
                  launchBallFromGlove(b, grabbedBy, 2.4);
                }
              }
            } else if (b.state === 'held' && b.heldBy) {
              const gkKey = b.heldBy as GloveKey;
              const gk = g[gkKey];
              gk.target.holding = true;
              b.heldTime += dt;
              b.x = gk.target.x;
              b.y = gk.target.y + 0.14;
              b.z = BASKET_GLOVE_PLANE_Z - 0.12;
              b.spinX = 0;
              b.spinY = 0;
              b.minYWhileHeld = Math.min(b.minYWhileHeld, gk.target.y);

              // Show live 3D parabolic aim guide!
              const aimVel = computeShotVelocity(b.x, b.y, gk.vx, Math.max(gk.vy, 2.2), hoopXRef.current);
              const aimTarget = b.owner === 2 ? p2AimVisual : p1AimVisual;
              aimTarget.visible = true;
              aimTarget.startX = b.x;
              aimTarget.startY = b.y;
              aimTarget.startZ = b.z;
              aimTarget.vx = aimVel.vx;
              aimTarget.vy = aimVel.vy;
              aimTarget.vz = aimVel.vz;

              const flickedUp =
                b.heldTime >= 0.11 &&
                gk.vy >= 1.85 &&
                (gk.target.y - b.minYWhileHeld >= 0.22 || gk.target.y >= 2.15);
              const manualShoot =
                (b.owner === 1 && shootSpace) ||
                (pointerReleased && (!isDual || b.owner === 1 || pointerPosRef.current.spread));

              if (flickedUp || manualShoot) {
                launchBallFromGlove(b, gkKey, manualShoot ? 2.4 : 0);
              }
            } else if (b.state === 'flying') {
              b.ttl -= dt;
              b.rimCooldown = Math.max(0, b.rimCooldown - dt);

              // 2 substeps for crisp rim / backboard / net cylinder collision
              const subDt = dt * 0.5;
              for (let step = 0; step < 2; step++) {
                const prevY = b.y;
                b.vy += GRAVITY * subDt;
                b.x += b.vx * subDt;
                b.y += b.vy * subDt;
                b.z += b.vz * subDt;

                const hx = hoopXRef.current;

                // Backboard collision
                if (
                  b.z <= BASKET_BACKBOARD_Z + 0.42 &&
                  b.z >= BASKET_BACKBOARD_Z - 0.35 &&
                  b.vz < 0 &&
                  Math.abs(b.x - hx) <= 1.78 &&
                  Math.abs(b.y - BASKET_BACKBOARD_CENTER_Y) <= 1.2
                ) {
                  b.z = BASKET_BACKBOARD_Z + 0.43;
                  b.vz = Math.abs(b.vz) * 0.62;
                  b.vx *= 0.85;
                  b.vy *= 0.88;
                  b.touchedBoardOrRim = true;
                  if (b.rimCooldown <= 0) {
                    b.rimCooldown = 0.16;
                    soundFx.playRimClank();
                  }
                }

                // Rim torus collision
                if (Math.abs(b.y - BASKET_RIM_Y) <= 0.34) {
                  const dxRim = b.x - hx;
                  const dzRim = b.z - BASKET_RIM_Z;
                  const distRimCenter = Math.hypot(dxRim, dzRim);
                  if (
                    distRimCenter >= BASKET_RIM_RADIUS - 0.24 &&
                    distRimCenter <= BASKET_RIM_RADIUS + 0.28
                  ) {
                    const inv = distRimCenter > 0.001 ? 1 / distRimCenter : 1;
                    const ringX = hx + dxRim * inv * BASKET_RIM_RADIUS;
                    const ringZ = BASKET_RIM_Z + dzRim * inv * BASKET_RIM_RADIUS;
                    let nx = b.x - ringX;
                    let ny = b.y - BASKET_RIM_Y;
                    let nz = b.z - ringZ;
                    const nLen = Math.hypot(nx, ny, nz) || 1;
                    nx /= nLen;
                    ny /= nLen;
                    nz /= nLen;

                    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
                    if (vn < 0) {
                      b.vx -= 1.56 * vn * nx;
                      b.vy -= 1.56 * vn * ny;
                      b.vz -= 1.56 * vn * nz;
                      b.x = ringX + nx * 0.36;
                      b.y = BASKET_RIM_Y + ny * 0.36;
                      b.z = ringZ + nz * 0.36;
                      b.touchedBoardOrRim = true;
                      if (b.rimCooldown <= 0) {
                        b.rimCooldown = 0.16;
                        world.triggerRimClank();
                        soundFx.playRimClank();
                      }
                    }
                  }
                }

                // Basket Swish Check (passing downward through rim plane inside cylinder)
                if (
                  !b.scored &&
                  prevY >= BASKET_RIM_Y - 0.04 &&
                  b.y < BASKET_RIM_Y - 0.04 &&
                  b.vy < 0
                ) {
                  const radial = Math.hypot(b.x - hx, b.z - BASKET_RIM_Z);
                  if (radial <= BASKET_RIM_RADIUS - 0.04) {
                    b.scored = true;
                    b.vx *= 0.32;
                    b.vz *= 0.32;
                    b.ttl = Math.min(b.ttl, 1.05);

                    const isClean = !b.touchedBoardOrRim;
                    const pts = (isClean ? 3 : 2) + (b.isGolden ? 1 : 0);

                    if (b.owner === 2 && isDual) {
                      score2Ref.current += pts;
                      setScoreP2(score2Ref.current);
                    } else {
                      score1Ref.current += pts;
                      setScoreP1(score1Ref.current);
                    }
                    basketsMadeRef.current += 1;
                    setBasketsMade(basketsMadeRef.current);
                    comboRef.current += 1;
                    setCombo(comboRef.current);

                    const burstHex = b.isGolden
                      ? '#FACC15'
                      : b.owner === 2 && isDual
                        ? '#FF3B24'
                        : '#22C55E';
                    world.spawnSwishBurst(hx, BASKET_RIM_Y - 0.12, BASKET_RIM_Z, burstHex);
                    soundFx.playBasketSwish(isClean, b.isGolden);

                    const pTag = isDual ? (b.owner === 2 ? ' J2' : ' J1') : '';
                    showBanner(
                      b.isGolden
                        ? `¡BALÓN DE ORO${pTag}! +${pts}`
                        : isClean
                          ? comboRef.current >= 3
                            ? `¡CHOF LIMPIO${pTag} x${comboRef.current}! +3`
                            : `¡CANASTA LIMPIA${pTag}! +3`
                          : `¡CANASTA${pTag}! +2`,
                      b.isGolden ? 'gold' : 'swish',
                    );
                  }
                }

                // Floor Bounce
                if (b.y <= 0.36) {
                  b.y = 0.36;
                  b.vy = Math.abs(b.vy) * 0.56;
                  b.vx *= 0.78;
                  b.vz *= 0.78;
                  b.bounces += 1;
                  if (b.bounces === 1 && !b.scored) {
                    comboRef.current = 0;
                    setCombo(0);
                    b.ttl = Math.min(b.ttl, 0.75);
                  }
                }
              }

              if (b.ttl <= 0) {
                balls.splice(i, 1);
              }
            }
          }
        }
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.14) {
        uiSyncAccum = 0;
        setHandsConnected(hasCamHands);
        if (phaseRef.current === 'PLAYING') {
          const isTraining = basketModeRef.current === 'training';
          const nextSec = isTraining
            ? Math.floor(remainingRef.current)
            : Math.max(0, Math.ceil(remainingRef.current));
          setRemainingSec(nextSec);
          onGameStateRef.current?.({
            game: gameId,
            status: 'PLAYING',
            jumps: score1Ref.current,
            jumpsP2: isDual ? score2Ref.current : undefined,
            remainingSec: nextSec,
            durationSec: isTraining ? 0 : ROUND_SEC,
            playerCount: playerCountRef.current,
          });
        }
      }

      world.render({
        balls: ballsRef.current,
        leftGlove: g.p1L.target,
        rightGlove: g.p1R.target,
        p2LeftGlove: isDual ? g.p2L.target : undefined,
        p2RightGlove: isDual ? g.p2R.target : undefined,
        p1Aim: p1AimVisual,
        p2Aim: isDual ? p2AimVisual : null,
        hoopX: hoopXRef.current,
        gravity: GRAVITY,
        nowMs: now,
        dtSec: dt,
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      stopResize();
      unregisterCleanup();
      world.dispose();
      worldRef.current = null;
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    };
  }, [finishGame, showBanner, spawnReadyBall]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerPosRef.current.x = (e.clientX - rect.left) / rect.width;
    pointerPosRef.current.y = (e.clientY - rect.top) / rect.height;
    pointerPosRef.current.spread = e.shiftKey;
    pointerPosRef.current.activeAt = performance.now();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    handlePointerMove(e);
    pointerPosRef.current.down = true;
  };

  const handlePointerUp = () => {
    if (pointerPosRef.current.down) {
      pointerPosRef.current.down = false;
      pointerPosRef.current.justReleased = true;
    }
  };

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 p-6 text-center text-white">
        <div className="max-w-md bg-slate-900 border-2 border-amber-400 rounded-3xl p-6 space-y-4">
          <h2 className="font-cartoon text-2xl font-bold text-amber-300">
            WebGL no disponible en este navegador
          </h2>
          <p className="text-sm text-slate-300">
            Prueba a activar la aceleración por hardware o abre uno de los juegos 2D desde el menú.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  const totalScore = scoreP1 + (playerCount === 2 ? scoreP2 : 0);

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#1d4ed8] overflow-hidden select-none touch-none'
          : 'relative w-full aspect-video rounded-3xl overflow-hidden bg-[#1d4ed8] border-[5px] border-[#0044CC] shadow-2xl select-none touch-none'
      }
    >
      {/* 3D Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* TOP HUD */}
      <div
        className={`pointer-events-none absolute top-2.5 sm:top-4 left-3 sm:left-5 ${
          fullscreenLayout ? 'right-44 sm:right-48' : 'right-3 sm:right-5'
        } z-20 flex items-center justify-between gap-3`}
      >
        {/* Left: Score Capsule(s) + Baskets */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-[#FFFDF8] border-[4px] border-[#0055FF] rounded-full pl-1.5 pr-4 py-1 shadow-[0_5px_0_#002280]">
            <BlueHudHead className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" />
            <div className="leading-none">
              <div className="text-[10px] font-extrabold uppercase tracking-wide text-[#0055FF]">
                {playerCount === 2 ? 'Azul' : 'Puntos'}
              </div>
              <div
                className="font-cartoon text-2xl sm:text-3xl font-bold text-[#0044CC] tabular-nums"
                style={{ textShadow: '0 2px 0 rgba(0,68,204,0.16)' }}
              >
                {scoreP1}
              </div>
            </div>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-[#FFFDF8] border-[4px] border-[#EF4444] rounded-full pl-1.5 pr-4 py-1 shadow-[0_5px_0_#991B1B]">
              <RedHudHead className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" />
              <div className="leading-none">
                <div className="text-[10px] font-extrabold uppercase tracking-wide text-[#DC2626]">
                  Rojo
                </div>
                <div
                  className="font-cartoon text-2xl sm:text-3xl font-bold text-[#B91C1C] tabular-nums"
                  style={{ textShadow: '0 2px 0 rgba(185,28,28,0.16)' }}
                >
                  {scoreP2}
                </div>
              </div>
            </div>
          )}

          <div className="hidden md:flex items-center gap-1.5 bg-[#0F2461] border-[3px] border-[#93C5FD] rounded-full px-3.5 py-1.5 shadow-[0_4px_0_#001B5E] text-white">
            <span className="font-cartoon text-xs font-bold text-amber-300">
              🏀 {basketsMade} canastas
            </span>
          </div>

          {combo >= 2 && (
            <div className="bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white rounded-full px-3 py-1 shadow-[0_4px_0_#B45309] font-cartoon text-xs sm:text-sm font-extrabold text-[#78350F]">
              🔥 Racha x{combo}
            </div>
          )}
        </div>

        {/* Right: Clock + Mode Finish/Pause */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2 bg-[#1D6BFF] border-[4px] border-[#93C5FD] rounded-full px-3.5 sm:px-4 py-1.5 shadow-[0_5px_0_#002280]">
            <svg viewBox="0 0 36 36" className="w-7 h-7 sm:w-8 sm:h-8 shrink-0" aria-hidden="true">
              <circle cx="18" cy="19" r="13" fill="#FFFFFF" stroke="#0033AA" strokeWidth="3" />
              <rect x="14" y="2" width="8" height="4" rx="2" fill="#FACC15" stroke="#0033AA" strokeWidth="2" />
              <line x1="18" y1="19" x2="18" y2="11" stroke="#0033AA" strokeWidth="2.8" strokeLinecap="round" />
              <line x1="18" y1="19" x2="24" y2="19" stroke="#F03A17" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span
              className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
              style={{ textShadow: '0 2px 0 #002280' }}
            >
              {formatClock(remainingSec, basketMode === 'training')}
            </span>
          </div>

          {basketMode === 'training' && (phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={finishGame}
              className="pointer-events-auto h-10 sm:h-11 px-3.5 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] inline-flex items-center gap-1.5 text-[#0033AA] font-cartoon text-xs sm:text-sm font-bold hover:brightness-105 active:translate-y-0.5 cursor-pointer"
            >
              <Flag className="w-4 h-4" />
              Terminar
            </button>
          )}

          {!fullscreenLayout && (phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={togglePause}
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

      {/* Center Live Swish / Gold Pop Cue */}
      {cueBanner && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-24 sm:top-28 left-1/2 -translate-x-1/2 z-20 animate-pop-in">
          <div
            className={`px-6 py-1.5 rounded-full border-[3px] border-white font-cartoon text-lg sm:text-2xl font-bold text-white shadow-[0_5px_0_rgba(15,23,42,0.45)] whitespace-nowrap ${
              cueBanner.tone === 'miss'
                ? 'bg-[#EF4444]'
                : cueBanner.tone === 'gold'
                  ? 'bg-[#F59E0B]'
                  : 'bg-[#22C55E]'
            }`}
            style={{ textShadow: '0 2px 0 rgba(15,23,42,0.45)' }}
          >
            {cueBanner.text}
          </div>
        </div>
      )}

      {/* Subtle bottom control bar during play */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute bottom-16 sm:bottom-4 left-4 z-20 hidden sm:flex items-center gap-2 bg-[#0F2461]/90 border-2 border-[#93C5FD] text-white px-3.5 py-1.5 rounded-full text-xs font-bold shadow">
          {handsConnected ? (
            <>
              <Hand className="w-4 h-4 text-[#FACC15]" />
              <span>Coge el balón con la mano y lánzalo hacia arriba{combo >= 2 ? ` · Racha x${combo}` : ''}</span>
            </>
          ) : (
            <>
              <MousePointer className="w-4 h-4 text-[#FACC15]" />
              <span>Toca el balón, apunta con la guía y suelta o pulsa Espacio</span>
            </>
          )}
        </div>
      )}

      {/* PAUSED OVERLAY */}
      {phase === 'PAUSED' && (
        <div className="absolute inset-0 z-30 bg-[#061529]/65 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-sm w-full text-center shadow-[0_12px_0_#002280] space-y-5">
            <h2 className="font-cartoon text-3xl font-bold text-[#0044CC]">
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
                className="w-full h-11 rounded-2xl bg-sky-100 hover:bg-sky-200 text-[#0044CC] font-cartoon text-base font-bold border-2 border-[#93C5FD] cursor-pointer"
              >
                Reiniciar partido
              </button>
              {basketMode === 'training' && (
                <button
                  type="button"
                  onClick={finishGame}
                  className="w-full h-11 rounded-2xl bg-amber-100 hover:bg-amber-200 text-[#92400E] font-cartoon text-base font-bold border-2 border-amber-300 cursor-pointer"
                >
                  Terminar entrenamiento
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <GameCountdownOverlay seconds={countdownSec} />

      {/* READY SCREEN */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-[#061529]/55 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-7 max-w-lg w-full text-center shadow-[0_12px_0_#002280] space-y-4">
            <div className="flex justify-center -mt-2">
              <MokoBasketLogoSvg />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#EA580C]">
                Lanzamiento 3D con las Manos · Récord: {bestScore} pts
              </div>
              <p className="text-sm text-slate-700 font-semibold leading-relaxed">
                Toca el balón con tus <strong>guantes transparentes</strong> para cogerlo, apunta a
                la <strong>canasta 3D</strong> siguiendo los puntos guía y levanta rápido la mano para
                lanzar. ¡Las canastas limpias valen <strong>+3 puntos</strong>!
              </p>
            </div>

            <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#0044CC] flex items-center justify-center gap-2">
              {handsConnected ? (
                <>
                  <Hand className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">
                    ¡Detección de manos conectada! Coge el balón y lanza hacia arriba
                  </span>
                </>
              ) : (
                <>
                  <MousePointer className="w-4 h-4 shrink-0" />
                  <span>
                    Conecta la cámara móvil para jugar con tus manos (o usa ratón / Espacio)
                  </span>
                </>
              )}
            </div>

            {/* 1P / 2P Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002280]'
                    : 'text-[#0044CC] hover:bg-white/70'
                }`}
              >
                <User className="w-4 h-4" />
                1 Jugador (2 Guantes)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white shadow-[0_3px_0_#991B1B]'
                    : 'text-[#0044CC] hover:bg-white/70'
                }`}
              >
                <Users className="w-4 h-4" />
                2 Jugadores (4 Guantes)
              </button>
            </div>

            {/* Match vs Unlimited Training Mode Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-amber-50 border-2 border-amber-300 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setBasketMode('match');
                  setRemainingSec(ROUND_SEC);
                }}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  basketMode === 'match'
                    ? 'bg-[#EA580C] text-white shadow-[0_3px_0_#9A3412]'
                    : 'text-[#9A3412] hover:bg-white/70'
                }`}
              >
                Partido (60s)
              </button>
              <button
                type="button"
                onClick={() => {
                  setBasketMode('training');
                  setRemainingSec(0);
                }}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  basketMode === 'training'
                    ? 'bg-emerald-600 text-white shadow-[0_3px_0_#065f46]'
                    : 'text-emerald-800 hover:bg-white/70'
                }`}
              >
                Entreno (Sin límite ∞)
              </button>
            </div>

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-amber-400 to-orange-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#9A3412] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-white" />
              {basketMode === 'training' ? '¡EMPEZAR ENTRENO! ∞' : '¡A ENCESTAR!'}
            </button>
          </div>
        </div>
      )}

      {/* FINISHED SCREEN */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-30 bg-[#061529]/75 flex items-center justify-center p-4 animate-victory-fade">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#002280] space-y-5 animate-victory-pop">
            <div>
              <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_5px_0_#B45309] flex items-center justify-center">
                <Trophy className="w-9 h-9 text-[#78350F]" />
              </div>
              <h2 className="font-cartoon text-3xl sm:text-4xl font-bold text-[#0044CC] mt-3">
                {basketMode === 'training' ? '¡Fin del Entreno!' : '¡Bocina Final!'}
              </h2>
              <p className="text-sm text-slate-600 font-semibold mt-1">
                Canastas encestadas: {basketsMade} ·{' '}
                {totalScore >= 18
                  ? '¡Mano de estrella del baloncesto!'
                  : '¡Buen calentamiento en la pista!'}
              </p>
            </div>

            {playerCount === 2 ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-sky-50 border-[3px] border-[#0044CC] rounded-2xl p-2.5 shadow-[0_4px_0_#002280]">
                  <div className="font-cartoon text-[11px] font-bold uppercase text-[#0044CC]">
                    🔵 J1
                  </div>
                  <div className="font-cartoon text-3xl font-bold text-[#003399] tabular-nums">
                    {scoreP1}
                  </div>
                </div>
                <div className="bg-rose-50 border-[3px] border-[#DC2626] rounded-2xl p-2.5 shadow-[0_4px_0_#7F1D1D]">
                  <div className="font-cartoon text-[11px] font-bold uppercase text-[#DC2626]">
                    🔴 J2
                  </div>
                  <div className="font-cartoon text-3xl font-bold text-[#991B1B] tabular-nums">
                    {scoreP2}
                  </div>
                </div>
                <div className="bg-amber-50 border-[3px] border-[#F59E0B] rounded-2xl p-2.5 shadow-[0_4px_0_#B45309]">
                  <div className="font-cartoon text-[11px] font-bold uppercase text-[#B45309]">
                    Récord
                  </div>
                  <div className="font-cartoon text-3xl font-bold text-[#B45309] tabular-nums">
                    {bestScore}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-orange-50 border-[3px] border-[#EA580C] rounded-2xl p-3 shadow-[0_4px_0_#9A3412]">
                  <div className="font-cartoon text-xs font-bold uppercase text-[#EA580C]">
                    Puntos
                  </div>
                  <div className="font-cartoon text-4xl font-bold text-[#9A3412] tabular-nums">
                    {scoreP1}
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
            )}

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-amber-400 to-orange-600 hover:brightness-110 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#9A3412] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
            >
              <RotateCcw className="w-6 h-6" />
              ¡JUGAR OTRA VEZ!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
