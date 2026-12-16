import { useCallback, useEffect, useRef, useState } from 'react';
import { Hand, MousePointer, Pause, Play, RotateCcw, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  TOPO_HOLE_POSITIONS,
  TopoLocoWorld3D,
  type MoleHoleVisualState,
  type MoleVariant,
  type WhackHandTargetState,
} from '../three/topoLoco/topoWorld3d';
import type { GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface TopoLocoGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';
type HoleStage = 'hidden' | 'rising' | 'up' | 'squished' | 'retreating';

interface MoleHoleRuntime {
  id: number;
  stage: HoleStage;
  popAmount: number;
  variant: MoleVariant;
  squish: number;
  hovered: boolean;
  upTimer: number;
  maxUpTime: number;
  squishTimer: number;
  cooldown: number;
}

const ROUND_SEC = 35;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function handNormToWorldXZ(x: number, y: number): { wx: number; wz: number } {
  return {
    wx: x * 3.35,
    wz: 0.15 - y * 2.15,
  };
}

function extractHandsFromSkeleton(
  pts: MiniSkeletonPoint[] | undefined,
  isDualMode = false,
): {
  left: { x: number; y: number } | null;
  right: { x: number; y: number } | null;
} {
  if (!pts || pts.length < 7) return { left: null, right: null };

  // Prefer wrists [5, 6]; fallback to elbows [3, 4] if temporarily occluded
  const lw = pts[5]?.v >= 0.16 ? pts[5] : pts[3]?.v >= 0.22 ? pts[3] : null;
  const rw = pts[6]?.v >= 0.16 ? pts[6] : pts[4]?.v >= 0.22 ? pts[4] : null;

  const ls = pts[1];
  const rs = pts[2];
  const shCenterX = ls?.v >= 0.2 && rs?.v >= 0.2 ? (ls.x + rs.x) * 0.5 : 0.5;
  const shCenterY = ls?.v >= 0.2 && rs?.v >= 0.2 ? (ls.y + rs.y) * 0.5 : 0.45;

  const armGainX = isDualMode ? 2.7 : 2.15;
  const offsetGainX = isDualMode ? 0.44 : 0.9;

  const mapPoint = (p: MiniSkeletonPoint) => {
    const nx = clamp((p.x - shCenterX) * armGainX + (shCenterX - 0.5) * offsetGainX, -0.95, 0.95);
    const ny = clamp((shCenterY - 0.04 - p.y) * 2.55, -0.82, 0.98);
    return { x: nx, y: ny };
  };

  return {
    left: lw ? mapPoint(lw) : null,
    right: rw ? mapPoint(rw) : null,
  };
}

function pickMostActiveHand(
  hands: { left: { x: number; y: number } | null; right: { x: number; y: number } | null },
  prev: { x: number; y: number },
): { x: number; y: number } | null {
  if (!hands.left) return hands.right;
  if (!hands.right) return hands.left;
  if (hands.left.y > hands.right.y + 0.11) return hands.left;
  if (hands.right.y > hands.left.y + 0.11) return hands.right;
  const moveL = Math.hypot(hands.left.x - prev.x, hands.left.y - prev.y);
  const moveR = Math.hypot(hands.right.x - prev.x, hands.right.y - prev.y);
  return moveL > moveR + 0.04 ? hands.left : moveR > moveL + 0.04 ? hands.right : hands.right.y >= hands.left.y ? hands.right : hands.left;
}

function TopoLocoLogoSvg() {
  return (
    <svg
      viewBox="0 0 380 124"
      className="w-40 sm:w-56 md:w-64 h-auto drop-shadow-[0_5px_0_rgba(120,53,15,0.65)]"
      role="img"
      aria-label="¡Topo Loco!"
    >
      <defs>
        <linearGradient id="tlWood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="55%" stopColor="#D97706" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
        <linearGradient id="tlGoldText" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>

      {/* Wooden plank sign board */}
      <g transform="rotate(-2 190 64)">
        <rect
          x="26"
          y="22"
          width="328"
          height="92"
          rx="18"
          fill="url(#tlWood)"
          stroke="#78350F"
          strokeWidth="6"
        />
        <line x1="34" y1="53" x2="346" y2="53" stroke="#92400E" strokeWidth="3" opacity="0.65" />
        <line x1="34" y1="84" x2="346" y2="84" stroke="#92400E" strokeWidth="3" opacity="0.65" />
        {/* Corner golden stars */}
        <polygon
          points="56,52 61,62 72,63 64,71 66,82 56,77 46,82 48,71 40,63 51,62"
          fill="#FACC15"
          stroke="#92400E"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <polygon
          points="322,30 325,37 333,38 327,43 329,51 322,47 315,51 317,43 311,38 319,37"
          fill="#FACC15"
          stroke="#92400E"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </g>

      {/* ¡TOPO */}
      <text
        x="194"
        y="46"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="40"
        letterSpacing="1"
        fill="#2563EB"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        ¡TOPO
      </text>

      {/* LOCO! */}
      <text
        x="196"
        y="98"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="50"
        letterSpacing="1.5"
        fill="url(#tlGoldText)"
        stroke="#78350F"
        strokeWidth="10"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        LOCO!
      </text>
    </svg>
  );
}

function createInitialHoles(): MoleHoleRuntime[] {
  return TOPO_HOLE_POSITIONS.map((_, id) => ({
    id,
    stage: 'hidden',
    popAmount: 0,
    variant: 'blue',
    squish: 0,
    hovered: false,
    upTimer: 0,
    maxUpTime: 1.5,
    squishTimer: 0,
    cooldown: 0.25 + id * 0.1,
  }));
}

export function TopoLocoGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: TopoLocoGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<TopoLocoWorld3D | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['topo-loco']?.bestScore ?? 0,
  );
  const [cueBanner, setCueBanner] = useState<{
    text: string;
    tone: 'blue' | 'red' | 'gold';
  } | null>(null);
  const [handsConnected, setHandsConnected] = useState(false);
  const [webglError, setWebglError] = useState(false);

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

  const leftHandRef = useRef<WhackHandTargetState>({
    x: -0.42,
    y: -0.1,
    slap: 0,
    flash: 0,
    tiltZ: 0.14,
  });
  const rightHandRef = useRef<WhackHandTargetState>({
    x: 0.42,
    y: -0.1,
    slap: 0,
    flash: 0,
    tiltZ: -0.14,
  });
  const prevHandYRef = useRef({ left: -0.1, right: -0.1 });
  const slapCooldownRef = useRef({ left: 0, right: 0 });
  const pointerStateRef = useRef<{
    normX: number;
    normY: number;
    targetX: number;
    targetY: number;
    activeAt: number;
    clickPending: boolean;
  }>({
    normX: 0.5,
    normY: 0.55,
    targetX: 0.42,
    targetY: -0.1,
    activeAt: 0,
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

  const holesRef = useRef<MoleHoleRuntime[]>(createInitialHoles());
  const spawnTimerRef = useRef(0.45);
  const remainingRef = useRef(ROUND_SEC);
  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const comboRef = useRef(0);
  const cueTimerRef = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);

  const showBanner = useCallback((text: string, tone: 'blue' | 'red' | 'gold') => {
    setCueBanner({ text, tone });
    if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    cueTimerRef.current = window.setTimeout(() => {
      setCueBanner(null);
    }, 850);
  }, []);

  useEffect(() => {
    worldRef.current?.setPlayerColors(playerCount);
  }, [playerCount]);

  useEffect(() => {
    return () => {
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    };
  }, []);

  // Subscribe to telemetry bus for hand skeleton landmarks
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

  const finishGame = useCallback(() => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const totalScore = score1Ref.current + (playerCountRef.current === 2 ? score2Ref.current : 0);
      const res = recordMokoGameResult({
        game: 'topo-loco',
        score: totalScore,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records['topo-loco']?.bestScore ?? totalScore);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: 'topo-loco',
        status: 'FINISHED',
        jumps: score1Ref.current,
        jumpsP2: score2Ref.current,
        remainingSec: 0,
        durationSec: ROUND_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const startGameImmediate = useCallback(() => {
    holesRef.current = createInitialHoles();
    spawnTimerRef.current = 0.3;
    remainingRef.current = ROUND_SEC;
    score1Ref.current = 0;
    score2Ref.current = 0;
    comboRef.current = 0;
    recordedFinishRef.current = false;

    setRemainingSec(ROUND_SEC);
    setScoreP1(0);
    setScoreP2(0);
    setCombo(0);
    setCueBanner(null);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: 'topo-loco',
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: 0,
      remainingSec: ROUND_SEC,
      durationSec: ROUND_SEC,
      playerCount: playerCountRef.current,
    });
  }, []);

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
      game: 'topo-loco',
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED'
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

  // Keyboard shortcuts (WASD / Arrows + Space to whack or start, 1-6 quick mole keys)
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
          pointerStateRef.current.clickPending = true;
          return;
        }
      }
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'PAUSED') {
          togglePause();
          return;
        }
      }
      // Number keys 1..6 snap hand over hole and whack!
      if (phaseRef.current === 'PLAYING' && e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        const pos = TOPO_HOLE_POSITIONS[idx];
        if (pos) {
          rightHandRef.current.x = pos.x / 3.35;
          rightHandRef.current.y = (0.15 - pos.z) / 2.15;
          rightHandRef.current.slap = 1;
          pointerStateRef.current.clickPending = true;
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

  // Main 3D Meadow + Mole Spawner + Hand Whack Detection Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let world: TopoLocoWorld3D;
    try {
      world = new TopoLocoWorld3D(mount, playerCountRef.current, () => {
        setWebglError(true);
      });
      worldRef.current = world;
    } catch {
      setWebglError(true);
      return;
    }

    const ro = new ResizeObserver(() => world.resize());
    ro.observe(mount);
    const unregisterCleanup = registerMemoryCleanup(() => world.dispose());

    let rafId = 0;
    let prevTs = performance.now();
    let uiSyncAccum = 0;
    const visualHoles: MoleHoleVisualState[] = holesRef.current.map((h) => ({
      id: h.id,
      popAmount: 0,
      variant: 'blue',
      squish: 0,
      hovered: false,
    }));

    const spawnMole = () => {
      const holes = holesRef.current;
      const available = holes.filter((h) => h.stage === 'hidden' && h.cooldown <= 0);
      if (available.length === 0) return;

      const pick = available[Math.floor(Math.random() * available.length)];
      const totalPts = score1Ref.current + score2Ref.current;
      const pace = clamp(totalPts / 36, 0, 1);

      const roll = Math.random();
      const variant: MoleVariant = roll < 0.14 ? 'gold' : roll < 0.48 ? 'red' : 'blue';

      pick.variant = variant;
      pick.stage = 'rising';
      pick.popAmount = 0.02;
      pick.squish = 0;
      pick.upTimer = 0;
      pick.maxUpTime =
        variant === 'gold'
          ? clamp(1.15 - pace * 0.3, 0.78, 1.2)
          : variant === 'red'
            ? clamp(1.45 - pace * 0.4, 0.92, 1.5)
            : clamp(1.78 - pace * 0.52, 1.05, 1.85);
    };

    const whackHole = (hole: MoleHoleRuntime, handSide: 'left' | 'right') => {
      hole.stage = 'squished';
      hole.squish = 1;
      hole.squishTimer = 0.34;

      const hand = handSide === 'left' ? leftHandRef.current : rightHandRef.current;
      hand.slap = 1;
      hand.flash = 1;
      slapCooldownRef.current[handSide] = 0.16;

      const pts = hole.variant === 'gold' ? 3 : hole.variant === 'red' ? 2 : 1;
      if (playerCountRef.current === 2 && handSide === 'right') {
        score2Ref.current += pts;
        setScoreP2(score2Ref.current);
      } else {
        score1Ref.current += pts;
        setScoreP1(score1Ref.current);
      }

      comboRef.current += 1;
      setCombo(comboRef.current);

      const burstHex =
        hole.variant === 'gold'
          ? '#FACC15'
          : hole.variant === 'red'
            ? '#EF4444'
            : '#38BDF8';
      world.spawnWhackBurst(hole.id, burstHex);

      if (hole.variant === 'gold') {
        soundFx.playCoinCollect();
        showBanner('¡TOPO DORADO! +3', 'gold');
      } else if (hole.variant === 'red') {
        soundFx.playHit();
        showBanner(
          comboRef.current >= 4 ? `¡ZASCA x${comboRef.current}! +2` : '¡TOPO ROJO! +2',
          'red',
        );
      } else {
        soundFx.playFruitPop();
        if (comboRef.current >= 4 && comboRef.current % 3 === 1) {
          showBanner(`¡RACHA x${comboRef.current}!`, 'blue');
        } else {
          showBanner('¡TOPO! +1', 'blue');
        }
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;

      // 1. Update Hand Targets from Mobile Pose Skeleton (or Mouse/Touch/Keyboard fallback)
      const isDual = playerCountRef.current === 2;
      const p1Fresh =
        lastSkelP1Ref.current && now - lastSkelP1Ref.current.at <= 680
          ? lastSkelP1Ref.current.pts
          : undefined;
      const p2Fresh =
        lastSkelP2Ref.current && now - lastSkelP2Ref.current.at <= 680
          ? lastSkelP2Ref.current.pts
          : undefined;

      const hands1 = extractHandsFromSkeleton(p1Fresh, isDual);
      const hands2 = extractHandsFromSkeleton(p2Fresh, isDual);
      const hasCamHands = Boolean(
        hands1.left ||
          hands1.right ||
          (isDual && (hands2.left || hands2.right)),
      );

      const smooth = 1 - Math.exp(-22 * dt);
      if (isDual) {
        const h1 = pickMostActiveHand(hands1, leftHandRef.current);
        const h2 = pickMostActiveHand(hands2, rightHandRef.current);
        if (h1) {
          leftHandRef.current.x += (h1.x - leftHandRef.current.x) * smooth;
          leftHandRef.current.y += (h1.y - leftHandRef.current.y) * smooth;
        }
        if (h2) {
          rightHandRef.current.x += (h2.x - rightHandRef.current.x) * smooth;
          rightHandRef.current.y += (h2.y - rightHandRef.current.y) * smooth;
        }
      } else if (hands1.left || hands1.right) {
        if (hands1.left) {
          leftHandRef.current.x += (hands1.left.x - leftHandRef.current.x) * smooth;
          leftHandRef.current.y += (hands1.left.y - leftHandRef.current.y) * smooth;
        }
        if (hands1.right) {
          rightHandRef.current.x += (hands1.right.x - rightHandRef.current.x) * smooth;
          rightHandRef.current.y += (hands1.right.y - rightHandRef.current.y) * smooth;
        }
      } else if (now - pointerStateRef.current.activeAt < 3500) {
        // Pointer projects to the exact hole anchor nearest cursor or smooth screen mapping
        const anchors = world.getHoleScreenAnchors();
        let snapped = false;
        for (let a = 0; a < anchors.length; a++) {
          const anc = anchors[a];
          const d = Math.hypot(
            pointerStateRef.current.normX - anc.normX,
            pointerStateRef.current.normY - anc.normY,
          );
          if (d < 0.13) {
            const pos = TOPO_HOLE_POSITIONS[anc.id];
            rightHandRef.current.x = pos.x / 3.35;
            rightHandRef.current.y = (0.15 - pos.z) / 2.15;
            snapped = true;
            break;
          }
        }
        if (!snapped) {
          rightHandRef.current.x = pointerStateRef.current.targetX;
          rightHandRef.current.y = pointerStateRef.current.targetY;
        }
        leftHandRef.current.x = clamp(rightHandRef.current.x - 0.55, -0.95, 0.4);
        leftHandRef.current.y = clamp(rightHandRef.current.y - 0.15, -0.82, 0.85);
      }

      // Keyboard nudges
      const ks = keyStateRef.current;
      const keySpd = 1.65 * dt;
      if (ks.a) leftHandRef.current.x = clamp(leftHandRef.current.x - keySpd, -0.95, 0.95);
      if (ks.d) leftHandRef.current.x = clamp(leftHandRef.current.x + keySpd, -0.95, 0.95);
      if (ks.w) leftHandRef.current.y = clamp(leftHandRef.current.y + keySpd, -0.82, 0.98);
      if (ks.s) leftHandRef.current.y = clamp(leftHandRef.current.y - keySpd, -0.82, 0.98);
      if (ks.left) rightHandRef.current.x = clamp(rightHandRef.current.x - keySpd, -0.95, 0.95);
      if (ks.right) rightHandRef.current.x = clamp(rightHandRef.current.x + keySpd, -0.95, 0.95);
      if (ks.up) rightHandRef.current.y = clamp(rightHandRef.current.y + keySpd, -0.82, 0.98);
      if (ks.down) rightHandRef.current.y = clamp(rightHandRef.current.y - keySpd, -0.82, 0.98);

      // Hand downward chop velocity detection (for camera players)
      const leftVelY = (leftHandRef.current.y - prevHandYRef.current.left) / dt;
      const rightVelY = (rightHandRef.current.y - prevHandYRef.current.right) / dt;
      prevHandYRef.current.left = leftHandRef.current.y;
      prevHandYRef.current.right = rightHandRef.current.y;

      const leftChop = hasCamHands && leftVelY < -0.65;
      const rightChop = hasCamHands && rightVelY < -0.65;
      if (leftChop && leftHandRef.current.slap < 0.25) leftHandRef.current.slap = 0.85;
      if (rightChop && rightHandRef.current.slap < 0.25) rightHandRef.current.slap = 0.85;

      const clickSlap = pointerStateRef.current.clickPending;
      if (clickSlap) {
        pointerStateRef.current.clickPending = false;
        rightHandRef.current.slap = 1;
      }

      leftHandRef.current.tiltZ = clamp(-leftHandRef.current.x * 0.22 + 0.14, -0.4, 0.4);
      rightHandRef.current.tiltZ = clamp(-rightHandRef.current.x * 0.22 - 0.14, -0.4, 0.4);
      leftHandRef.current.slap = Math.max(0, leftHandRef.current.slap - dt * 5.2);
      leftHandRef.current.flash = Math.max(0, leftHandRef.current.flash - dt * 3.6);
      rightHandRef.current.slap = Math.max(0, rightHandRef.current.slap - dt * 5.2);
      rightHandRef.current.flash = Math.max(0, rightHandRef.current.flash - dt * 3.6);

      slapCooldownRef.current.left = Math.max(0, slapCooldownRef.current.left - dt);
      slapCooldownRef.current.right = Math.max(0, slapCooldownRef.current.right - dt);

      const leftWorld = handNormToWorldXZ(leftHandRef.current.x, leftHandRef.current.y);
      const rightWorld = handNormToWorldXZ(rightHandRef.current.x, rightHandRef.current.y);

      // 2. Gameplay Loop: Timer, Spawning, Mole Animation & Whack Collision
      const holes = holesRef.current;
      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        if (remainingRef.current <= 0) {
          setRemainingSec(0);
          finishGame();
        } else {
          const activeCount = holes.filter((h) => h.stage !== 'hidden').length;
          const totalPts = score1Ref.current + score2Ref.current;
          const maxConcurrent = totalPts >= 16 ? 3 : 2;

          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0 && activeCount < maxConcurrent) {
            spawnMole();
            const pace = clamp(1 - totalPts * 0.018, 0.48, 1);
            spawnTimerRef.current = (0.42 + Math.random() * 0.34) * pace;
          }

          for (let i = 0; i < holes.length; i++) {
            const h = holes[i];
            const pos = TOPO_HOLE_POSITIONS[i];
            h.cooldown = Math.max(0, h.cooldown - dt);

            if (h.stage === 'rising') {
              h.popAmount = Math.min(1, h.popAmount + dt * 5.8);
              if (h.popAmount >= 1) h.stage = 'up';
            } else if (h.stage === 'up') {
              h.upTimer += dt;
              if (h.upTimer >= h.maxUpTime) {
                h.stage = 'retreating';
              }
            } else if (h.stage === 'squished') {
              h.squishTimer -= dt;
              h.squish = Math.max(0.4, h.squishTimer / 0.34);
              if (h.squishTimer <= 0) {
                h.stage = 'retreating';
              }
            } else if (h.stage === 'retreating') {
              h.popAmount = Math.max(0, h.popAmount - dt * 5.5);
              h.squish = Math.max(0, h.squish - dt * 4);
              if (h.popAmount <= 0) {
                if (h.squishTimer <= 0 && h.upTimer >= h.maxUpTime) {
                  // Mole escaped unwhacked
                  comboRef.current = 0;
                  setCombo(0);
                }
                h.stage = 'hidden';
                h.cooldown = 0.25 + Math.random() * 0.3;
              }
            }

            const distL = Math.hypot(leftWorld.wx - pos.x, leftWorld.wz - pos.z);
            const distR = Math.hypot(rightWorld.wx - pos.x, rightWorld.wz - pos.z);
            const canHit = (h.stage === 'rising' || h.stage === 'up') && h.popAmount >= 0.42;

            h.hovered =
              canHit &&
              ((hasCamHands && distL < 1.15) || distR < 1.15);

            if (canHit) {
              // Camera player: direct contact or chop over popped mole triggers instant whack
              const hitByLeftCam =
                hasCamHands &&
                slapCooldownRef.current.left <= 0 &&
                (distL < 0.96 || (leftChop && distL < 1.35));
              const hitByRightCam =
                hasCamHands &&
                slapCooldownRef.current.right <= 0 &&
                (distR < 0.96 || (rightChop && distR < 1.35));
              // Mouse / Touch / Keyboard whack
              const hitByPointer =
                clickSlap && slapCooldownRef.current.right <= 0 && distR < 1.35;

              if (hitByLeftCam || hitByRightCam || hitByPointer) {
                const winnerSide: 'left' | 'right' =
                  hitByLeftCam && (!hitByRightCam || distL < distR) ? 'left' : 'right';
                whackHole(h, winnerSide);
              }
            }
          }
        }
      } else {
        // Preview gentle idle hover ring while in READY state for both mallets
        for (let i = 0; i < holes.length; i++) {
          const pos = TOPO_HOLE_POSITIONS[i];
          const distL = Math.hypot(leftWorld.wx - pos.x, leftWorld.wz - pos.z);
          const distR = Math.hypot(rightWorld.wx - pos.x, rightWorld.wz - pos.z);
          holes[i].hovered = (hasCamHands && distL < 1.05) || distR < 1.05;
        }
      }

      for (let i = 0; i < holes.length; i++) {
        visualHoles[i].popAmount = holes[i].popAmount;
        visualHoles[i].variant = holes[i].variant;
        visualHoles[i].squish = holes[i].squish;
        visualHoles[i].hovered = holes[i].hovered;
      }

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.14) {
        uiSyncAccum = 0;
        setHandsConnected(hasCamHands);
        if (phaseRef.current === 'PLAYING') {
          const ceilSec = Math.max(0, Math.ceil(remainingRef.current));
          setRemainingSec(ceilSec);
          onGameStateRef.current?.({
            game: 'topo-loco',
            status: 'PLAYING',
            jumps: score1Ref.current,
            jumpsP2: score2Ref.current,
            remainingSec: ceilSec,
            durationSec: ROUND_SEC,
            playerCount: playerCountRef.current,
          });
        }
      }

      world.render({
        holes: visualHoles,
        leftHand: leftHandRef.current,
        rightHand: rightHandRef.current,
        nowMs: now,
        dtSec: dt,
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unregisterCleanup();
      ro.disconnect();
      world.dispose();
      worldRef.current = null;
    };
  }, [finishGame, showBanner]);

  const updatePointerTarget = (clientX: number, clientY: number, rect: DOMRect, click: boolean) => {
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = clamp((clientX - rect.left) / rect.width, 0.04, 0.96);
    const normY = clamp((clientY - rect.top) / rect.height, 0.08, 0.94);
    pointerStateRef.current = {
      normX,
      normY,
      targetX: clamp((normX - 0.5) * 2.0, -0.95, 0.95),
      targetY: clamp((0.55 - normY) * 2.15, -0.82, 0.98),
      activeAt: performance.now(),
      clickPending: click || pointerStateRef.current.clickPending,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    updatePointerTarget(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    updatePointerTarget(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect(), true);
  };

  const totalScore = scoreP1 + (playerCount === 2 ? scoreP2 : 0);

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#38BDF8] overflow-hidden select-none touch-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-[#93C5FD]/60 bg-[#38BDF8] shadow-2xl select-none touch-none'
      }
    >
      {/* Full-bleed First-Person 3D Meadow + 6 Mole Holes + Semi-Transparent Hands */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* WebGL fallback notice */}
      {webglError && (
        <div className="absolute inset-0 z-40 bg-sky-950/90 flex items-center justify-center p-6 text-center">
          <div className="bg-[#FFFDF8] text-slate-900 border-4 border-[#D97706] rounded-3xl p-6 max-w-md space-y-3">
            <h2 className="font-cartoon text-2xl font-bold text-[#92400E]">
              WebGL no disponible
            </h2>
            <p className="text-sm text-slate-600 font-semibold">
              Este navegador no ha podido inicializar la escena 3D de ¡Topo Loco!.
            </p>
          </div>
        </div>
      )}

      {/* TOP HUD (Exact match to Topo Loco artwork: Blue Moko PUNTOS + Wooden Logo + Stopwatch & Pause) */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-20 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Blue Spiky Moko Points Capsule */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_#002280]">
            <div className="scale-90 -my-2 -ml-1">
              <BlueHudHead />
            </div>
            <div className="leading-none text-center">
              <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-sky-100">
                Puntos
              </div>
              <div
                className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-white leading-none"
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

        {/* Top-Center: ¡TOPO LOCO! Wooden Sign Logo */}
        <div className="hidden sm:flex justify-center -mt-2">
          <TopoLocoLogoSvg />
        </div>

        {/* Top-Right: Yellow Stopwatch + 00:35 Capsule + Yellow Pause Button */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="relative flex items-center bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-11 pr-5 py-1.5 shadow-[0_5px_0_#002280]">
            <svg
              viewBox="0 0 44 48"
              className="w-11 h-12 absolute -left-2 -top-1.5 drop-shadow"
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
              <line
                x1="22"
                y1="26"
                x2="22"
                y2="17"
                stroke="#0F172A"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <line
                x1="22"
                y1="26"
                x2="28"
                y2="29"
                stroke="#0F172A"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
            <span
              className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
              style={{ textShadow: '0 2px 0 #002280' }}
            >
              {formatClock(remainingSec)}
            </span>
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

      {/* Live Hit Banner */}
      {cueBanner && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-28 sm:top-32 left-1/2 -translate-x-1/2 z-20 animate-pop-in">
          <div
            className={`px-6 py-1.5 rounded-full border-[3px] border-white font-cartoon text-lg sm:text-2xl font-bold text-white shadow-[0_5px_0_rgba(15,23,42,0.45)] whitespace-nowrap ${
              cueBanner.tone === 'gold'
                ? 'bg-[#F59E0B]'
                : cueBanner.tone === 'red'
                  ? 'bg-[#EF4444]'
                  : 'bg-[#0055FF]'
            }`}
            style={{ textShadow: '0 2px 0 rgba(15,23,42,0.45)' }}
          >
            {cueBanner.text}
          </div>
        </div>
      )}

      {/* Subtle bottom-left control status during play (hidden in TV fullscreenLayout) */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute bottom-16 sm:bottom-4 left-4 z-20 hidden sm:flex items-center gap-2 bg-[#0F2461]/85 border-2 border-[#93C5FD] text-white px-3.5 py-1.5 rounded-full text-xs font-bold shadow">
          {handsConnected ? (
            <>
              <Hand className="w-4 h-4 text-[#FACC15]" />
              <span>Manos en cámara activas{combo >= 2 ? ` · Racha x${combo}` : ''}</span>
            </>
          ) : (
            <>
              <MousePointer className="w-4 h-4 text-[#FACC15]" />
              <span>Haz clic sobre los topos o usa tus manos en la cámara</span>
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
          <div className="bg-[#FFFDF8] border-[5px] border-[#D97706] rounded-[32px] p-6 sm:p-8 max-w-sm w-full text-center shadow-[0_12px_0_#78350F] space-y-5">
            <h2 className="font-cartoon text-3xl font-bold text-[#92400E]">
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
                className="w-full h-11 rounded-2xl bg-amber-100 hover:bg-amber-200 text-[#92400E] font-cartoon text-base font-bold border-2 border-[#F59E0B] cursor-pointer"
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
          className="absolute inset-0 z-30 bg-[#061529]/45 flex items-center justify-center p-4"
        >
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#D97706] rounded-[32px] p-6 sm:p-7 max-w-lg w-full text-center shadow-[0_12px_0_#78350F] space-y-4">
            <div className="flex justify-center -mt-3">
              <TopoLocoLogoSvg />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#B45309]">
                Primera Persona 3D · Récord: {bestScore} topos
              </div>
              <p className="text-sm text-slate-700 font-semibold leading-relaxed">
                ¡Golpea a los topos Moko cuando salgan de las 6 madrigueras! Mueve tus{' '}
                <strong>dos manos</strong> frente a la cámara del móvil para darles un manotazo
                antes de que se escondan.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-extrabold">
              <div className="bg-blue-50 border-2 border-blue-300 rounded-xl py-2 px-1 text-[#0044CC]">
                🔵 Azul: +1 pt
              </div>
              <div className="bg-red-50 border-2 border-red-300 rounded-xl py-2 px-1 text-[#DC2626]">
                🔴 Rojo: +2 pts
              </div>
              <div className="bg-amber-50 border-2 border-amber-300 rounded-xl py-2 px-1 text-[#B45309]">
                👑 Oro: +3 pts
              </div>
            </div>

            <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#0044CC] flex items-center justify-center gap-2">
              {handsConnected ? (
                <>
                  <Hand className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">
                    ¡Detección de manos conectada! Mueve los brazos sobre los agujeros
                  </span>
                </>
              ) : (
                <>
                  <MousePointer className="w-4 h-4 shrink-0" />
                  <span>
                    Conecta la cámara móvil para jugar con tus manos (o haz clic / teclas 1-6)
                  </span>
                </>
              )}
            </div>

            {/* 1P / 2P Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-amber-50 border-2 border-[#F59E0B] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002280]'
                    : 'text-[#92400E] hover:bg-white/80'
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
                    : 'text-[#92400E] hover:bg-white/80'
                }`}
              >
                <Users className="w-4 h-4" />
                2 Jugadores (1 Mano c/u)
              </button>
            </div>

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#15803D] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-white" />
              ¡A GOLPEAR TOPOS!
            </button>
          </div>
        </div>
      )}

      {/* FINISHED SCREEN */}
      {phase === 'FINISHED' && !isCountingDown && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute inset-0 z-30 bg-[#061529]/60 flex items-center justify-center p-4"
        >
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#D97706] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#78350F] space-y-5">
            <div>
              <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_5px_0_#B45309] flex items-center justify-center">
                <Trophy className="w-9 h-9 text-[#78350F]" />
              </div>
              <h2 className="font-cartoon text-3xl sm:text-4xl font-bold text-[#92400E] mt-3">
                ¡Tiempo Agotado!
              </h2>
              <p className="text-sm text-slate-600 font-semibold mt-1">
                {totalScore >= 20
                  ? '¡Manos supersónicas en la pradera Moko!'
                  : '¡Buen calentamiento cazando topos!'}
              </p>
            </div>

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
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#002280] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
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
