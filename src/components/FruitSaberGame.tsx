import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Flag,
  Hand,
  Infinity as InfinityIcon,
  MousePointer,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  User,
  Users,
} from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  FruitSaberWorld3D,
  type FruitTargetKind,
  type SaberInputState,
  type SaberTargetVisual,
  type SlashDirection,
} from '../three/fruitSaber/saberWorld3d';
import type { GameId, GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { observeElementResize } from '../utils/tvCompatPolyfills';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface FruitSaberGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  variant?: 'arrows' | 'libre';
  onSwitchVariant?: () => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';
type SaberMode = 'match' | 'training';

interface FlyingTargetRuntime extends SaberTargetVisual {
  vx: number;
  vy: number;
  vz: number;
  vrotX: number;
  vrotY: number;
  vrotZ: number;
}

interface CueBannerState {
  id: number;
  headline: string;
  subline?: string;
  tone: 'perfect' | 'combo' | 'good' | 'gold' | 'bomb';
}

const ROUND_DURATION_SEC = 45;
const FRUIT_KINDS: FruitTargetKind[] = ['watermelon', 'apple', 'orange', 'pineapple'];
const CARDINAL_DIRS: SlashDirection[] = ['left', 'right', 'up', 'down'];

const DIR_LABEL: Record<SlashDirection, { arrow: string; text: string }> = {
  left: { arrow: '⬅️', text: 'CORTA IZQUIERDA' },
  right: { arrow: '➡️', text: 'CORTA DERECHA' },
  up: { arrow: '⬆️', text: 'CORTA ARRIBA' },
  down: { arrow: '⬇️', text: 'CORTA ABAJO' },
  any: { arrow: '⭐', text: '¡CUALQUIER DIRECCIÓN!' },
};

const KIND_META: Record<FruitTargetKind, { emoji: string; name: string }> = {
  watermelon: { emoji: '🍉', name: 'Sandía' },
  apple: { emoji: '🍎', name: 'Manzana' },
  orange: { emoji: '🍊', name: 'Naranja' },
  pineapple: { emoji: '🍍', name: 'Piña' },
  star: { emoji: '⭐', name: 'Estrella Dorada' },
  bomb: { emoji: '💣', name: '¡Bomba!' },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number, isTraining: boolean): string {
  if (isTraining) return '∞';
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function dirUnitVec(dir: SlashDirection): { dx: number; dy: number } {
  switch (dir) {
    case 'left':
      return { dx: -1, dy: 0 };
    case 'right':
      return { dx: 1, dy: 0 };
    case 'up':
      return { dx: 0, dy: 1 };
    case 'down':
      return { dx: 0, dy: -1 };
    default:
      return { dx: 0, dy: 0 };
  }
}

function mapSkeletonToSaberHands(
  channel: StabilizedHandChannel,
  pts: MiniSkeletonPoint[] | undefined,
  nowMs: number,
): {
  left: { x: number; y: number } | null;
  right: { x: number; y: number } | null;
} {
  const frame = channel.extractRaw(pts, nowMs);
  if (!frame.left && !frame.right) return { left: null, right: null };

  const mapPt = (p: MiniSkeletonPoint) => {
    const nx = clamp((p.x - frame.shCenterX) * 2.35 + (frame.shCenterX - 0.5) * 1.15, -1, 1);
    const ny = clamp((frame.shCenterY + 0.04 - p.y) * 2.55, -0.85, 1.0);
    return {
      x: nx * 2.65,
      y: 1.48 + ny * 1.18,
    };
  };

  return {
    left: frame.left ? mapPt(frame.left) : null,
    right: frame.right ? mapPt(frame.right) : null,
  };
}

function makeIdleTargets(): FlyingTargetRuntime[] {
  return Array.from({ length: 10 }, (_, id) => ({
    id,
    active: false,
    kind: 'watermelon',
    direction: 'right',
    x: 0,
    y: 1.5,
    z: -12,
    scale: 1,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    highlight: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    vrotX: 0,
    vrotY: 0,
    vrotZ: 0,
  }));
}

function makeSaberState(x: number, y: number): SaberInputState {
  return { active: false, x, y, vx: 0, vy: 0, slashFlash: 0 };
}

export function FruitSaberGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  variant = 'arrows',
  onSwitchVariant,
  externalPaused = false,
  fullscreenLayout = false,
}: FruitSaberGameProps) {
  const isFreeSlice = variant === 'libre';
  const gameId: GameId = isFreeSlice ? 'fruit-saber-libre' : 'fruit-saber';

  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<FruitSaberWorld3D | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [saberMode, setSaberMode] = useState<SaberMode>('match');
  const [remainingSec, setRemainingSec] = useState(ROUND_DURATION_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [perfectCount, setPerfectCount] = useState(0);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records[gameId]?.bestScore ?? 0,
  );
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [cueBanner, setCueBanner] = useState<CueBannerState | null>(null);
  const [explosionFlash, setExplosionFlash] = useState(false);
  const [nextTargetCue, setNextTargetCue] = useState<{
    kind: FruitTargetKind;
    direction: SlashDirection;
  } | null>(null);
  const [handsConnected, setHandsConnected] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const phaseRef = useRef<Phase>('READY');
  const saberModeRef = useRef<SaberMode>('match');
  const isFreeSliceRef = useRef(isFreeSlice);
  const gameIdRef = useRef<GameId>(gameId);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const externalPausedRef = useRef(externalPaused);
  const onGameStateRef = useRef(onGameStateChange);

  isFreeSliceRef.current = isFreeSlice;
  gameIdRef.current = gameId;
  playerCountRef.current = playerCount;
  externalPausedRef.current = externalPaused;
  onGameStateRef.current = onGameStateChange;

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

  const targetsRef = useRef<FlyingTargetRuntime[]>(makeIdleTargets());
  const sabersRef = useRef<
    [SaberInputState, SaberInputState, SaberInputState, SaberInputState]
  >([
    makeSaberState(-1.1, 1.35),
    makeSaberState(1.1, 1.35),
    makeSaberState(0.5, 1.35),
    makeSaberState(1.8, 1.35),
  ]);

  const pointerPosRef = useRef<{ x: number; y: number; activeAt: number }>({
    x: 0,
    y: 1.45,
    activeAt: 0,
  });
  const keySlashSweepRef = useRef<{
    dir: SlashDirection;
    timer: number;
    targetX: number;
    targetY: number;
  } | null>(null);

  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const comboRef = useRef(0);
  const maxComboRef = useRef(0);
  const perfectRef = useRef(0);
  const remainingRef = useRef(ROUND_DURATION_SEC);
  const spawnTimerRef = useRef(0.5);
  const elapsedPlayRef = useRef(0);
  const bannerTimerRef = useRef<number | null>(null);
  const explosionFlashTimerRef = useRef<number | null>(null);
  const bannerSeqRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const nextCueKeyRef = useRef('');

  const triggerExplosionFlash = useCallback(() => {
    setExplosionFlash(true);
    if (explosionFlashTimerRef.current) window.clearTimeout(explosionFlashTimerRef.current);
    explosionFlashTimerRef.current = window.setTimeout(() => {
      setExplosionFlash(false);
    }, 280);
  }, []);

  const showBanner = useCallback(
    (
      headline: string,
      tone: CueBannerState['tone'],
      subline?: string,
      durationMs = 900,
    ) => {
      bannerSeqRef.current += 1;
      setCueBanner({ id: bannerSeqRef.current, headline, subline, tone });
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = window.setTimeout(() => {
        setCueBanner(null);
      }, durationMs);
    },
    [],
  );

  // Subscribe to live MediaPipe skeleton telemetry
  useEffect(() => {
    return liveTelemetryBus.subscribeTelemetry((pkt) => {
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
    });
  }, []);

  const finishGame = useCallback(() => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');
    setRemainingSec(saberModeRef.current === 'training' ? 0 : remainingRef.current);
    soundFx.playRoundFinish();

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const topScore = Math.max(
        score1Ref.current,
        playerCountRef.current === 2 ? score2Ref.current : 0,
      );
      const activeGameId = gameIdRef.current;
      const res = recordMokoGameResult({
        game: activeGameId,
        score: topScore,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records[activeGameId]?.bestScore ?? topScore);
      if (res.newlyUnlocked.length > 0) {
        setUnlockedBadge(res.newlyUnlocked[0].title);
        soundFx.playAchievementUnlock();
      }
    }
  }, []);

  const startRoundImmediate = useCallback(
    (modeOverride?: SaberMode) => {
      const nextMode = modeOverride ?? saberModeRef.current;
      saberModeRef.current = nextMode;
      setSaberMode(nextMode);

      score1Ref.current = 0;
      score2Ref.current = 0;
      comboRef.current = 0;
      maxComboRef.current = 0;
      perfectRef.current = 0;
      remainingRef.current = ROUND_DURATION_SEC;
      spawnTimerRef.current = 0.4;
      elapsedPlayRef.current = 0;
      recordedFinishRef.current = false;
      nextCueKeyRef.current = '';

      for (const t of targetsRef.current) {
        t.active = false;
      }

      phaseRef.current = 'PLAYING';
      setPhase('PLAYING');
      setScoreP1(0);
      setScoreP2(0);
      setCombo(0);
      setMaxCombo(0);
      setPerfectCount(0);
      setRemainingSec(ROUND_DURATION_SEC);
      setUnlockedBadge(null);
      setNextTargetCue(null);

      showBanner(
        nextMode === 'training'
          ? '¡ENTRENO SABLE MÁGICO!'
          : isFreeSliceRef.current
            ? '¡CORTA LAS FRUTAS!'
            : '¡CORTA EN LA DIRECCIÓN!',
        'combo',
        isFreeSliceRef.current
          ? 'Corta rápido en cualquier dirección y esquiva las bombas'
          : 'Mueve tus manos rápido para encadenar combos',
        1250,
      );
      soundFx.playBoostPad();
    },
    [showBanner],
  );

  const pendingModeRef = useRef<SaberMode | undefined>(undefined);
  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: () => {
      const m = pendingModeRef.current;
      pendingModeRef.current = undefined;
      startRoundImmediate(m);
    },
    externalPaused,
  });

  const startRound = useCallback(
    (modeOverride?: SaberMode) => {
      if (isCountingDown) return;
      pendingModeRef.current = modeOverride;
      beginCountdown();
    },
    [beginCountdown, isCountingDown],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startRound();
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

  // Keyboard directional slash sweeps for PC / remote play
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'PLAYING') {
        if ((e.code === 'Space' || e.code === 'Enter') && phaseRef.current === 'READY') {
          e.preventDefault();
          startRound();
        }
        return;
      }

      const key = e.key.toLowerCase();
      let dir: SlashDirection | null = null;
      if (key === 'arrowleft' || key === 'a') dir = 'left';
      else if (key === 'arrowright' || key === 'd') dir = 'right';
      else if (key === 'arrowup' || key === 'w') dir = 'up';
      else if (key === 'arrowdown' || key === 's') dir = 'down';
      else if (key === ' ') dir = 'any';

      if (!dir) return;
      e.preventDefault();

      // Aim sweep through the closest active target
      let bestTarget: FlyingTargetRuntime | null = null;
      for (const t of targetsRef.current) {
        if (!t.active) continue;
        if (!bestTarget || t.z > bestTarget.z) bestTarget = t;
      }

      keySlashSweepRef.current = {
        dir,
        timer: 0.18,
        targetX: bestTarget ? bestTarget.x : 0,
        targetY: bestTarget ? bestTarget.y : 1.48,
      };
      soundFx.playSaberSlash();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startRound]);

  // Sync variant changes (arrows vs sin flechas) cleanly
  useEffect(() => {
    worldRef.current?.setShowDirectionalHints(!isFreeSlice);
    for (const t of targetsRef.current) {
      t.active = false;
    }
    phaseRef.current = 'READY';
    setPhase('READY');
    setNextTargetCue(null);
    setBestScore(loadMokoProgress().records[gameId]?.bestScore ?? 0);
  }, [isFreeSlice, gameId]);

  // Report game state snapshots to TV Room & Torneos
  useEffect(() => {
    onGameStateRef.current?.({
      game: gameId,
      status: isCountingDown ? 'COUNTDOWN' : phase === 'PAUSED' ? 'PLAYING' : phase,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: playerCount === 2 ? scoreP2 : undefined,
      remainingSec: saberMode === 'training' ? 99 : Math.ceil(remainingSec),
      durationSec: ROUND_DURATION_SEC,
      playerCount,
    });
  }, [gameId, phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSec, playerCount, saberMode]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (explosionFlashTimerRef.current) window.clearTimeout(explosionFlashTimerRef.current);
    };
  }, []);

  // Main Three.js loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let world: FruitSaberWorld3D;
    try {
      world = new FruitSaberWorld3D(container);
    } catch (err) {
      console.error('FruitSaberWorld3D init failed:', err);
      setWebglError(true);
      return;
    }
    world.setShowDirectionalHints(!isFreeSliceRef.current);
    worldRef.current = world;

    const canvas = world.renderer.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => setContextLost(false);
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);

    const stopResizeObserve = observeElementResize(container, () => world.resize());

    let disposed = false;
    let rafId = 0;
    let fenceTimerId = 0;
    let prevNow = performance.now();
    let lastSecUi = -1;
    let lastHandsUi = false;
    let prevLeftP1 = { x: -1.1, y: 1.35 };
    let prevRightP1 = { x: 1.1, y: 1.35 };
    let prevLeftP2 = { x: 0.4, y: 1.35 };
    let prevRightP2 = { x: 1.8, y: 1.35 };
    const handCh1 = new StabilizedHandChannel();
    const handCh2 = new StabilizedHandChannel();

    const spawnFlyingTarget = (elapsed: number) => {
      const slot = targetsRef.current.find((t) => !t.active);
      if (!slot) return;

      const roll = Math.random();
      let kind: FruitTargetKind;
      let direction: SlashDirection;

      if (elapsed > 5 && roll < 0.14) {
        kind = 'bomb';
        direction = 'any';
      } else if (roll < 0.26) {
        kind = 'star';
        direction = 'any';
      } else {
        kind = FRUIT_KINDS[Math.floor(Math.random() * FRUIT_KINDS.length)];
        direction = isFreeSliceRef.current
          ? 'any'
          : CARDINAL_DIRS[Math.floor(Math.random() * CARDINAL_DIRS.length)];
      }

      const startX = (Math.random() - 0.5) * 3.2;
      const startY = 0.65 + Math.random() * 1.4;
      const startZ = -11.5;

      // Aim smoothly toward saber zone (z = +1.9)
      const destX = clamp(startX * 0.68 + (Math.random() - 0.5) * 1.3, -2.1, 2.1);
      const destY = clamp(0.85 + Math.random() * 1.55, 0.75, 2.45);
      const speedZ = clamp(5.2 + Math.min(2.6, elapsed * 0.045), 5.2, 7.8);
      const flightTime = (1.9 - startZ) / speedZ;

      slot.active = true;
      slot.kind = kind;
      slot.direction = direction;
      slot.x = startX;
      slot.y = startY;
      slot.z = startZ;
      slot.scale = kind === 'watermelon' ? 1.08 : kind === 'star' ? 1.12 : 1.0;
      slot.rotX = Math.random() * Math.PI;
      slot.rotY = Math.random() * Math.PI;
      slot.rotZ = Math.random() * Math.PI;
      slot.highlight = 0;

      slot.vz = speedZ;
      slot.vx = (destX - startX) / flightTime;
      slot.vy = (destY - startY + 0.5 * 1.1 * flightTime * flightTime) / flightTime;
      slot.vrotX = (Math.random() - 0.5) * 3.2;
      slot.vrotY = (Math.random() - 0.5) * 3.6;
      slot.vrotZ = (Math.random() - 0.5) * 2.4;
    };

    const handleTargetSliced = (
      target: FlyingTargetRuntime,
      saber: SaberInputState,
      playerSlot: 1 | 2,
    ) => {
      target.active = false;
      saber.slashFlash = 1.0;
      world.spawnSliceBurst(target.kind, target.x, target.y, target.z, saber.vx, saber.vy);

      if (target.kind === 'bomb') {
        comboRef.current = 0;
        setCombo(0);
        if (playerSlot === 1) {
          score1Ref.current = Math.max(0, score1Ref.current - 2);
          setScoreP1(score1Ref.current);
        } else {
          score2Ref.current = Math.max(0, score2Ref.current - 2);
          setScoreP2(score2Ref.current);
        }
        soundFx.playBombExplosion();
        triggerExplosionFlash();
        showBanner('¡BOOM! ¡BOMBA! -2 💥', 'bomb', 'Esquiva las bombas con mecha', 950);
        return;
      }

      if (target.kind === 'star') {
        comboRef.current += 1;
        maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
        perfectRef.current += 1;
        setCombo(comboRef.current);
        setMaxCombo(maxComboRef.current);
        setPerfectCount(perfectRef.current);

        const pts = 3 + (comboRef.current >= 5 ? 1 : 0);
        if (playerSlot === 1) {
          score1Ref.current += pts;
          setScoreP1(score1Ref.current);
        } else {
          score2Ref.current += pts;
          setScoreP2(score2Ref.current);
        }
        soundFx.playPerfectSlice(comboRef.current);
        showBanner(
          `¡ESTRELLA MÁGICA! +${pts} ⭐`,
          'gold',
          comboRef.current >= 2 ? `COMBO x${comboRef.current}` : undefined,
          950,
        );
        return;
      }

      if (isFreeSliceRef.current || target.direction === 'any') {
        comboRef.current += 1;
        maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
        perfectRef.current += 1;
        setCombo(comboRef.current);
        setMaxCombo(maxComboRef.current);
        setPerfectCount(perfectRef.current);

        const bonus = comboRef.current >= 6 ? 2 : comboRef.current >= 3 ? 1 : 0;
        const pts = 2 + bonus;

        if (playerSlot === 1) {
          score1Ref.current += pts;
          setScoreP1(score1Ref.current);
        } else {
          score2Ref.current += pts;
          setScoreP2(score2Ref.current);
        }

        soundFx.playPerfectSlice(comboRef.current);
        if (comboRef.current >= 6) {
          showBanner(`¡MEGA SABLE x${comboRef.current}! +${pts} 🔥`, 'combo', '¡Racha Ninja Imparable!');
        } else if (comboRef.current >= 3) {
          showBanner(`¡COMBO x${comboRef.current}! +${pts} ⚡`, 'combo');
        } else {
          showBanner(`¡CORTE! +${pts} ⚔️`, 'perfect', undefined, 700);
        }
        return;
      }

      // Check directional slash accuracy (arrow mode)
      const speed = Math.hypot(saber.vx, saber.vy);
      const { dx, dy } = dirUnitVec(target.direction);
      const dot = speed > 0.25 ? (saber.vx * dx + saber.vy * dy) / speed : 0;
      const isDirectionalMatch = speed >= 1.15 && dot >= 0.3;

      if (isDirectionalMatch) {
        comboRef.current += 1;
        maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
        perfectRef.current += 1;
        setCombo(comboRef.current);
        setMaxCombo(maxComboRef.current);
        setPerfectCount(perfectRef.current);

        const bonus = comboRef.current >= 6 ? 2 : comboRef.current >= 3 ? 1 : 0;
        const pts = 2 + bonus;

        if (playerSlot === 1) {
          score1Ref.current += pts;
          setScoreP1(score1Ref.current);
        } else {
          score2Ref.current += pts;
          setScoreP2(score2Ref.current);
        }

        soundFx.playPerfectSlice(comboRef.current);
        if (comboRef.current >= 6) {
          showBanner(`¡MEGA SABLE x${comboRef.current}! +${pts} 🔥`, 'combo', '¡Corte Ninja Imparable!');
        } else if (comboRef.current >= 3) {
          showBanner(`¡COMBO x${comboRef.current}! +${pts} ⚡`, 'combo', '¡Corte en dirección perfecta!');
        } else {
          showBanner(`¡CORTE PERFECTO! +${pts} ⚔️`, 'perfect');
        }
      } else {
        // Off-angle hit still slices playfully for kids (+1), resets streak
        comboRef.current = 0;
        setCombo(0);
        if (playerSlot === 1) {
          score1Ref.current += 1;
          setScoreP1(score1Ref.current);
        } else {
          score2Ref.current += 1;
          setScoreP2(score2Ref.current);
        }
        soundFx.playFruitPop();
        showBanner(
          '¡MANOTAZO! +1',
          'good',
          `Sigue la flecha ${DIR_LABEL[target.direction].arrow} para más combo`,
          820,
        );
      }
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const frameMs = now - prevNow;
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
      prevNow = now;
      const elapsedSec = now / 1000;

      // 1) Resolve Hand Tracking / Pointer / Keyboard Saber Positions
      const s1Fresh = lastSkelP1Ref.current && now - lastSkelP1Ref.current.at < 450;
      const s2Fresh = lastSkelP2Ref.current && now - lastSkelP2Ref.current.at < 450;
      const pointerFresh = now - pointerPosRef.current.activeAt < 1400;

      const anyHands = Boolean(s1Fresh || s2Fresh);
      if (anyHands !== lastHandsUi) {
        lastHandsUi = anyHands;
        setHandsConnected(anyHands);
      }

      const sabers = sabersRef.current;
      const smooth = 1 - Math.exp(-36 * dt);

      const updateSaberSlot = (
        idx: 0 | 1 | 2 | 3,
        active: boolean,
        targetX: number,
        targetY: number,
        prevRef: { x: number; y: number },
      ) => {
        const sb = sabers[idx];
        sb.active = active;
        sb.slashFlash = Math.max(0, sb.slashFlash - dt * 3.8);
        if (!active) {
          sb.vx = 0;
          sb.vy = 0;
          return;
        }
        const nx = sb.x + (targetX - sb.x) * smooth;
        const ny = sb.y + (targetY - sb.y) * smooth;
        sb.vx = (nx - prevRef.x) / dt;
        sb.vy = (ny - prevRef.y) / dt;
        prevRef.x = nx;
        prevRef.y = ny;
        sb.x = nx;
        sb.y = ny;
      };

      const p1Hands = s1Fresh
        ? mapSkeletonToSaberHands(handCh1, lastSkelP1Ref.current?.pts, now)
        : { left: null, right: null };
      const sweep = keySlashSweepRef.current;

      if (sweep) {
        sweep.timer -= dt;
        const progress = 1 - Math.max(0, sweep.timer) / 0.18;
        const { dx, dy } = dirUnitVec(sweep.dir);
        const span = 1.85;
        const sx = sweep.targetX + (progress - 0.5) * 2 * (dx || 0.7) * span;
        const sy = sweep.targetY + (progress - 0.5) * 2 * (dy || 0.2) * span;
        updateSaberSlot(0, false, -1.2, 1.3, prevLeftP1);
        updateSaberSlot(1, true, sx, sy, prevRightP1);
        if (sweep.timer <= 0) keySlashSweepRef.current = null;
      } else if (p1Hands.left || p1Hands.right) {
        updateSaberSlot(
          0,
          Boolean(p1Hands.left),
          p1Hands.left?.x ?? -1.2,
          p1Hands.left?.y ?? 1.4,
          prevLeftP1,
        );
        updateSaberSlot(
          1,
          Boolean(p1Hands.right),
          p1Hands.right?.x ?? 1.2,
          p1Hands.right?.y ?? 1.4,
          prevRightP1,
        );
      } else if (pointerFresh || phaseRef.current === 'READY') {
        const px = pointerFresh ? pointerPosRef.current.x : Math.sin(elapsedSec * 1.4) * 0.9;
        const py = pointerFresh ? pointerPosRef.current.y : 1.35 + Math.cos(elapsedSec * 2) * 0.25;
        updateSaberSlot(0, false, -1.2, 1.35, prevLeftP1);
        updateSaberSlot(1, true, px, py, prevRightP1);
      } else {
        // Gentle idle saber hover when waiting for hands
        updateSaberSlot(0, true, -1.05, 1.25 + Math.sin(elapsedSec * 2) * 0.08, prevLeftP1);
        updateSaberSlot(1, true, 1.05, 1.25 + Math.cos(elapsedSec * 2) * 0.08, prevRightP1);
      }

      if (playerCountRef.current === 2) {
        const p2Hands = s2Fresh
          ? mapSkeletonToSaberHands(handCh2, lastSkelP2Ref.current?.pts, now)
          : { left: null, right: null };
        if (p2Hands.left || p2Hands.right) {
          updateSaberSlot(
            2,
            Boolean(p2Hands.left),
            p2Hands.left?.x ?? 0.3,
            p2Hands.left?.y ?? 1.4,
            prevLeftP2,
          );
          updateSaberSlot(
            3,
            Boolean(p2Hands.right),
            p2Hands.right?.x ?? 1.7,
            p2Hands.right?.y ?? 1.4,
            prevRightP2,
          );
        } else {
          updateSaberSlot(2, false, 0.3, 1.35, prevLeftP2);
          updateSaberSlot(3, true, 1.35, 1.35 + Math.sin(elapsedSec * 2.2) * 0.1, prevRightP2);
        }
      } else {
        updateSaberSlot(2, false, 0, 1.4, prevLeftP2);
        updateSaberSlot(3, false, 0, 1.4, prevRightP2);
      }

      // 2) Gameplay Update
      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        elapsedPlayRef.current += dt;

        if (saberModeRef.current === 'match') {
          remainingRef.current = Math.max(0, remainingRef.current - dt);
          const ceilSec = Math.ceil(remainingRef.current);
          if (ceilSec !== lastSecUi) {
            lastSecUi = ceilSec;
            setRemainingSec(remainingRef.current);
          }
          if (remainingRef.current <= 0) {
            finishGame();
          }
        }

        if (phaseRef.current === 'PLAYING') {
          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0) {
            spawnFlyingTarget(elapsedPlayRef.current);
            const cadence = Math.max(0.78, 1.42 - elapsedPlayRef.current * 0.012);
            spawnTimerRef.current = cadence + Math.random() * 0.25;
          }

          let frontTarget: FlyingTargetRuntime | null = null;

          for (const t of targetsRef.current) {
            if (!t.active) continue;

            t.vy -= 1.1 * dt;
            t.x += t.vx * dt;
            t.y += t.vy * dt;
            t.z += t.vz * dt;
            t.rotX += t.vrotX * dt;
            t.rotY += t.vrotY * dt;
            t.rotZ += t.vrotZ * dt;

            t.highlight = t.z > -0.4 && t.z < 3.1 ? 1 : 0;

            if (t.z > 3.65 || t.y < -1.5) {
              t.active = false;
              continue;
            }

            if (!frontTarget || t.z > frontTarget.z) {
              frontTarget = t;
            }

            // Check collisions with active Magic Sabers in the foreground saber zone
            if (t.z >= 0.05 && t.z <= 3.15) {
              for (let sIdx = 0; sIdx < sabers.length; sIdx++) {
                const sb = sabers[sIdx];
                if (!sb.active) continue;

                // Saber hilt + upper blade center approximation
                const bladeCenterX = sb.x;
                const bladeCenterY = sb.y + 0.42;
                const distHilt = Math.hypot(t.x - sb.x, t.y - sb.y);
                const distMid = Math.hypot(t.x - bladeCenterX, t.y - bladeCenterY);
                const minDist = Math.min(distHilt, distMid);
                const hitRadius = t.kind === 'bomb' ? 0.68 : 0.92;

                const swingSpeed = Math.hypot(sb.vx, sb.vy);
                const minSpeedNeeded = t.kind === 'bomb' ? 0 : 0.45;

                if (minDist <= hitRadius && swingSpeed >= minSpeedNeeded) {
                  handleTargetSliced(t, sb, sIdx < 2 ? 1 : 2);
                  break;
                }
              }
            }
          }

          const cueKey = frontTarget ? `${frontTarget.id}:${frontTarget.kind}:${frontTarget.direction}` : '';
          if (cueKey !== nextCueKeyRef.current) {
            nextCueKeyRef.current = cueKey;
            setNextTargetCue(
              frontTarget
                ? { kind: frontTarget.kind, direction: frontTarget.direction }
                : null,
            );
          }
        }
      }

      world.stepAndRender(dt, elapsedSec, frameMs, targetsRef.current, sabers);

      if (world.needsFenceSync()) {
        fenceTimerId = world.waitFenceAndSchedule(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (world.needsFenceSync()) {
      tick();
    } else {
      rafId = requestAnimationFrame(tick);
    }

    const cleanup = registerMemoryCleanup(() => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(fenceTimerId);
      stopResizeObserve();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      world.dispose();
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(fenceTimerId);
      cleanup();
      stopResizeObserve();
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      world.dispose();
      worldRef.current = null;
    };
  }, [finishGame, showBanner, triggerExplosionFlash]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    pointerPosRef.current = {
      x: clamp(nx * 2.75, -2.65, 2.65),
      y: clamp(1.48 + ny * 1.28, 0.35, 2.85),
      activeAt: performance.now(),
    };
  };

  const timerPct =
    saberMode === 'training'
      ? 100
      : Math.max(0, Math.min(100, (remainingSec / ROUND_DURATION_SEC) * 100));

  const comboTitle =
    combo >= 6 ? '¡SABLE LEGENDARIO!' : combo >= 3 ? '¡NINJA VELOZ!' : '¡BUENA RACHA!';

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerMove}
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden bg-[#38BDF8] select-none touch-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/30 bg-[#38BDF8] shadow-2xl select-none touch-none'
      }
    >
      {/* Same Dojo Background Image as Pose Dojo 2D */}
      <img
        src="/assets/pose-dojo-2d-bg.webp"
        alt=""
        aria-hidden="true"
        decoding="async"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover"
      />

      {/* Transparent Three.js WebGL Stage: 3D Flying Fruits + Lottie Bombs & Explosions + Magic Sabers */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Brief Warm Explosion Screen Flash when a Bomb is sliced */}
      {explosionFlash && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(circle_at_center,rgba(253,224,71,0.45)_0%,rgba(249,115,22,0.38)_48%,rgba(220,38,38,0.48)_100%)]"
        />
      )}

      {/* TOP HUD ROW (Cartoon Arcade Style matching PoseDojo2D & SuperPortero) */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Score Capsules + Live Combo Multiplier Badge */}
        <div className="flex flex-col items-start gap-2">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_rgba(0,34,128,0.65)]">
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
              <div className="flex items-center gap-2 bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[3px] border-[#FCA5A5] rounded-full pl-2 pr-4 py-1 shadow-[0_5px_0_rgba(127,29,29,0.65)]">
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

          {combo >= 2 && phase === 'PLAYING' && (
            <div className="animate-pop-in inline-flex items-center gap-2 bg-gradient-to-b from-[#FDE047] via-[#FACC15] to-[#F97316] border-[3px] border-white rounded-full px-4 py-1 shadow-[0_4px_0_#9A3412]">
              <span
                className="font-cartoon text-lg sm:text-2xl font-bold text-white tracking-wide leading-none"
                style={{
                  WebkitTextStroke: '4px #003BB5',
                  paintOrder: 'stroke fill',
                }}
              >
                COMBO x{combo}
              </span>
              <span className="font-cartoon text-xs sm:text-sm font-bold text-[#7C2D12] uppercase">
                {comboTitle}
              </span>
            </div>
          )}
        </div>

        {/* Top-Right: Stopwatch Pill + Training End / Pause */}
        <div className="flex items-center gap-2">
          <div className="flex flex-col items-center gap-1">
            <div className="relative flex items-center bg-gradient-to-b from-[#1E3A8A] to-[#0F2461] border-[3px] border-[#93C5FD] rounded-full pl-11 pr-5 py-1 shadow-[0_4px_0_rgba(15,23,42,0.5)]">
              <svg viewBox="0 0 44 44" className="w-11 h-11 absolute -left-2 -top-1" aria-hidden="true">
                <rect x="17" y="1" width="10" height="5" rx="2" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.5" />
                <circle cx="22" cy="24" r="16" fill="#FACC15" stroke="#FFFFFF" strokeWidth="2.5" />
                <circle cx="22" cy="24" r="12" fill="#FFFFFF" />
                <line x1="22" y1="24" x2="22" y2="15" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
                <line x1="22" y1="24" x2="29" y2="27" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
              <span
                className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
                style={{ textShadow: '0 2px 0 #09153E' }}
              >
                {formatClock(remainingSec, saberMode === 'training')}
              </span>
            </div>

            {saberMode === 'match' && (
              <div className="w-36 sm:w-44 h-3.5 rounded-full bg-[#0F2461] border-2 border-[#93C5FD] p-0.5 shadow-[0_3px_0_rgba(15,23,42,0.45)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-b from-[#FDE047] via-[#FACC15] to-[#EAB308] transition-[width] duration-100"
                  style={{ width: `${Math.max(4, timerPct)}%` }}
                />
              </div>
            )}
          </div>

          {saberMode === 'training' && (phase === 'PLAYING' || phase === 'PAUSED') && (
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
              className="pointer-events-auto w-11 h-11 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] hover:brightness-105 cursor-pointer"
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

      {/* HERO CARTOON TITLE BANNER (Matching Pose Dojo Combo Text Style) */}
      <div className="pointer-events-none absolute top-[72px] sm:top-[82px] inset-x-0 z-10 flex items-center justify-center px-3">
        <div className="flex items-center gap-2 sm:gap-3">
          <svg viewBox="0 0 46 36" className="w-8 h-7 sm:w-11 sm:h-9 shrink-0 -rotate-6" aria-hidden="true">
            <polygon points="4,4 38,14 34,21 2,16" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
            <polygon points="10,24 42,24 42,31 8,33" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          </svg>

          <h1
            className="font-cartoon text-2xl sm:text-4xl md:text-[42px] font-bold tracking-wide leading-none text-center"
            style={{
              WebkitTextStroke: '6px #003BB5',
              paintOrder: 'stroke fill',
              textShadow: '0 4px 0 #002375, 0 7px 14px rgba(0, 35, 117, 0.45)',
            }}
          >
            <span className="text-white">¡SABLE </span>
            <span className="text-[#FACC15]">MÁGICO!</span>
          </h1>

          <svg viewBox="0 0 46 36" className="w-8 h-7 sm:w-11 sm:h-9 shrink-0 rotate-6" aria-hidden="true">
            <polygon points="42,4 8,14 12,21 44,16" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
            <polygon points="36,24 4,24 4,31 38,33" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          </svg>
        </div>
      </div>

      {/* CENTER LIVE COMBO / PERFECT SLICE POPUP BANNER */}
      {cueBanner && phase === 'PLAYING' && (
        <div
          key={cueBanner.id}
          className="pointer-events-none absolute top-[134px] sm:top-[150px] left-1/2 -translate-x-1/2 z-20 animate-pop-in flex flex-col items-center gap-1"
        >
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 34 32" className="w-7 h-7 shrink-0 -rotate-12" aria-hidden="true">
              <polygon points="2,6 28,12 25,18 2,14" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.4" />
              <polygon points="6,23 30,22 29,28 4,30" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.4" />
            </svg>
            <div
              className="font-cartoon text-2xl sm:text-4xl font-bold tracking-wide whitespace-nowrap text-center"
              style={{
                color:
                  cueBanner.tone === 'bomb'
                    ? '#FCA5A5'
                    : cueBanner.tone === 'gold' || cueBanner.tone === 'combo'
                      ? '#FDE047'
                      : cueBanner.tone === 'perfect'
                        ? '#4ADE80'
                        : '#FFFFFF',
                WebkitTextStroke:
                  cueBanner.tone === 'bomb' ? '6px #7F1D1D' : '6px #003BB5',
                paintOrder: 'stroke fill',
                textShadow: '0 4px 0 rgba(15,23,42,0.55)',
              }}
            >
              {cueBanner.headline}
            </div>
            <svg viewBox="0 0 34 32" className="w-7 h-7 shrink-0 rotate-12 scale-x-[-1]" aria-hidden="true">
              <polygon points="2,6 28,12 25,18 2,14" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.4" />
              <polygon points="6,23 30,22 29,28 4,30" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.4" />
            </svg>
          </div>

          {cueBanner.subline && (
            <div
              className={`px-4 py-0.5 rounded-full border-2 border-white font-cartoon text-xs sm:text-sm font-bold text-white shadow-[0_3px_0_rgba(15,23,42,0.45)] whitespace-nowrap ${
                cueBanner.tone === 'bomb'
                  ? 'bg-[#EF4444]'
                  : cueBanner.tone === 'gold' || cueBanner.tone === 'combo'
                    ? 'bg-[#F97316]'
                    : 'bg-[#22C55E]'
              }`}
            >
              {cueBanner.subline}
            </div>
          )}
        </div>
      )}

      {/* NEXT TARGET DIRECTION CUE PILL (Bottom-Center, only in Arrows mode) */}
      {!isFreeSlice && phase === 'PLAYING' && nextTargetCue && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[92vw]">
          <div
            className={`bg-[#FFFDF8] border-[4px] rounded-full px-5 sm:px-7 py-2 shadow-[0_6px_0_#002A80] flex items-center gap-3 ${
              nextTargetCue.kind === 'bomb' ? 'border-[#EF4444]' : 'border-[#0044CC]'
            }`}
          >
            <span className="text-2xl sm:text-3xl leading-none">
              {KIND_META[nextTargetCue.kind].emoji}
            </span>
            <div className="text-left leading-tight">
              <div
                className={`font-cartoon text-sm sm:text-lg font-bold whitespace-nowrap ${
                  nextTargetCue.kind === 'bomb' ? 'text-[#DC2626]' : 'text-[#0044CC]'
                }`}
              >
                {nextTargetCue.kind === 'bomb'
                  ? '¡BOMBA EN CAMINO!'
                  : `${DIR_LABEL[nextTargetCue.direction].arrow} ${DIR_LABEL[nextTargetCue.direction].text}`}
              </div>
              <div className="font-cartoon text-xs font-bold text-slate-600 whitespace-nowrap">
                {nextTargetCue.kind === 'bomb'
                  ? '¡Aparta las manos para esquivarla!'
                  : 'Corta al vuelo en la dirección de la flecha'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subtle control hint in non-fullscreen */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-10 hidden sm:flex items-center gap-2 bg-[#0F2461]/85 border-2 border-[#93C5FD] text-white px-3.5 py-1.5 rounded-full text-xs font-bold shadow">
          {handsConnected ? (
            <>
              <Hand className="w-4 h-4 text-[#FACC15]" />
              <span>Sables en manos activos</span>
            </>
          ) : (
            <>
              <MousePointer className="w-4 h-4 text-[#FACC15]" />
              <span>Desliza ratón, manos o flechas</span>
            </>
          )}
        </div>
      )}

      {/* PAUSED OVERLAY */}
      {phase === 'PAUSED' && (
        <div className="absolute inset-0 z-30 bg-[#061529]/55 flex items-center justify-center p-4">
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
                onClick={() => startRound()}
                className="w-full h-11 rounded-2xl bg-sky-100 hover:bg-sky-200 text-[#0044CC] font-cartoon text-base font-bold border-2 border-[#93C5FD] cursor-pointer"
              >
                Reiniciar partida
              </button>
              {saberMode === 'training' && (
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

      {/* READY OVERLAY */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-[#061529]/50 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-5 sm:p-7 max-w-lg w-full text-center shadow-[0_12px_0_#002A80] space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#FACC15] border-2 border-[#CA8A04] text-[#0F172A] font-cartoon text-xs font-bold tracking-wide">
              <Sparkles className="w-3.5 h-3.5" />
              {isFreeSlice
                ? `NINJA SIN FLECHAS · RÉCORD: ${bestScore} PTS`
                : `NINJA CON FLECHAS · RÉCORD: ${bestScore} PTS`}
            </div>

            <h2 className="font-cartoon text-3xl sm:text-4xl font-bold text-[#0044CC] leading-tight">
              {isFreeSlice ? '¡Corta Frutas Libre!' : '¡Corta Frutas al Vuelo!'}
            </h2>

            <p className="text-xs sm:text-sm text-slate-700 font-semibold leading-relaxed">
              {isFreeSlice ? (
                <>
                  Las frutas vuelan limpias <strong>sin círculos ni flechas</strong>. Mueve tus{' '}
                  <strong>Sables Mágicos</strong> en cualquier dirección para cortarlas y esquiva las{' '}
                  <strong>bombas explosivas</strong>.
                </>
              ) : (
                <>
                  Las frutas vuelan desde el dojo con una flecha brillante. Mueve tus manos como{' '}
                  <strong>Sables Mágicos</strong> en la dirección de la flecha para sumar{' '}
                  <strong>¡Cortes Perfectos y Combos!</strong> y esquiva las bombas.
                </>
              )}
            </p>

            {/* 1P / 2P Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                <User className="w-4 h-4" />1 Niño (2 Sables)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white shadow'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                <Users className="w-4 h-4" />2 Niños (Azul vs Rojo)
              </button>
            </div>

            {/* Match 45s vs Training Infinite Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-amber-50 border-2 border-amber-300 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  saberModeRef.current = 'match';
                  setSaberMode('match');
                }}
                className={`py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  saberMode === 'match'
                    ? 'bg-amber-400 text-slate-950 shadow'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                <Timer className="w-4 h-4" />
                Partida 45s
              </button>
              <button
                type="button"
                onClick={() => {
                  saberModeRef.current = 'training';
                  setSaberMode('training');
                }}
                className={`py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  saberMode === 'training'
                    ? 'bg-emerald-500 text-white shadow'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                <InfinityIcon className="w-4 h-4" />
                Entreno Sin Límite
              </button>
            </div>

            <button
              type="button"
              onClick={() => startRound()}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#4ADE80] to-[#16A34A] hover:brightness-105 active:translate-y-0.5 text-white font-cartoon text-xl font-bold border-4 border-white shadow-[0_5px_0_#14532D] transition-all cursor-pointer"
              style={{ textShadow: '0 2px 0 #14532D' }}
            >
              ¡ACTIVAR SABLE MÁGICO! ⚔️
            </button>

            {onSwitchVariant && (
              <button
                type="button"
                onClick={onSwitchVariant}
                className="w-full h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
              >
                {isFreeSlice
                  ? 'Cambiar a versión Con Círculos y Flechas →'
                  : 'Probar versión Sin Círculos ni Flechas (Libre) →'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* FINISHED OVERLAY */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-30 bg-[#061529]/60 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_#002A80]">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-400 text-white flex items-center justify-center shadow-[0_4px_0_#B45309]">
              <Trophy className="w-9 h-9" />
            </div>

            <h2 className="font-cartoon text-3xl font-bold text-[#0044CC]">
              {playerCount === 1
                ? '¡Maestro del Sable!'
                : scoreP1 === scoreP2
                  ? '¡Empate Ninja!'
                  : scoreP1 > scoreP2
                    ? '¡Gana Sable Azul!'
                    : '¡Gana Sable Rojo!'}
            </h2>

            {unlockedBadge && (
              <div className="inline-block px-3.5 py-1 rounded-full bg-amber-300 border-2 border-amber-500 text-slate-900 text-xs font-extrabold">
                ⭐ Nuevo Logro: {unlockedBadge}
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-4 border-[#93C5FD]">
                <div className="text-xs font-bold opacity-90">🔵 Puntuación Final</div>
                <div className="font-cartoon tabular-nums text-4xl font-bold">{scoreP1} pts</div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-4 border-[#93C5FD]">
                  <div className="text-xs font-bold opacity-90">🔵 Sable Azul</div>
                  <div className="font-cartoon tabular-nums text-3xl font-bold">{scoreP1} pts</div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-4 border-[#FCA5A5]">
                  <div className="text-xs font-bold opacity-90">🔴 Sable Rojo</div>
                  <div className="font-cartoon tabular-nums text-3xl font-bold">{scoreP2} pts</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 text-xs font-bold text-slate-700">
              <div className="bg-sky-50 border-2 border-sky-200 rounded-xl py-2 px-3">
                <div className="text-slate-500">Combo Máximo</div>
                <div className="font-cartoon text-lg text-[#0044CC]">x{maxCombo}</div>
              </div>
              <div className="bg-emerald-50 border-2 border-emerald-200 rounded-xl py-2 px-3">
                <div className="text-slate-500">Cortes Perfectos</div>
                <div className="font-cartoon text-lg text-emerald-700">{perfectCount}</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => startRound()}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#EAB308] hover:brightness-105 text-[#0F172A] font-cartoon text-xl font-bold border-4 border-white shadow-[0_5px_0_#92400E] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              ¡CORTAR OTRA VEZ!
            </button>

            {onSwitchVariant && (
              <button
                type="button"
                onClick={onSwitchVariant}
                className="w-full h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
              >
                {isFreeSlice
                  ? 'Cambiar a versión Con Círculos y Flechas →'
                  : 'Probar versión Sin Círculos ni Flechas (Libre) →'}
              </button>
            )}
          </div>
        </div>
      )}

      {(contextLost || webglError) && (
        <div className="absolute inset-0 z-40 bg-slate-950/92 flex items-center justify-center p-6 text-center">
          <div className="max-w-md space-y-4">
            <p className="text-sm font-bold text-amber-300">
              {webglError
                ? 'No se pudo iniciar WebGL 3D en este televisor o navegador.'
                : 'El contexto 3D WebGL se ha reiniciado. Recarga la vista si no vuelve automáticamente.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={() => {
                  window.location.href = '/?mode=tv&game=fruit-catcher&view=play';
                }}
                className="px-4 py-2 rounded-xl bg-sky-500 text-white font-extrabold text-xs cursor-pointer"
              >
                Ir a Cazafrutas 2D
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
