import { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, Gauge, Hand, MousePointer, Pause, Play, RotateCcw, Star, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { type PaddleVisualTarget, RemoWorld3D } from '../three/mokoRemo/remoWorld3d';
import type { GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { observeElementResize } from '../utils/tvCompatPolyfills';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface MokoRemoGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';
type RemoMode = 'sprint' | 'free';

interface ArmMotionState {
  prevX: number | null;
  prevY: number | null;
  prevAt: number;
  smoothSpeed: number; // smoothed normalized velocity (units/sec)
  smoothX: number;
  smoothY: number;
  strokeCycle: number;
  impulseTimer: number;
  impulsePower: number;
  lastSplashAt: number;
  wasDipped: boolean;
  flash: number;
}

const ROUND_SEC = 60;
const IDLE_GLIDE_MPS = 0.75;
const MAX_SPEED_MPS = 14.5;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number, countUp = false): string {
  const s = Math.max(0, countUp ? Math.floor(sec) : Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function createArmMotion(): ArmMotionState {
  return {
    prevX: null,
    prevY: null,
    prevAt: 0,
    smoothSpeed: 0,
    smoothX: 0,
    smoothY: 0,
    strokeCycle: 0,
    impulseTimer: 0,
    impulsePower: 0,
    lastSplashAt: 0,
    wasDipped: false,
    flash: 0,
  };
}

function createDefaultPaddleTarget(side: 'left' | 'right', isP2 = false): PaddleVisualTarget {
  const spread = isP2 ? 0.68 : 0.88;
  return {
    x: side === 'left' ? -spread : spread,
    y: 0.04,
    pullZ: 0,
    dip: 0.15,
    flash: 0,
  };
}

function MokoRemoLogoSvg() {
  return (
    <svg
      viewBox="0 0 360 104"
      className="w-48 sm:w-64 h-auto mx-auto"
      role="img"
      aria-label="Moko Remo 3D"
    >
      <defs>
        <linearGradient id="remoGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>

      {/* Crossed Paddles Emblem */}
      <g transform="translate(56, 52)">
        <circle cx="0" cy="0" r="34" fill="#0EA5E9" stroke="#0033AA" strokeWidth="5" />
        <g transform="rotate(-36)">
          <rect x="-4" y="-26" width="8" height="36" rx="3" fill="#FDE68A" stroke="#0033AA" strokeWidth="2.5" />
          <ellipse cx="0" cy="18" rx="9" ry="13" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2.5" />
        </g>
        <g transform="rotate(36)">
          <rect x="-4" y="-26" width="8" height="36" rx="3" fill="#FDE68A" stroke="#0033AA" strokeWidth="2.5" />
          <ellipse cx="0" cy="18" rx="9" ry="13" fill="#EF4444" stroke="#FFFFFF" strokeWidth="2.5" />
        </g>
        <path
          d="M-24,18 Q-12,11 0,18 T24,18"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      </g>

      {/* MOKO */}
      <text
        x="215"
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

      {/* REMO 3D */}
      <text
        x="215"
        y="84"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="40"
        letterSpacing="1"
        fill="url(#remoGold)"
        stroke="#0033AA"
        strokeWidth="10"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        REMO 3D
      </text>
    </svg>
  );
}

export function MokoRemoGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: MokoRemoGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<RemoWorld3D | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [remoMode, setRemoMode] = useState<RemoMode>('sprint');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [distanceM, setDistanceM] = useState(0);
  const [distanceP1, setDistanceP1] = useState(0);
  const [distanceP2, setDistanceP2] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [zoneLabel, setZoneLabel] = useState('Valle Soleado');
  const [duckGapM, setDuckGapM] = useState(18);
  const [banner, setBanner] = useState<{
    text: string;
    tone: 'gold' | 'flower' | 'duck';
  } | null>(null);
  const [handsConnected, setHandsConnected] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['moko-remo']?.bestScore ?? 0,
  );

  const phaseRef = useRef<Phase>('READY');
  const remoModeRef = useRef<RemoMode>('sprint');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);
  remoModeRef.current = remoMode;
  playerCountRef.current = playerCount;
  onGameStateRef.current = onGameStateChange;
  externalPausedRef.current = externalPaused;

  const telP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const skelP1Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  const skelP2Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  if (telemetryP1) telP1Ref.current = telemetryP1;
  if (telemetryP2) telP2Ref.current = telemetryP2;

  // Arm motion & paddle visual targets
  const armsRef = useRef({
    p1L: createArmMotion(),
    p1R: createArmMotion(),
    p2L: createArmMotion(),
    p2R: createArmMotion(),
  });
  const paddlesRef = useRef<{
    p1Left: PaddleVisualTarget;
    p1Right: PaddleVisualTarget;
    p2Left: PaddleVisualTarget;
    p2Right: PaddleVisualTarget;
  }>({
    p1Left: createDefaultPaddleTarget('left', false),
    p1Right: createDefaultPaddleTarget('right', false),
    p2Left: createDefaultPaddleTarget('left', true),
    p2Right: createDefaultPaddleTarget('right', true),
  });

  // Mouse / touch pointer movement fallback
  const pointerTrackerRef = useRef<{
    x: number | null;
    y: number | null;
    at: number;
    speed: number;
    sideBias: number; // -1 left .. +1 right
    activeAt: number;
  }>({
    x: null,
    y: null,
    at: 0,
    speed: 0,
    sideBias: 0,
    activeAt: 0,
  });

  // Simulation runtime refs
  const distanceRef = useRef(0);
  const duckDistRef = useRef(18);
  const duckWasAheadRef = useRef(true);
  const turboTimerRef = useRef(0);
  const gateCooldownRef = useRef<Map<number, number>>(new Map());
  const bannerTimerRef = useRef<number | null>(null);
  const p1ShareRef = useRef(0);
  const p2ShareRef = useRef(0);
  const boatSpeedRef = useRef(IDLE_GLIDE_MPS);
  const remainingRef = useRef(ROUND_SEC);
  const recordedFinishRef = useRef(false);

  const showBanner = useCallback(
    (text: string, tone: 'gold' | 'flower' | 'duck', ms = 1150) => {
      setBanner({ text, tone });
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = window.setTimeout(() => setBanner(null), ms);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Subscribe to camera telemetry bus (for mobile camera & desktop pose)
  useEffect(() => {
    const ingest = (pkt: TelemetryPacket) => {
      const now = performance.now();
      if (pkt.playerSlot === 2) {
        telP2Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 7) {
          skelP2Ref.current = { pts: pkt.skeleton, at: now };
        }
      } else {
        telP1Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 7) {
          skelP1Ref.current = { pts: pkt.skeleton, at: now };
        }
        if (pkt.p2?.skeleton && pkt.p2.skeleton.length >= 7) {
          skelP2Ref.current = { pts: pkt.p2.skeleton, at: now };
        }
      }
    };
    const latest1 = liveTelemetryBus.getLatest(1);
    if (latest1) ingest(latest1);
    const latest2 = liveTelemetryBus.getLatest(2);
    if (latest2) ingest(latest2);
    return liveTelemetryBus.subscribeTelemetry(ingest);
  }, []);

  const finishGame = useCallback(() => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const totalMeters = Math.round(distanceRef.current);
      const p1m =
        playerCountRef.current === 2 ? Math.round(p1ShareRef.current) : totalMeters;
      const p2m =
        playerCountRef.current === 2 ? Math.max(0, totalMeters - p1m) : undefined;

      setDistanceM(totalMeters);
      setDistanceP1(p1m);
      setDistanceP2(p2m ?? 0);

      const res = recordMokoGameResult({
        game: 'moko-remo',
        score: totalMeters,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records['moko-remo']?.bestScore ?? totalMeters);
      soundFx.playRoundFinish();

      onGameStateRef.current?.({
        game: 'moko-remo',
        status: 'FINISHED',
        jumps: p1m,
        jumpsP2: p2m,
        remainingSec: 0,
        durationSec: remoModeRef.current === 'free' ? Math.round(remainingRef.current) : ROUND_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const triggerManualPaddle = useCallback(
    (slot: 1 | 2, side: 'left' | 'right', power = 1.65) => {
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      const arm =
        slot === 1
          ? side === 'left'
            ? armsRef.current.p1L
            : armsRef.current.p1R
          : side === 'left'
            ? armsRef.current.p2L
            : armsRef.current.p2R;
      arm.impulseTimer = 0.34;
      arm.impulsePower = Math.max(arm.impulsePower, power);
      arm.flash = 1;
      const now = performance.now();
      if (now - arm.lastSplashAt > 170) {
        arm.lastSplashAt = now;
        worldRef.current?.spawnWaterSplash(side, 0.85);
        soundFx.playWaterSplash(0.8);
      }
    },
    [],
  );

  const startGameImmediate = useCallback(() => {
    armsRef.current = {
      p1L: createArmMotion(),
      p1R: createArmMotion(),
      p2L: createArmMotion(),
      p2R: createArmMotion(),
    };
    paddlesRef.current = {
      p1Left: createDefaultPaddleTarget('left', false),
      p1Right: createDefaultPaddleTarget('right', false),
      p2Left: createDefaultPaddleTarget('left', true),
      p2Right: createDefaultPaddleTarget('right', true),
    };
    distanceRef.current = 0;
    duckDistRef.current = 18;
    duckWasAheadRef.current = true;
    turboTimerRef.current = 0;
    gateCooldownRef.current.clear();
    p1ShareRef.current = 0;
    p2ShareRef.current = 0;
    boatSpeedRef.current = IDLE_GLIDE_MPS;
    const isFree = remoModeRef.current === 'free';
    remainingRef.current = isFree ? 0 : ROUND_SEC;
    recordedFinishRef.current = false;

    setDistanceM(0);
    setDistanceP1(0);
    setDistanceP2(0);
    setSpeedKmh(Math.round(IDLE_GLIDE_MPS * 3.6));
    setZoneLabel('Valle Soleado');
    setDuckGapM(18);
    setBanner(null);
    setRemainingSec(isFree ? 0 : ROUND_SEC);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: 'moko-remo',
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: playerCountRef.current === 2 ? 0 : undefined,
      remainingSec: isFree ? 0 : ROUND_SEC,
      durationSec: isFree ? 0 : ROUND_SEC,
      playerCount: playerCountRef.current,
    });
  }, []);

  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: startGameImmediate,
    externalPaused,
  });

  const startGame = useCallback(() => {
    if (!isCountingDown) beginCountdown();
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
      game: 'moko-remo',
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED'
          ? 'PLAYING'
          : phaseRef.current,
      countdownSec: countdownSec ?? undefined,
      jumps: playerCount === 2 ? Math.round(p1ShareRef.current) : Math.round(distanceRef.current),
      jumpsP2: playerCount === 2 ? Math.round(p2ShareRef.current) : undefined,
      remainingSec: Math.max(0, Math.ceil(remainingRef.current)),
      durationSec: remoModeRef.current === 'free' ? Math.round(remainingRef.current) : ROUND_SEC,
      playerCount,
    });
  }, [playerCount, isCountingDown, countdownSec, phase]);

  // Keyboard & TV remote controls
  useEffect(() => {
    let lastAutoSide: 'left' | 'right' = 'right';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
          e.preventDefault();
          startGame();
          return;
        }
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'PAUSED') {
          e.preventDefault();
          togglePause();
          return;
        }
      }
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;

      const isDual = playerCountRef.current === 2;
      if (e.code === 'KeyA') {
        e.preventDefault();
        triggerManualPaddle(1, 'left', 1.9);
      } else if (e.code === 'KeyD') {
        e.preventDefault();
        triggerManualPaddle(1, 'right', 1.9);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        triggerManualPaddle(isDual ? 2 : 1, 'left', 1.9);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        triggerManualPaddle(isDual ? 2 : 1, 'right', 1.9);
      } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        lastAutoSide = lastAutoSide === 'left' ? 'right' : 'left';
        triggerManualPaddle(1, lastAutoSide, 1.85);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startGame, togglePause, triggerManualPaddle]);

  // Main 3D First-Person Rowing World + Arm-Speed Physics Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let world: RemoWorld3D;
    try {
      world = new RemoWorld3D(mount, playerCount, () => setWebglError(true));
      worldRef.current = world;
    } catch {
      setWebglError(true);
      return;
    }

    const stopResize = observeElementResize(mount, () => world.resize());
    const unregisterCleanup = registerMemoryCleanup(() => world.dispose());

    const handCh1 = new StabilizedHandChannel();
    const handCh2 = new StabilizedHandChannel();

    let rafId = 0;
    let prevMs = performance.now();
    let uiSyncAccum = 0;

    const updateArmFromPoint = (
      arm: ArmMotionState,
      pt: MiniSkeletonPoint | null,
      shCenterX: number,
      shCenterY: number,
      side: 'left' | 'right',
      isP2: boolean,
      now: number,
      dt: number,
      target: PaddleVisualTarget,
      allowSplash: boolean,
    ) => {
      const baseSpread = isP2 ? 0.68 : 0.88;
      const baseSign = side === 'left' ? -1 : 1;

      if (pt) {
        if (arm.prevX !== null && arm.prevY !== null && arm.prevAt > 0) {
          const sampleDt = (now - arm.prevAt) / 1000;
          if (sampleDt > 0.008 && sampleDt < 0.35) {
            const dx = pt.x - arm.prevX;
            const dy = pt.y - arm.prevY;
            const dist = Math.hypot(dx, dy);
            // Ignore tiny sensor jitter & extreme tracking jumps
            if (dist > 0.005 && dist < 0.42) {
              const instVel = Math.min(4.2, dist / sampleDt);
              arm.smoothSpeed = arm.smoothSpeed + (instVel - arm.smoothSpeed) * Math.min(1, dt * 11);
            } else if (dist <= 0.005) {
              arm.smoothSpeed = Math.max(0, arm.smoothSpeed - dt * 3.8);
            }
          }
        }
        arm.prevX = pt.x;
        arm.prevY = pt.y;
        arm.prevAt = now;

        const normRelX = clamp((pt.x - shCenterX) * 1.15, -0.5, 0.5);
        const normRelY = clamp((shCenterY - pt.y) * 1.05, -0.4, 0.55);
        arm.smoothX += (normRelX - arm.smoothX) * Math.min(1, dt * 14);
        arm.smoothY += (normRelY - arm.smoothY) * Math.min(1, dt * 14);

        // Animate continuous elliptical rowing stroke proportional to arm speed
        if (arm.smoothSpeed > 0.14) {
          const strokeFreq = 1.8 + arm.smoothSpeed * 3.4;
          arm.strokeCycle += dt * strokeFreq;
        }
        const wavePull = Math.sin(arm.strokeCycle);
        const waveDip = Math.max(0, Math.cos(arm.strokeCycle));

        target.x = baseSign * baseSpread + arm.smoothX * (isP2 ? 0.38 : 0.55);
        target.y = clamp(arm.smoothY * 0.72, -0.24, 0.38);
        target.pullZ = clamp(wavePull * Math.min(0.55, 0.14 + arm.smoothSpeed * 0.24), -0.55, 0.55);
        target.dip = clamp(
          (arm.smoothSpeed > 0.16 ? 0.25 + waveDip * 0.75 : 0.1) + Math.max(0, -arm.smoothY) * 0.45,
          0.08,
          1,
        );
      } else {
        // Decay speed cleanly if hand is absent
        arm.smoothSpeed = Math.max(0, arm.smoothSpeed - dt * 4.5);

        if (arm.impulseTimer > 0) {
          arm.impulseTimer = Math.max(0, arm.impulseTimer - dt);
          const p = 1 - arm.impulseTimer / 0.34;
          target.x = baseSign * baseSpread;
          target.y = Math.sin(p * Math.PI) * -0.14;
          target.pullZ = Math.cos(p * Math.PI) * -0.52;
          target.dip = Math.sin(p * Math.PI) * 0.95;
        } else {
          // Pointer movement fallback animation if active
          const ptr = pointerTrackerRef.current;
          const ptrActive = now - ptr.activeAt < 350 && ptr.speed > 0.05;
          if (!isP2 && ptrActive) {
            const sideGain =
              side === 'left'
                ? clamp(1 - ptr.sideBias * 0.5, 0.55, 1.35)
                : clamp(1 + ptr.sideBias * 0.5, 0.55, 1.35);
            const effSpeed = ptr.speed * sideGain;
            arm.smoothSpeed = Math.max(arm.smoothSpeed, effSpeed);
            arm.strokeCycle += dt * (2.2 + effSpeed * 3.2);
            target.x = baseSign * baseSpread;
            target.y = (0.5 - (ptr.y ?? 0.5)) * 0.32;
            target.pullZ = Math.sin(arm.strokeCycle) * 0.48;
            target.dip = clamp(0.2 + Math.max(0, Math.cos(arm.strokeCycle)) * 0.78, 0.1, 1);
          } else {
            target.x = baseSign * baseSpread;
            target.y = Math.sin(now * 0.002 + (side === 'left' ? 0 : 1.5)) * 0.025;
            target.pullZ = 0;
            target.dip = 0.14;
          }
        }
      }

      if (arm.impulseTimer > 0 && pt) {
        arm.impulseTimer = Math.max(0, arm.impulseTimer - dt);
        arm.smoothSpeed = Math.max(arm.smoothSpeed, arm.impulsePower);
      } else if (arm.impulseTimer <= 0) {
        arm.impulsePower = 0;
      }

      arm.flash = Math.max(0, arm.flash - dt * 3.5);
      const effectiveSpeed = Math.max(arm.smoothSpeed, arm.impulseTimer > 0 ? arm.impulsePower : 0);
      if (effectiveSpeed > 1.25) {
        arm.flash = Math.max(arm.flash, clamp((effectiveSpeed - 1.25) * 0.45, 0, 0.85));
      }
      target.flash = arm.flash;

      // Water splash when paddle dips firmly into the river
      const isDippedNow = target.dip > 0.62 && effectiveSpeed > 0.25;
      if (allowSplash && isDippedNow && !arm.wasDipped && now - arm.lastSplashAt > 210) {
        arm.lastSplashAt = now;
        const strength = clamp(effectiveSpeed / 2.2, 0.35, 1.15);
        world.spawnWaterSplash(side, strength);
        soundFx.playWaterSplash(strength);
      }
      arm.wasDipped = isDippedNow;

      return effectiveSpeed;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) / 1000));
      prevMs = now;

      // Decay pointer fallback velocity smoothly
      const ptr = pointerTrackerRef.current;
      if (now - ptr.activeAt > 90) {
        ptr.speed = Math.max(0, ptr.speed - dt * 4.5);
      }

      // Read camera skeleton hands even on READY screen so user sees their 1st-person paddles move live!
      const skel1 = skelP1Ref.current;
      const skel2 = skelP2Ref.current;
      const p1Fresh = Boolean(skel1 && now - skel1.at < 550);
      const p2Fresh = Boolean(skel2 && now - skel2.at < 550);
      const frame1 = handCh1.extractRaw(p1Fresh ? skel1?.pts : undefined, now);
      const frame2 = handCh2.extractRaw(p2Fresh ? skel2?.pts : undefined, now);
      const hasAnyHands = Boolean(frame1.left || frame1.right || frame2.left || frame2.right);
      setHandsConnected((prev) => (prev === hasAnyHands ? prev : hasAnyHands));

      const isPlaying = phaseRef.current === 'PLAYING' && !externalPausedRef.current;

      const s1L = updateArmFromPoint(
        armsRef.current.p1L,
        frame1.left,
        frame1.shCenterX,
        frame1.shCenterY,
        'left',
        false,
        now,
        dt,
        paddlesRef.current.p1Left,
        isPlaying,
      );
      const s1R = updateArmFromPoint(
        armsRef.current.p1R,
        frame1.right,
        frame1.shCenterX,
        frame1.shCenterY,
        'right',
        false,
        now,
        dt,
        paddlesRef.current.p1Right,
        isPlaying,
      );

      let s2L = 0;
      let s2R = 0;
      if (playerCount === 2) {
        s2L = updateArmFromPoint(
          armsRef.current.p2L,
          frame2.left,
          frame2.shCenterX,
          frame2.shCenterY,
          'left',
          true,
          now,
          dt,
          paddlesRef.current.p2Left,
          isPlaying,
        );
        s2R = updateArmFromPoint(
          armsRef.current.p2R,
          frame2.right,
          frame2.shCenterX,
          frame2.shCenterY,
          'right',
          true,
          now,
          dt,
          paddlesRef.current.p2Right,
          isPlaying,
        );
      }

      if (isPlaying) {
        // Timer update
        if (remoModeRef.current === 'free') {
          remainingRef.current += dt;
        } else {
          remainingRef.current = Math.max(0, remainingRef.current - dt);
          if (remainingRef.current <= 0) {
            setRemainingSec(0);
            finishGame();
          }
        }

        // Boat speed scales directly with arm rowing velocity!
        // Note: take weighted combination emphasizing both active arms (avg * 0.45 + max * 0.55)
        const p1Effort =
          (s1L + s1R) * 0.28 + Math.max(s1L, s1R) * 0.48;
        const p2Effort =
          playerCount === 2
            ? (s2L + s2R) * 0.28 + Math.max(s2L, s2R) * 0.48
            : 0;

        // Also support generic camera action fallback (if only coarse actions arrive)
        const pkt1 = telP1Ref.current;
        const actionFallback =
          !hasAnyHands &&
          pkt1?.activeActions?.some(
            (a) => a === 'HANDS_UP' || a === 'PUNCH' || a === 'RUN_IN_PLACE',
          )
            ? 1.15
            : 0;

        const combinedEffort =
          playerCount === 2
            ? (p1Effort + p2Effort) * 0.65
            : Math.max(p1Effort, actionFallback);

        const activeEffort = combinedEffort > 0.14 ? combinedEffort : 0;
        turboTimerRef.current = Math.max(0, turboTimerRef.current - dt);
        const turboAdd = turboTimerRef.current > 0 ? 4.8 : 0;
        const targetSpeed = clamp(
          IDLE_GLIDE_MPS + Math.pow(activeEffort, 1.04) * 5.2 + turboAdd,
          IDLE_GLIDE_MPS,
          MAX_SPEED_MPS + turboAdd,
        );

        const blendRate = targetSpeed > boatSpeedRef.current ? 4.8 : 1.55;
        boatSpeedRef.current +=
          (targetSpeed - boatSpeedRef.current) * Math.min(1, dt * blendRate);

        const stepDist = boatSpeedRef.current * dt;
        distanceRef.current += stepDist;

        // Check Whirlpools & Flower Arch Turbo Gates along river loop
        const riverLen = world.getRiverLengthM();
        const gates = world.getGates();
        const wrappedDist = ((distanceRef.current % riverLen) + riverLen) % riverLen;
        for (let i = 0; i < gates.length; i++) {
          const g = gates[i];
          let diff = Math.abs(wrappedDist - g.distanceM);
          if (diff > riverLen * 0.5) diff = riverLen - diff;
          if (diff < 2.9) {
            const prevHit = gateCooldownRef.current.get(g.id) ?? 0;
            if (now - prevHit > 6000) {
              gateCooldownRef.current.set(g.id, now);
              turboTimerRef.current = 2.4;
              boatSpeedRef.current = Math.min(MAX_SPEED_MPS + 4.8, boatSpeedRef.current + 4.8);
              if (g.kind === 'whirlpool') {
                soundFx.playBoostPad();
                showBanner('¡REMOLINO TURBO! ⚡', 'gold', 1150);
              } else {
                soundFx.playCoinCollect();
                showBanner('¡ARCO DE FLORES! 🌸 +TURBO', 'flower', 1150);
              }
            }
          }
        }

        // Advance Friendly Giant Duck Rival ("Liebre")
        const gapToDuck = duckDistRef.current - distanceRef.current;
        if (gapToDuck < -18) {
          // Player pulled far ahead -> duck dashes back ahead as next pace target
          duckDistRef.current += (boatSpeedRef.current + 6.2) * dt;
        } else {
          const duckPace = 5.9 + Math.sin(now * 0.00085) * 0.75;
          duckDistRef.current += duckPace * dt;
        }

        if (duckWasAheadRef.current && distanceRef.current >= duckDistRef.current) {
          duckWasAheadRef.current = false;
          soundFx.playVictoryPopup();
          showBanner('¡ADELANTASTE AL PATITO MOKO! 🦆', 'duck', 1350);
        } else if (!duckWasAheadRef.current && duckDistRef.current - distanceRef.current > 6.5) {
          duckWasAheadRef.current = true;
        }

        if (playerCount === 2) {
          const sumEff = p1Effort + p2Effort;
          if (sumEff > 0.05) {
            p1ShareRef.current += stepDist * (p1Effort / sumEff);
            p2ShareRef.current += stepDist * (p2Effort / sumEff);
          } else {
            p1ShareRef.current += stepDist * 0.5;
            p2ShareRef.current += stepDist * 0.5;
          }
        } else {
          p1ShareRef.current = distanceRef.current;
        }
      } else if (phaseRef.current === 'READY') {
        // Gentle scenic idle river drift before starting
        distanceRef.current += 0.9 * dt;
        duckDistRef.current = distanceRef.current + 14;
        boatSpeedRef.current = 0.9;
      }

      world.render({
        distanceM: distanceRef.current,
        duckDistanceM: duckDistRef.current,
        speedMps: boatSpeedRef.current,
        paddles: paddlesRef.current,
        nowMs: now,
        dtSec: dt,
      });

      uiSyncAccum += dt;
      if (isPlaying && uiSyncAccum >= 0.15) {
        uiSyncAccum = 0;
        const distInt = Math.round(distanceRef.current);
        const p1Int = Math.round(p1ShareRef.current);
        const p2Int = Math.max(0, distInt - p1Int);
        const secVal =
          remoModeRef.current === 'free'
            ? Math.floor(remainingRef.current)
            : Math.max(0, Math.ceil(remainingRef.current));

        const riverLen = world.getRiverLengthM();
        const uZone = (((distanceRef.current % riverLen) + riverLen) % riverLen) / riverLen;
        const nextZone =
          uZone < 0.24
            ? 'Valle Soleado'
            : uZone < 0.48
              ? 'Cascada y Arcoíris'
              : uZone < 0.74
                ? 'Cielo de Globos Moko'
                : 'Muelle Festivo';

        setZoneLabel(nextZone);
        setDuckGapM(Math.round(duckDistRef.current - distanceRef.current));
        setDistanceM(distInt);
        setDistanceP1(p1Int);
        setDistanceP2(p2Int);
        setSpeedKmh(Math.round(boatSpeedRef.current * 3.6));
        setRemainingSec(secVal);

        onGameStateRef.current?.({
          game: 'moko-remo',
          status: 'PLAYING',
          jumps: playerCount === 2 ? p1Int : distInt,
          jumpsP2: playerCount === 2 ? p2Int : undefined,
          remainingSec: secVal,
          durationSec: remoModeRef.current === 'free' ? secVal : ROUND_SEC,
          playerCount,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      unregisterCleanup();
      stopResize();
      world.dispose();
      worldRef.current = null;
    };
  }, [finishGame, playerCount, showBanner]);

  // Pointer / touch movement drives rowing speed naturally on mouse/touchscreen
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);
    const now = performance.now();
    const prev = pointerTrackerRef.current;

    if (prev.x !== null && prev.y !== null && prev.at > 0) {
      const dt = (now - prev.at) / 1000;
      if (dt > 0.006 && dt < 0.25) {
        const dist = Math.hypot(nx - prev.x, ny - prev.y);
        const rawVel = clamp(dist / dt, 0, 3.6);
        prev.speed = prev.speed + (rawVel * 0.9 - prev.speed) * 0.45;
      }
    }
    prev.x = nx;
    prev.y = ny;
    prev.at = now;
    prev.activeAt = now;
    prev.sideBias = (nx - 0.5) * 2;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    handlePointerMove(e);
    if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    triggerManualPaddle(1, nx < 0.5 ? 'left' : 'right', 1.85);
  };

  const speedPct = clamp(Math.round((speedKmh / 52) * 100), 4, 100);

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
      {/* Full-bleed First-Person 3D River & Scenic Valley */}
      <div ref={mountRef} className="absolute inset-0 z-[1] w-full h-full" />

      {/* WebGL unavailable fallback */}
      {webglError && (
        <div className="absolute inset-0 z-40 bg-sky-950/90 flex items-center justify-center p-6 text-center">
          <div className="bg-[#FFFDF8] text-slate-900 border-4 border-[#0044CC] rounded-3xl p-6 max-w-md space-y-3">
            <h2 className="font-cartoon text-2xl font-bold text-[#0044CC]">
              WebGL no disponible
            </h2>
            <p className="text-sm text-slate-600 font-semibold">
              Este navegador no permite WebGL 3D para Moko Remo.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#0044CC] text-white font-extrabold text-xs cursor-pointer"
            >
              Reintentar
            </button>
          </div>
        </div>
      )}

      {/* TOP HUD */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-20 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Distance Capsules */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-4 sm:pr-5 py-1 shadow-[0_5px_0_#002280]">
            <div className="scale-90 -my-2 -ml-1">
              <BlueHudHead />
            </div>
            <div className="leading-none text-center">
              <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-sky-100">
                {playerCount === 2 ? 'J1 · Metros' : 'Distancia'}
              </div>
              <div
                className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white leading-none"
                style={{ textShadow: '0 2px 0 #002280' }}
              >
                {playerCount === 2 ? distanceP1 : distanceM}m
              </div>
            </div>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[3px] border-[#FCA5A5] rounded-full pl-2 pr-4 sm:pr-5 py-1 shadow-[0_5px_0_#7F1D1D]">
              <div className="scale-90 -my-2 -ml-1">
                <RedHudHead />
              </div>
              <div className="leading-none text-center">
                <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-rose-100">
                  J2 · Metros
                </div>
                <div
                  className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white leading-none"
                  style={{ textShadow: '0 2px 0 #7F1D1D' }}
                >
                  {distanceP2}m
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Center Speedometer + Zone + Duck Pace */}
        <div className="hidden sm:flex items-center gap-3 bg-[#FFFDF8] border-[3px] border-[#0284C7] rounded-full px-4 py-1.5 shadow-[0_5px_0_#0369A1]">
          <Gauge className="w-5 h-5 text-[#0284C7]" />
          <div className="leading-none">
            <div className="flex items-center gap-2">
              <span className="font-cartoon tabular-nums text-lg font-black text-[#0369A1]">
                {speedKmh} km/h
              </span>
              <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-100 border border-emerald-300 rounded-full px-2 py-0.5">
                {zoneLabel}
              </span>
              <span className="text-[11px] font-extrabold text-amber-800 bg-amber-100 border border-amber-300 rounded-full px-2 py-0.5 tabular-nums">
                {duckGapM > 0 ? `🦆 +${duckGapM}m` : '🦆 ¡Líder!'}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-sky-100 overflow-hidden mt-1 border border-sky-200">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#22C55E] via-[#FACC15] to-[#F97316] transition-all duration-150"
                style={{ width: `${speedPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Top-Right: Timer & Finish/Pause */}
        <div className="flex items-center gap-2">
          <div className="bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full px-4 py-1.5 shadow-[0_5px_0_#002280]">
            <span
              className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
              style={{ textShadow: '0 2px 0 #002280' }}
            >
              {formatClock(remainingSec, remoMode === 'free')}
            </span>
          </div>

          {remoMode === 'free' && (phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                finishGame();
              }}
              className="pointer-events-auto h-10 sm:h-11 px-3.5 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] inline-flex items-center gap-1.5 text-[#0033AA] font-cartoon text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Flag className="w-4 h-4" />
              Terminar
            </button>
          )}

          {!fullscreenLayout && (phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                togglePause();
              }}
              aria-label={phase === 'PAUSED' ? 'Reanudar' : 'Pausar'}
              className="pointer-events-auto w-11 h-11 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] cursor-pointer"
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

      {/* Center Action Callout Banner (Turbo Gate / Flower Arch / Duck Overtake) */}
      {banner && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-20 animate-pop-in">
          <div
            className={`px-5 py-1.5 rounded-full border-[3px] border-white font-cartoon text-base sm:text-xl font-bold shadow-[0_5px_0_rgba(15,23,42,0.4)] whitespace-nowrap ${
              banner.tone === 'gold'
                ? 'bg-[#FACC15] text-slate-950'
                : banner.tone === 'flower'
                  ? 'bg-[#EC4899] text-white'
                  : 'bg-[#22C55E] text-white'
            }`}
          >
            {banner.text}
          </div>
        </div>
      )}

      {/* Bottom Controls / Sensor Status Bar while playing */}
      {phase === 'PLAYING' && !externalPaused && (
        <div className="pointer-events-none absolute bottom-3 inset-x-4 z-20 flex items-center justify-between gap-2">
          {!fullscreenLayout && (
            <div className="hidden sm:flex items-center gap-2 bg-[#0F2461]/85 border-2 border-[#93C5FD] text-white px-3.5 py-1.5 rounded-full text-xs font-bold shadow">
              {handsConnected ? (
                <>
                  <Hand className="w-4 h-4 text-[#FACC15]" />
                  <span>¡Mueve los brazos más rápido para remar a toda velocidad!</span>
                </>
              ) : (
                <>
                  <MousePointer className="w-4 h-4 text-[#FACC15]" />
                  <span>Mueve el ratón rápido, usa A / D o conecta la cámara móvil</span>
                </>
              )}
            </div>
          )}

          <div className="ml-auto flex items-center gap-2 pointer-events-auto sm:hidden">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerManualPaddle(1, 'left', 2.0);
              }}
              className="h-11 px-3.5 rounded-2xl bg-[#0055FF] border-2 border-white text-white font-cartoon font-bold text-xs shadow cursor-pointer"
            >
              Remo Izq
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerManualPaddle(1, 'right', 2.0);
              }}
              className="h-11 px-3.5 rounded-2xl bg-[#0055FF] border-2 border-white text-white font-cartoon font-bold text-xs shadow cursor-pointer"
            >
              Remo Der
            </button>
          </div>
        </div>
      )}

      {/* Countdown */}
      {isCountingDown && countdownSec !== null && (
        <GameCountdownOverlay seconds={countdownSec} />
      )}

      {/* READY Modal */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-[#061529]/50 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0284C7] rounded-[32px] p-6 sm:p-7 max-w-lg w-full text-center shadow-[0_12px_0_#0369A1] space-y-4">
            <MokoRemoLogoSvg />

            <p className="text-sm text-slate-700 font-semibold leading-relaxed">
              Navega en primera persona por el río siguiendo el camino entre bosques, puentes y montañas.{' '}
              <strong>Cuanto más rápido muevas los brazos, más velocidad coge la canoa.</strong>
            </p>

            <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl px-4 py-2 text-xs font-bold text-[#0044CC] flex items-center justify-center gap-2">
              {handsConnected ? (
                <>
                  <Hand className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">
                    ¡Brazos detectados! Prueba a mover tus remos en primera persona
                  </span>
                </>
              ) : (
                <>
                  <MousePointer className="w-4 h-4 shrink-0" />
                  <span>
                    Conecta la cámara móvil para remar con tus brazos (o mueve ratón / teclas A-D)
                  </span>
                </>
              )}
            </div>

            {/* 1P / 2P Toggle */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002280]'
                    : 'text-[#0044CC] hover:bg-white/70'
                }`}
              >
                <User className="w-4 h-4" />1 Jugador (2 Remos)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#EF4444] text-white shadow-[0_3px_0_#991B1B]'
                    : 'text-[#0044CC] hover:bg-white/70'
                }`}
              >
                <Users className="w-4 h-4" />2 Jugadores (4 Remos)
              </button>
            </div>

            {/* Contrarreloj vs Paseo Libre */}
            <div className="grid grid-cols-2 gap-2 p-1.5 bg-amber-50 border-2 border-amber-300 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setRemoMode('sprint');
                  setRemainingSec(ROUND_SEC);
                }}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  remoMode === 'sprint'
                    ? 'bg-[#0284C7] text-white shadow-[0_3px_0_#0369A1]'
                    : 'text-[#0369A1] hover:bg-white/70'
                }`}
              >
                Contrarreloj (60s)
              </button>
              <button
                type="button"
                onClick={() => {
                  setRemoMode('free');
                  setRemainingSec(0);
                }}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  remoMode === 'free'
                    ? 'bg-emerald-600 text-white shadow-[0_3px_0_#065f46]'
                    : 'text-emerald-800 hover:bg-white/70'
                }`}
              >
                Paseo Libre (∞)
              </button>
            </div>

            {bestScore > 0 && (
              <div className="text-xs font-extrabold text-amber-700 inline-flex items-center gap-1">
                <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                Mejor distancia: {bestScore} m
              </div>
            )}

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#15803D] border-[3px] border-white inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-white" />
              {remoMode === 'free' ? '¡PASEO LIBRE! ∞' : '¡A REMAR!'}
            </button>
          </div>
        </div>
      )}

      {/* PAUSED Modal */}
      {phase === 'PAUSED' && !externalPaused && (
        <div className="absolute inset-0 z-30 bg-[#061529]/60 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0284C7] rounded-[32px] p-6 sm:p-8 max-w-sm w-full text-center shadow-[0_12px_0_#0369A1] space-y-4">
            <h3 className="font-cartoon text-3xl font-bold text-[#0369A1]">Juego en Pausa</h3>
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
                className="w-full h-11 rounded-2xl bg-sky-100 text-[#0369A1] font-cartoon text-base font-bold border-2 border-sky-300 cursor-pointer"
              >
                Reiniciar travesía
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone FINISHED Modal */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-30 bg-[#061529]/75 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0284C7] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#0369A1] space-y-5">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_5px_0_#B45309] flex items-center justify-center">
              <Trophy className="w-9 h-9 text-[#78350F]" />
            </div>
            <h2 className="font-cartoon text-3xl font-bold text-[#0369A1]">¡Gran Travesía!</h2>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-sky-50 border-[3px] border-[#0284C7] rounded-2xl p-3 shadow-[0_4px_0_#0369A1]">
                <div className="font-cartoon text-xs font-bold uppercase text-[#0284C7]">
                  Distancia
                </div>
                <div className="font-cartoon text-3xl font-bold text-[#0369A1] tabular-nums">
                  {distanceM}m
                </div>
              </div>
              <div className="bg-amber-50 border-[3px] border-[#F59E0B] rounded-2xl p-3 shadow-[0_4px_0_#B45309]">
                <div className="font-cartoon text-xs font-bold uppercase text-[#B45309]">
                  Récord
                </div>
                <div className="font-cartoon text-3xl font-bold text-[#B45309] tabular-nums">
                  {bestScore}m
                </div>
              </div>
            </div>

            {playerCount === 2 && (
              <p className="text-xs font-bold text-slate-600">
                Aporte en pareja · J1: {distanceP1}m · J2: {distanceP2}m
              </p>
            )}

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] text-white font-cartoon text-2xl font-bold border-[3px] border-white shadow-[0_6px_0_#002280] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-6 h-6" />
              ¡REMAR OTRA VEZ!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
