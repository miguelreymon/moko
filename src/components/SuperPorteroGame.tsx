import { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, Hand, MousePointer, Pause, Play, RotateCcw, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  PorteroWorld3D,
  type BallVisualState,
  type GloveTargetState,
} from '../three/superPortero/porteroWorld3d';
import type { GameId, GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { StabilizedHandChannel } from '../utils/handSkeleton';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { observeElementResize } from '../utils/tvCompatPolyfills';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface SuperPorteroGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  variant?: '3d' | '2d' | 'strikers';
  onSwitchVariant?: () => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';
type PorteroMode = 'match' | 'training';

interface ActiveBall extends BallVisualState {
  resolved: boolean;
  fadeTimer: number;
}

interface PendingStrikerShot {
  strikerIndex: 0 | 1 | 2;
  ballX: number;
  ballY: number;
  ballZ: number;
  targetX: number;
  targetY: number;
  travelTime: number;
  isGolden: boolean;
  windupRemaining: number;
}

const ROUND_SEC = 45;
const MAX_LIVES = 3;
const GLOVE_PLANE_Z = 2.6;
const GOAL_PASS_Z = 3.75;
const BALL_START_Z = -13.5;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatClock(sec: number, countUp = false): string {
  const s = Math.max(0, countUp ? Math.floor(sec) : Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function mapSkeletonToPorteroHands(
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

  const left = frame.left ? mapPoint(frame.left) : null;
  const right = frame.right ? mapPoint(frame.right) : null;

  return { left, right };
}

function SuperPorteroLogoSvg() {
  return (
    <svg
      viewBox="0 0 380 112"
      className="w-44 sm:w-64 md:w-72 h-auto"
      role="img"
      aria-label="Súper Portero"
    >
      <defs>
        <linearGradient id="spGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#FACC15" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>

      {/* Golden speed streaks behind soccer ball */}
      <g fill="#FACC15" stroke="#0033AA" strokeWidth="2.5" strokeLinejoin="round">
        <path d="M18,54 L66,30 L72,39 L24,61 Z" />
        <path d="M8,74 L68,54 L71,64 L13,82 Z" />
        <path d="M26,95 L74,78 L78,86 L34,102 Z" />
      </g>

      {/* Flying Soccer Ball */}
      <g transform="translate(88, 42)">
        <circle cx="0" cy="0" r="26" fill="#FFFFFF" stroke="#0033AA" strokeWidth="5" />
        <polygon points="0,-10 10,-3 6,9 -6,9 -10,-3" fill="#0F172A" />
        <polygon points="-22,-6 -13,-18 -14,-6" fill="#0F172A" />
        <polygon points="22,-6 13,-18 14,-6" fill="#0F172A" />
        <polygon points="-14,20 -18,9 -8,14" fill="#0F172A" />
        <polygon points="14,20 18,9 8,14" fill="#0F172A" />
      </g>

      {/* SÚPER */}
      <text
        x="232"
        y="42"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="36"
        letterSpacing="1"
        fill="#FFFFFF"
        stroke="#0033AA"
        strokeWidth="9"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        SÚPER
      </text>

      {/* PORTERO */}
      <text
        x="218"
        y="88"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, system-ui, sans-serif"
        fontWeight="900"
        fontSize="44"
        letterSpacing="1"
        fill="url(#spGold)"
        stroke="#0033AA"
        strokeWidth="10"
        strokeLinejoin="round"
        style={{ paintOrder: 'stroke fill' }}
      >
        PORTERO
      </text>
    </svg>
  );
}

function SoccerBallIcon({ lost }: { lost: boolean }) {
  return (
    <div
      className={`relative w-8 h-8 sm:w-10 sm:h-10 rounded-full transition-all duration-200 flex items-center justify-center ${
        lost ? 'opacity-25 scale-90 grayscale' : 'opacity-100 scale-100'
      }`}
    >
      <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden="true">
        <circle cx="20" cy="20" r="17" fill="#FFFFFF" stroke="#0033AA" strokeWidth="2.5" />
        <polygon points="20,11 28,17 25,26 15,26 12,17" fill="#0F172A" />
        <polygon points="20,3 25,7 15,7" fill="#0F172A" />
        <polygon points="5,14 9,10 10,18" fill="#0F172A" />
        <polygon points="35,14 31,10 30,18" fill="#0F172A" />
        <polygon points="9,32 14,28 16,35" fill="#0F172A" />
        <polygon points="31,32 26,28 24,35" fill="#0F172A" />
      </svg>
      {lost && (
        <span className="absolute inset-0 flex items-center justify-center text-red-600 font-cartoon text-xl font-extrabold">
          ✕
        </span>
      )}
    </div>
  );
}

export function SuperPorteroGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  variant = '3d',
  onSwitchVariant,
  externalPaused = false,
  fullscreenLayout = false,
}: SuperPorteroGameProps) {
  const gameId: GameId =
    variant === '2d'
      ? 'super-goalkeeper-2d'
      : variant === 'strikers'
        ? 'super-goalkeeper-strikers'
        : 'super-goalkeeper';
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<PorteroWorld3D | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [porteroMode, setPorteroMode] = useState<PorteroMode>('match');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [savesP1, setSavesP1] = useState(0);
  const [savesP2, setSavesP2] = useState(0);
  const [livesLeft, setLivesLeft] = useState(MAX_LIVES);
  const [goalsConceded, setGoalsConceded] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records[gameId]?.bestScore ?? 0,
  );

  useEffect(() => {
    setBestScore(loadMokoProgress().records[gameId]?.bestScore ?? 0);
  }, [gameId]);
  const [cueBanner, setCueBanner] = useState<{ text: string; tone: 'save' | 'gold' | 'goal' } | null>(null);
  const [nightMode, setNightMode] = useState(false);
  const [trioMode, setTrioMode] = useState(false);
  const [handsConnected, setHandsConnected] = useState(false);
  const [webglError, setWebglError] = useState(false);

  const phaseRef = useRef<Phase>('READY');
  const porteroModeRef = useRef<PorteroMode>('match');
  const gameIdRef = useRef<GameId>(gameId);
  const nightModeRef = useRef(false);
  const trioModeRef = useRef(false);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef<boolean>(externalPaused);
  porteroModeRef.current = porteroMode;
  gameIdRef.current = gameId;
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

  // Glove target states (world space: 2 blue gloves for J1, +2 red gloves for J2 in 2P mode)
  const leftGloveRef = useRef<GloveTargetState>({
    x: playerCount === 2 ? -2.15 : -1.1,
    y: 1.4,
    flash: 0,
    recoil: 0,
    tiltZ: 0.14,
  });
  const rightGloveRef = useRef<GloveTargetState>({
    x: playerCount === 2 ? -0.75 : 1.1,
    y: 1.4,
    flash: 0,
    recoil: 0,
    tiltZ: -0.14,
  });
  const p2LeftGloveRef = useRef<GloveTargetState>({
    x: 0.75,
    y: 1.4,
    flash: 0,
    recoil: 0,
    tiltZ: 0.14,
  });
  const p2RightGloveRef = useRef<GloveTargetState>({
    x: 2.15,
    y: 1.4,
    flash: 0,
    recoil: 0,
    tiltZ: -0.14,
  });

  // Mouse / touch / keyboard fallback state
  const pointerPosRef = useRef<{ x: number; y: number; spread: boolean; activeAt: number }>({
    x: 0.5,
    y: 0.52,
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
  });

  const ballsRef = useRef<ActiveBall[]>([]);
  const pendingShotsRef = useRef<PendingStrikerShot[]>([]);
  const nextStrikerRef = useRef<0 | 1 | 2>(0);
  const nextBallIdRef = useRef(1);
  const spawnTimerRef = useRef(0.7);
  const remainingRef = useRef(ROUND_SEC);
  const saves1Ref = useRef(0);
  const saves2Ref = useRef(0);
  const livesRef = useRef(MAX_LIVES);
  const goalsConcededRef = useRef(0);
  const comboRef = useRef(0);
  const cueTimerRef = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);

  const showBanner = useCallback(
    (text: string, tone: 'save' | 'gold' | 'goal', durationMs = 950) => {
      setCueBanner({ text, tone });
      if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
      cueTimerRef.current = window.setTimeout(() => {
        setCueBanner(null);
      }, durationMs);
    },
    [],
  );

  useEffect(() => {
    worldRef.current?.setPlayerColors(playerCount);
    if (playerCount === 2) {
      leftGloveRef.current.x = -2.15;
      rightGloveRef.current.x = -0.75;
      p2LeftGloveRef.current.x = 0.75;
      p2RightGloveRef.current.x = 2.15;
    } else {
      leftGloveRef.current.x = -1.1;
      rightGloveRef.current.x = 1.1;
    }
  }, [playerCount]);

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
      const totalScore = saves1Ref.current + (playerCountRef.current === 2 ? saves2Ref.current : 0);
      const activeId = gameIdRef.current;
      const isTraining = porteroModeRef.current === 'training';
      const res = recordMokoGameResult({
        game: activeId,
        score: totalScore,
        playerCount: playerCountRef.current,
      });
      const nextBest = res.progress.records[activeId]?.bestScore ?? totalScore;
      setBestScore(nextBest);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: activeId,
        status: 'FINISHED',
        jumps: saves1Ref.current,
        jumpsP2: saves2Ref.current,
        bestScore: nextBest,
        remainingSec: isTraining ? Math.floor(remainingRef.current) : 0,
        durationSec: isTraining ? 0 : ROUND_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const startGameImmediate = useCallback(() => {
    const isTraining = porteroModeRef.current === 'training';
    const initialSec = isTraining ? 0 : ROUND_SEC;
    const hasStrikers = variant === 'strikers' || variant === '2d';
    ballsRef.current = [];
    pendingShotsRef.current = [];
    nextStrikerRef.current = 0;
    worldRef.current?.resetStrikers();
    spawnTimerRef.current = hasStrikers ? 0.15 : 0.65;
    remainingRef.current = initialSec;
    saves1Ref.current = 0;
    saves2Ref.current = 0;
    livesRef.current = MAX_LIVES;
    goalsConcededRef.current = 0;
    comboRef.current = 0;
    recordedFinishRef.current = false;
    nightModeRef.current = false;
    trioModeRef.current = false;

    setRemainingSec(initialSec);
    setSavesP1(0);
    setSavesP2(0);
    setLivesLeft(MAX_LIVES);
    setGoalsConceded(0);
    setCombo(0);
    setCueBanner(null);
    setNightMode(false);
    setTrioMode(false);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: gameIdRef.current,
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: 0,
      remainingSec: initialSec,
      durationSec: isTraining ? 0 : ROUND_SEC,
      playerCount: playerCountRef.current,
    });
  }, [variant]);

  const getOrCreateBgm = useCallback((): HTMLAudioElement | null => {
    if (variant !== '2d' || typeof window === 'undefined') return null;
    if (!bgmAudioRef.current) {
      const probe = document.createElement('audio');
      const supportsOpus = probe.canPlayType('audio/webm; codecs="opus"') !== '';
      const audio = new Audio(
        supportsOpus ? '/assets/audio/la-atajo.webm' : '/assets/audio/la-atajo.mp3',
      );
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0.34;
      audio.muted = soundFx.isMuted();
      bgmAudioRef.current = audio;
    }
    return bgmAudioRef.current;
  }, [variant]);

  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: startGameImmediate,
    externalPaused,
  });

  const startGame = useCallback(() => {
    if (!isCountingDown) {
      const bgm = getOrCreateBgm();
      if (bgm) {
        bgm.muted = soundFx.isMuted();
        if (bgm.paused) {
          bgm.currentTime = 0;
          bgm.play().catch(() => {});
        }
      }
      beginCountdown();
    }
  }, [beginCountdown, getOrCreateBgm, isCountingDown]);

  // Keep lightweight streaming stadium music synced with play/pause/mute/unmount
  useEffect(() => {
    if (variant !== '2d') {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current.src = '';
        bgmAudioRef.current = null;
      }
      return;
    }

    const shouldPlay = (phase === 'PLAYING' || isCountingDown) && !externalPaused;
    if (shouldPlay) {
      const bgm = getOrCreateBgm();
      if (bgm) {
        bgm.muted = soundFx.isMuted();
        if (bgm.paused) {
          bgm.play().catch(() => {});
        }
      }
    } else if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
      if (phase === 'READY' || phase === 'FINISHED') {
        bgmAudioRef.current.currentTime = 0;
      }
    }
  }, [variant, phase, isCountingDown, externalPaused, getOrCreateBgm]);

  useEffect(() => {
    const unsubscribeMute = soundFx.onMuteChange((isMuted) => {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.muted = isMuted;
      }
    });
    return () => {
      unsubscribeMute();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current.removeAttribute('src');
        bgmAudioRef.current.load();
        bgmAudioRef.current = null;
      }
    };
  }, []);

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
    const isTraining = porteroMode === 'training';
    onGameStateRef.current?.({
      game: gameIdRef.current,
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED'
          ? 'PLAYING'
          : phaseRef.current,
      countdownSec: countdownSec ?? undefined,
      jumps: saves1Ref.current,
      jumpsP2: playerCount === 2 ? saves2Ref.current : undefined,
      remainingSec: isTraining ? Math.floor(remainingRef.current) : Math.max(0, Math.ceil(remainingRef.current)),
      durationSec: isTraining ? 0 : ROUND_SEC,
      playerCount,
    });
  }, [playerCount, porteroMode, isCountingDown, countdownSec, phase]);

  // Keyboard controls (WASD for Left Glove, Arrows for Right Glove, Space/P to Start/Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
          e.preventDefault();
          startGame();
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

  // Main Three.js Stadium + First-Person Gameplay Loop
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const hasStrikers = variant === 'strikers' || variant === '2d';
    nightModeRef.current = false;
    trioModeRef.current = false;
    setNightMode(false);
    setTrioMode(false);

    let world: PorteroWorld3D;
    try {
      world = new PorteroWorld3D(
        mount,
        playerCountRef.current,
        () => {
          setWebglError(true);
        },
        variant === '2d' ? 'image-backdrop' : 'full-3d',
        hasStrikers,
      );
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

    const launchBallFrom = (
      startX: number,
      startY: number,
      startZ: number,
      targetX: number,
      targetY: number,
      clampedT: number,
      isGolden: boolean,
    ) => {
      const id = nextBallIdRef.current++;
      const gravity = -5.2;
      const vz = (GLOVE_PLANE_Z - startZ) / clampedT;
      const vx = (targetX - startX) / clampedT;
      const vy = (targetY - startY - 0.5 * gravity * clampedT * clampedT) / clampedT;

      ballsRef.current.push({
        id,
        x: startX,
        y: startY,
        z: startZ,
        vx,
        vy,
        vz,
        isGolden,
        spinX: (Math.random() - 0.5) * 14,
        spinY: (Math.random() - 0.5) * 14,
        resolved: false,
        fadeTimer: 0,
      });
    };

    const spawnBall = () => {
      const totalScore =
        saves1Ref.current + (playerCountRef.current === 2 ? saves2Ref.current : 0);
      const difficulty = clamp(totalScore / 18, 0, 1);
      const isNightChallenge = totalScore >= 25;
      const isProTrio = totalScore >= 50;
      const nightBoost = isNightChallenge ? clamp((totalScore - 25) / 20, 0.25, 1) : 0;
      const trioBoost = isProTrio ? clamp((totalScore - 50) / 25, 0.35, 1) : 0;
      const isGolden = Math.random() < (isProTrio ? 0.28 : isNightChallenge ? 0.22 : 0.16);

      // Launch from around the penalty area / midfield toward a spot in the goal mouth
      const startX = (Math.random() - 0.5) * 4.4;
      const startY = 0.5 + Math.random() * 0.55;
      const rawAim = Math.random() * 2 - 1;
      const cornerBias = isProTrio
        ? Math.sign(rawAim || 1) * Math.pow(Math.abs(rawAim), 0.52)
        : isNightChallenge
          ? Math.sign(rawAim || 1) * Math.pow(Math.abs(rawAim), 0.68)
          : rawAim;
      const targetX = cornerBias * (isProTrio ? 2.98 : isNightChallenge ? 2.85 : 2.6);
      const targetY = 0.65 + Math.random() * 2.05;

      const travelTime =
        (isGolden ? 1.05 : 1.38) -
        difficulty * 0.32 -
        nightBoost * 0.2 -
        trioBoost * 0.16 +
        (Math.random() - 0.5) * 0.12;
      const clampedT = clamp(
        travelTime,
        isProTrio ? 0.54 : isNightChallenge ? 0.66 : 0.85,
        1.55,
      );
      launchBallFrom(startX, startY, BALL_START_Z, targetX, targetY, clampedT, isGolden);
    };

    const scheduleStrikerShot = () => {
      const pending = pendingShotsRef.current;
      const totalScore =
        saves1Ref.current + (playerCountRef.current === 2 ? saves2Ref.current : 0);
      const isNightChallenge = totalScore >= 25;
      const isProTrio = trioModeRef.current || totalScore >= 50;
      const pool: Array<0 | 1 | 2> = isProTrio ? [0, 1, 2] : [0, 1];
      const startIdx = pool.indexOf(nextStrikerRef.current);
      const orderedPool =
        startIdx >= 0
          ? [...pool.slice(startIdx), ...pool.slice(0, startIdx)]
          : pool;

      const chosen = orderedPool.find((idx) => !pending.some((s) => s.strikerIndex === idx));
      if (chosen === undefined) return false;

      const strikerIndex = chosen;
      const nextPoolIdx = (pool.indexOf(strikerIndex) + 1) % pool.length;
      nextStrikerRef.current = pool[nextPoolIdx];

      const difficulty = clamp(totalScore / 18, 0, 1);
      const nightBoost = isNightChallenge ? clamp((totalScore - 25) / 20, 0.25, 1) : 0;
      const trioBoost = isProTrio ? clamp((totalScore - 50) / 25, 0.35, 1) : 0;
      const isGolden = Math.random() < (isProTrio ? 0.28 : isNightChallenge ? 0.22 : 0.18);

      const ballX =
        strikerIndex === 0
          ? -3.3 + Math.random() * 1.9
          : strikerIndex === 1
            ? 1.4 + Math.random() * 1.9
            : -0.95 + Math.random() * 1.9;
      const ballZ = strikerIndex === 2 ? -12.6 - Math.random() * 2.0 : -11.6 - Math.random() * 2.4;
      const ballY = 0.44;
      const rawAim = Math.random() * 2 - 1;
      const cornerBias = isProTrio
        ? Math.sign(rawAim || 1) * Math.pow(Math.abs(rawAim), 0.52)
        : isNightChallenge
          ? Math.sign(rawAim || 1) * Math.pow(Math.abs(rawAim), 0.68)
          : rawAim;
      const targetX = cornerBias * (isProTrio ? 2.98 : isNightChallenge ? 2.85 : 2.6);
      const targetY = 0.65 + Math.random() * 2.05;
      const travelTime = clamp(
        (isGolden ? 1.02 : 1.32) -
          difficulty * 0.3 -
          nightBoost * 0.2 -
          trioBoost * 0.16 +
          (Math.random() - 0.5) * 0.1,
        isProTrio ? 0.54 : isNightChallenge ? 0.64 : 0.82,
        1.48,
      );
      const windupSec = clamp(
        (isGolden ? 0.72 : 0.58) -
          difficulty * 0.15 -
          nightBoost * 0.12 -
          trioBoost * 0.08,
        isProTrio ? 0.22 : isNightChallenge ? 0.28 : 0.38,
        0.76,
      );

      pending.push({
        strikerIndex,
        ballX,
        ballY,
        ballZ,
        targetX,
        targetY,
        travelTime,
        isGolden,
        windupRemaining: windupSec,
      });

      world.startStrikerWindup({
        strikerIndex,
        ballX,
        ballZ,
        goalTargetX: targetX,
        isGolden,
        windupSec,
      });
      return true;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTs) / 1000));
      prevTs = now;

      // 1. Update Glove Targets from Mobile Pose Skeleton (or Mouse/Keyboard fallback)
      const isDual = playerCountRef.current === 2;
      const p1Fresh =
        lastSkelP1Ref.current && now - lastSkelP1Ref.current.at <= 450
          ? lastSkelP1Ref.current.pts
          : undefined;
      const p2Fresh =
        lastSkelP2Ref.current && now - lastSkelP2Ref.current.at <= 450
          ? lastSkelP2Ref.current.pts
          : undefined;

      const hands1 = mapSkeletonToPorteroHands(handCh1, p1Fresh, now, isDual);
      const hands2 = mapSkeletonToPorteroHands(handCh2, p2Fresh, now, isDual);
      const hasCamHands = Boolean(
        hands1.left || hands1.right || (isDual && (hands2.left || hands2.right)),
      );

      const smooth = 1 - Math.exp(-38 * dt);
      if (isDual && hasCamHands) {
        // 2P Same-Goal Mode: P1 wears 2 Blue Gloves, P2 wears 2 Red Gloves (all 4 gloves on same field)
        if (hands1.left) {
          leftGloveRef.current.x += (hands1.left.x - leftGloveRef.current.x) * smooth;
          leftGloveRef.current.y += (hands1.left.y - leftGloveRef.current.y) * smooth;
        }
        if (hands1.right) {
          rightGloveRef.current.x += (hands1.right.x - rightGloveRef.current.x) * smooth;
          rightGloveRef.current.y += (hands1.right.y - rightGloveRef.current.y) * smooth;
        }
        if (hands2.left) {
          p2LeftGloveRef.current.x += (hands2.left.x - p2LeftGloveRef.current.x) * smooth;
          p2LeftGloveRef.current.y += (hands2.left.y - p2LeftGloveRef.current.y) * smooth;
        }
        if (hands2.right) {
          p2RightGloveRef.current.x += (hands2.right.x - p2RightGloveRef.current.x) * smooth;
          p2RightGloveRef.current.y += (hands2.right.y - p2RightGloveRef.current.y) * smooth;
        }
      } else if (!isDual && (hands1.left || hands1.right)) {
        if (hands1.left) {
          leftGloveRef.current.x += (hands1.left.x - leftGloveRef.current.x) * smooth;
          leftGloveRef.current.y += (hands1.left.y - leftGloveRef.current.y) * smooth;
        }
        if (hands1.right) {
          rightGloveRef.current.x += (hands1.right.x - rightGloveRef.current.x) * smooth;
          rightGloveRef.current.y += (hands1.right.y - rightGloveRef.current.y) * smooth;
        }
      } else if (now - pointerPosRef.current.activeAt < 3500) {
        // Intuitive mouse/touch ready-stance steering
        const centerX = (pointerPosRef.current.x - 0.5) * 6.0;
        const centerY = clamp(2.85 - pointerPosRef.current.y * 2.35, 0.45, 2.95);
        const halfSpread = pointerPosRef.current.spread ? 1.15 : 0.62;
        if (isDual && pointerPosRef.current.spread) {
          p2LeftGloveRef.current.x = clamp(centerX - 0.55, -3.15, 3.15);
          p2LeftGloveRef.current.y = centerY;
          p2RightGloveRef.current.x = clamp(centerX + 0.55, -3.15, 3.15);
          p2RightGloveRef.current.y = centerY;
        } else {
          leftGloveRef.current.x = clamp(centerX - halfSpread, -3.15, 3.15);
          leftGloveRef.current.y = centerY;
          rightGloveRef.current.x = clamp(centerX + halfSpread, -3.15, 3.15);
          rightGloveRef.current.y = centerY;
        }
      }

      // Keyboard nudges (WASD = P1 Blue gloves, Arrows = P1 right glove in 1P or P2 Red gloves in 2P)
      const ks = keyStateRef.current;
      const keySpeed = 4.6 * dt;
      if (isDual) {
        if (ks.a) {
          leftGloveRef.current.x = clamp(leftGloveRef.current.x - keySpeed, -3.15, 3.15);
          rightGloveRef.current.x = clamp(rightGloveRef.current.x - keySpeed, -3.15, 3.15);
        }
        if (ks.d) {
          leftGloveRef.current.x = clamp(leftGloveRef.current.x + keySpeed, -3.15, 3.15);
          rightGloveRef.current.x = clamp(rightGloveRef.current.x + keySpeed, -3.15, 3.15);
        }
        if (ks.w) {
          leftGloveRef.current.y = clamp(leftGloveRef.current.y + keySpeed, 0.45, 3.05);
          rightGloveRef.current.y = clamp(rightGloveRef.current.y + keySpeed, 0.45, 3.05);
        }
        if (ks.s) {
          leftGloveRef.current.y = clamp(leftGloveRef.current.y - keySpeed, 0.45, 3.05);
          rightGloveRef.current.y = clamp(rightGloveRef.current.y - keySpeed, 0.45, 3.05);
        }
        if (ks.left) {
          p2LeftGloveRef.current.x = clamp(p2LeftGloveRef.current.x - keySpeed, -3.15, 3.15);
          p2RightGloveRef.current.x = clamp(p2RightGloveRef.current.x - keySpeed, -3.15, 3.15);
        }
        if (ks.right) {
          p2LeftGloveRef.current.x = clamp(p2LeftGloveRef.current.x + keySpeed, -3.15, 3.15);
          p2RightGloveRef.current.x = clamp(p2RightGloveRef.current.x + keySpeed, -3.15, 3.15);
        }
        if (ks.up) {
          p2LeftGloveRef.current.y = clamp(p2LeftGloveRef.current.y + keySpeed, 0.45, 3.05);
          p2RightGloveRef.current.y = clamp(p2RightGloveRef.current.y + keySpeed, 0.45, 3.05);
        }
        if (ks.down) {
          p2LeftGloveRef.current.y = clamp(p2LeftGloveRef.current.y - keySpeed, 0.45, 3.05);
          p2RightGloveRef.current.y = clamp(p2RightGloveRef.current.y - keySpeed, 0.45, 3.05);
        }
      } else {
        if (ks.a) leftGloveRef.current.x = clamp(leftGloveRef.current.x - keySpeed, -3.15, 3.15);
        if (ks.d) leftGloveRef.current.x = clamp(leftGloveRef.current.x + keySpeed, -3.15, 3.15);
        if (ks.w) leftGloveRef.current.y = clamp(leftGloveRef.current.y + keySpeed, 0.45, 3.05);
        if (ks.s) leftGloveRef.current.y = clamp(leftGloveRef.current.y - keySpeed, 0.45, 3.05);
        if (ks.left) rightGloveRef.current.x = clamp(rightGloveRef.current.x - keySpeed, -3.15, 3.15);
        if (ks.right) rightGloveRef.current.x = clamp(rightGloveRef.current.x + keySpeed, -3.15, 3.15);
        if (ks.up) rightGloveRef.current.y = clamp(rightGloveRef.current.y + keySpeed, 0.45, 3.05);
        if (ks.down) rightGloveRef.current.y = clamp(rightGloveRef.current.y - keySpeed, 0.45, 3.05);
      }

      // Gentle hand tilt based on screen side
      leftGloveRef.current.tiltZ = clamp(-leftGloveRef.current.x * 0.08 + 0.1, -0.35, 0.35);
      rightGloveRef.current.tiltZ = clamp(-rightGloveRef.current.x * 0.08 - 0.1, -0.35, 0.35);
      p2LeftGloveRef.current.tiltZ = clamp(-p2LeftGloveRef.current.x * 0.08 + 0.1, -0.35, 0.35);
      p2RightGloveRef.current.tiltZ = clamp(-p2RightGloveRef.current.x * 0.08 - 0.1, -0.35, 0.35);

      // Decay glove flash & recoil
      leftGloveRef.current.flash = Math.max(0, leftGloveRef.current.flash - dt * 3.4);
      leftGloveRef.current.recoil = Math.max(0, leftGloveRef.current.recoil - dt * 4.5);
      rightGloveRef.current.flash = Math.max(0, rightGloveRef.current.flash - dt * 3.4);
      rightGloveRef.current.recoil = Math.max(0, rightGloveRef.current.recoil - dt * 4.5);
      p2LeftGloveRef.current.flash = Math.max(0, p2LeftGloveRef.current.flash - dt * 3.4);
      p2LeftGloveRef.current.recoil = Math.max(0, p2LeftGloveRef.current.recoil - dt * 4.5);
      p2RightGloveRef.current.flash = Math.max(0, p2RightGloveRef.current.flash - dt * 3.4);
      p2RightGloveRef.current.recoil = Math.max(0, p2RightGloveRef.current.recoil - dt * 4.5);

      // 2. Gameplay Timer, Ball Spawning & Save/Goal Detection
      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        const isTraining = porteroModeRef.current === 'training';
        let roundActive = true;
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
          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0) {
            const totalNow =
              saves1Ref.current + (playerCountRef.current === 2 ? saves2Ref.current : 0);
            const isNightChallenge = totalNow >= 25;
            const isProTrio = totalNow >= 50;
            const nightBoost = isNightChallenge ? clamp((totalNow - 25) / 20, 0.25, 1) : 0;
            const trioBoost = isProTrio ? clamp((totalNow - 50) / 25, 0.35, 1) : 0;
            const pace = isProTrio
              ? clamp(0.42 - trioBoost * 0.14, 0.28, 0.42)
              : isNightChallenge
                ? clamp(0.58 - nightBoost * 0.16, 0.42, 0.58)
                : clamp(1 - totalNow * 0.025, 0.58, 1);
            if (hasStrikers) {
              const scheduled = scheduleStrikerShot();
              spawnTimerRef.current = scheduled
                ? (1.02 + Math.random() * 0.45) * pace
                : 0.14;
            } else {
              spawnBall();
              spawnTimerRef.current = (1.15 + Math.random() * 0.55) * pace;
            }
          }

          if (hasStrikers) {
            const pending = pendingShotsRef.current;
            for (let i = pending.length - 1; i >= 0; i--) {
              const shot = pending[i];
              shot.windupRemaining -= dt;
              if (shot.windupRemaining <= 0) {
                launchBallFrom(
                  shot.ballX,
                  shot.ballY,
                  shot.ballZ,
                  shot.targetX,
                  shot.targetY,
                  shot.travelTime,
                  shot.isGolden,
                );
                world.triggerStrikerKick(shot.strikerIndex, shot.ballX, shot.ballZ, shot.isGolden);
                soundFx.playBallKick(shot.isGolden);
                pending.splice(i, 1);
              }
            }
          }

          const balls = ballsRef.current;
          for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];
            if (!b.resolved) {
              b.vy += -5.2 * dt;
              b.x += b.vx * dt;
              b.y = Math.max(0.42, b.y + b.vy * dt);
              b.z += b.vz * dt;

              // Check collision when ball reaches the glove plane (z around 2.0..3.1) across all active gloves (2 in 1P, 4 in 2P)
              if (b.z >= GLOVE_PLANE_Z - 0.65 && b.z <= GLOVE_PLANE_Z + 0.55) {
                const HIT_RADIUS = 0.88;
                let closestGlove: GloveTargetState | null = null;
                let closestPlayer: 1 | 2 = 1;
                let closestDist = Infinity;

                const d1L = Math.hypot(b.x - leftGloveRef.current.x, b.y - leftGloveRef.current.y);
                if (d1L <= HIT_RADIUS && d1L < closestDist) {
                  closestDist = d1L;
                  closestGlove = leftGloveRef.current;
                  closestPlayer = 1;
                }
                const d1R = Math.hypot(b.x - rightGloveRef.current.x, b.y - rightGloveRef.current.y);
                if (d1R <= HIT_RADIUS && d1R < closestDist) {
                  closestDist = d1R;
                  closestGlove = rightGloveRef.current;
                  closestPlayer = 1;
                }
                if (playerCountRef.current === 2) {
                  const d2L = Math.hypot(b.x - p2LeftGloveRef.current.x, b.y - p2LeftGloveRef.current.y);
                  if (d2L <= HIT_RADIUS && d2L < closestDist) {
                    closestDist = d2L;
                    closestGlove = p2LeftGloveRef.current;
                    closestPlayer = 2;
                  }
                  const d2R = Math.hypot(b.x - p2RightGloveRef.current.x, b.y - p2RightGloveRef.current.y);
                  if (d2R <= HIT_RADIUS && d2R < closestDist) {
                    closestDist = d2R;
                    closestGlove = p2RightGloveRef.current;
                    closestPlayer = 2;
                  }
                }

                if (closestGlove) {
                  b.resolved = true;
                  b.fadeTimer = 0.55;

                  closestGlove.flash = 1;
                  closestGlove.recoil = 1;

                  // Rebound outward onto the pitch
                  b.vz = -11.5;
                  b.vy = 3.2 + Math.random() * 2.2;
                  b.vx = (b.x - closestGlove.x) * 4.5;

                  const pts = b.isGolden ? 2 : 1;
                  const savedByP2 = playerCountRef.current === 2 && closestPlayer === 2;
                  if (savedByP2) {
                    saves2Ref.current += pts;
                    setSavesP2(saves2Ref.current);
                  } else {
                    saves1Ref.current += pts;
                    setSavesP1(saves1Ref.current);
                  }
                  comboRef.current += 1;
                  setCombo(comboRef.current);

                  world.spawnSaveBurst(
                    b.x,
                    b.y,
                    GLOVE_PLANE_Z,
                    b.isGolden ? '#FACC15' : savedByP2 ? '#FF3B24' : '#38BDF8',
                  );
                  if (hasStrikers) world.notifyStrikerOutcome('saved');
                  soundFx.playGoalSave();

                  const totalSavesNow =
                    saves1Ref.current + (playerCountRef.current === 2 ? saves2Ref.current : 0);
                  const justTriggeredTrio = !trioModeRef.current && totalSavesNow >= 50;
                  const justTriggeredNight = !nightModeRef.current && totalSavesNow >= 25;

                  if (justTriggeredNight) {
                    nightModeRef.current = true;
                    setNightMode(true);
                  }
                  if (justTriggeredTrio) {
                    trioModeRef.current = true;
                    setTrioMode(true);
                    if (hasStrikers) {
                      world.setThirdStrikerUnlocked(true);
                    }
                    showBanner(
                      hasStrikers
                        ? '⚡ ¡NIVEL PRO! · ¡ENTRA MOKO AMARILLO (3 LANZADORES)!'
                        : '⚡ ¡NIVEL PRO 50+! · ¡VELOCIDAD MÁXIMA!',
                      'gold',
                      3000,
                    );
                  } else if (justTriggeredNight) {
                    showBanner('🌙 ¡SE HIZO DE NOCHE! · ¡FOCOS ENCENDIDOS!', 'gold', 2600);
                  } else {
                    const playerTag = playerCountRef.current === 2 ? (savedByP2 ? ' J2' : ' J1') : '';
                    showBanner(
                      b.isGolden
                        ? `¡BALÓN DE ORO${playerTag}! +2`
                        : comboRef.current >= 3
                          ? `¡PARADÓN${playerTag} x${comboRef.current}!`
                          : `¡PARADA${playerTag}! +1`,
                      b.isGolden ? 'gold' : 'save',
                    );
                  }
                }
              }

              // Passed goal line -> Goal conceded!
              if (!b.resolved && b.z >= GOAL_PASS_Z) {
                b.resolved = true;
                b.fadeTimer = 0.25;
                comboRef.current = 0;
                setCombo(0);
                goalsConcededRef.current += 1;
                setGoalsConceded(goalsConcededRef.current);

                world.triggerGoalFlash();
                if (hasStrikers) world.notifyStrikerOutcome('goal');
                soundFx.playObstacleBonk();

                if (isTraining) {
                  showBanner('¡GOL! · Sigue entrenando ∞', 'goal');
                } else {
                  livesRef.current = Math.max(0, livesRef.current - 1);
                  setLivesLeft(livesRef.current);
                  showBanner('¡GOL EN CONTRA!', 'goal');

                  if (livesRef.current <= 0) {
                    finishGame();
                  }
                }
              }
            } else {
              b.x += b.vx * dt;
              b.y = Math.max(0.42, b.y + b.vy * dt);
              b.z += b.vz * dt;
              b.fadeTimer -= dt;
              if (b.fadeTimer <= 0) {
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
          const isTraining = porteroModeRef.current === 'training';
          const displaySec = isTraining
            ? Math.floor(remainingRef.current)
            : Math.max(0, Math.ceil(remainingRef.current));
          setRemainingSec(displaySec);
          onGameStateRef.current?.({
            game: gameIdRef.current,
            status: 'PLAYING',
            jumps: saves1Ref.current,
            jumpsP2: saves2Ref.current,
            remainingSec: displaySec,
            durationSec: isTraining ? 0 : ROUND_SEC,
            playerCount: playerCountRef.current,
          });
        }
      }

      world.render({
        balls: ballsRef.current,
        leftGlove: leftGloveRef.current,
        rightGlove: rightGloveRef.current,
        p2LeftGlove: p2LeftGloveRef.current,
        p2RightGlove: p2RightGloveRef.current,
        nowMs: now,
        dtSec: dt,
        freezeStrikers: phaseRef.current === 'PAUSED' || externalPausedRef.current,
        isNightMode: nightModeRef.current,
      });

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
  }, [finishGame, showBanner, variant]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerPosRef.current = {
      x: clamp((e.clientX - rect.left) / rect.width, 0.04, 0.96),
      y: clamp((e.clientY - rect.top) / rect.height, 0.08, 0.92),
      spread: e.buttons > 0 || e.shiftKey,
      activeAt: performance.now(),
    };
  };

  const totalSaves = savesP1 + (playerCount === 2 ? savesP2 : 0);

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerMove}
      className={`${
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden select-none touch-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-[#93C5FD]/60 shadow-2xl select-none touch-none'
      } transition-colors duration-1000 ${nightMode ? 'bg-[#020617]' : 'bg-[#38BDF8]'}`}
    >
      {/* Illustrated Stadium Backdrop (Version 2) + Dynamic Night Scrim at 25+ Saves */}
      {variant === '2d' && (
        <>
          <img
            src="/assets/aistudio/Estadio_de_f_tbol_colorido_bajo_cielo_azul_12316cd4.png"
            alt=""
            aria-hidden="true"
            decoding="async"
            className={`pointer-events-none absolute inset-0 w-full h-full object-cover object-center transition-all duration-1000 ${
              nightMode
                ? 'brightness-[0.26] contrast-125 saturate-75 hue-rotate-[190deg]'
                : ''
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 bg-gradient-to-b from-[#020617]/85 via-[#0f172a]/70 to-[#020617]/75 transition-opacity duration-1000 ${
              nightMode ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      )}

      {/* Full-bleed First-Person 3D Moko Stadium + Crowd + Floodlights + Strikers + Balls + Transparent Gloves */}
      <div ref={mountRef} className="absolute inset-0 z-[1] w-full h-full" />

      {/* WebGL fallback notice if unavailable */}
      {webglError && (
        <div className="absolute inset-0 z-40 bg-sky-950/90 flex items-center justify-center p-6 text-center">
          <div className="bg-[#FFFDF8] text-slate-900 border-4 border-[#0044CC] rounded-3xl p-6 max-w-md space-y-3">
            <h2 className="font-cartoon text-2xl font-bold text-[#0044CC]">
              WebGL no disponible
            </h2>
            <p className="text-sm text-slate-600 font-semibold">
              Este navegador no ha podido inicializar la escena 3D de Súper Portero.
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

      {/* TOP HUD (Exact match to diseño1: Points Capsule + SÚPER PORTERO Logo + Stopwatch & Pause) */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-20 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Top-Left: Blue & Red Moko Saves Capsules */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-4 sm:pr-5 py-1 shadow-[0_5px_0_#002280]">
            <div className="scale-90 -my-2 -ml-1">
              <BlueHudHead />
            </div>
            <div className="leading-none text-center">
              <div className="font-cartoon text-[10px] sm:text-xs font-bold uppercase tracking-wider text-sky-100">
                {playerCount === 2 ? 'J1 · Paradas' : 'Puntos'}
              </div>
              <div
                className="font-cartoon tabular-nums text-2xl sm:text-4xl font-bold text-white leading-none"
                style={{ textShadow: '0 2px 0 #002280' }}
              >
                {savesP1}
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
                  J2 · Paradas
                </div>
                <div
                  className="font-cartoon tabular-nums text-2xl sm:text-4xl font-bold text-white leading-none"
                  style={{ textShadow: '0 2px 0 #7F1D1D' }}
                >
                  {savesP2}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Top-Right: Night / Pro Trio Badge + Yellow Stopwatch + Training Finish / Pause Button */}
        <div className="flex items-center gap-2 sm:gap-3">
          {(nightMode || trioMode) && phase === 'PLAYING' && (
            <div className="hidden sm:flex items-center gap-1.5 bg-[#090D1E]/90 border-2 border-[#FACC15] text-[#FEF08A] rounded-full px-3.5 py-1.5 font-cartoon text-xs font-bold shadow-[0_4px_0_#000000]">
              <span>
                {trioMode
                  ? variant === '3d'
                    ? '🌙 NOCHE · NIVEL PRO ⚡'
                    : '🌙 NOCHE · 3 LANZADORES ⚡'
                  : '🌙 NOCHE · FOCOS ON'}
              </span>
            </div>
          )}
          <div className="relative flex items-center bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-11 pr-5 py-1.5 shadow-[0_5px_0_#002280]">
            <svg
              viewBox="0 0 44 48"
              className="w-11 h-12 absolute -left-2 -top-1.5"
              aria-hidden="true"
            >
              <rect x="17" y="1" width="10" height="5" rx="2" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="1.5" />
              <circle cx="22" cy="26" r="16" fill="#FACC15" stroke="#FFFFFF" strokeWidth="2.5" />
              <circle cx="22" cy="26" r="12" fill="#FFFDF8" />
              <line x1="22" y1="26" x2="22" y2="17" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
              <line x1="22" y1="26" x2="28" y2="29" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span
              className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
              style={{ textShadow: '0 2px 0 #002280' }}
            >
              {formatClock(remainingSec, porteroMode === 'training')}
            </span>
          </div>

          {porteroMode === 'training' && (phase === 'PLAYING' || phase === 'PAUSED') && (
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

      {/* LEFT VERTICAL LIVES BAR (3 Soccer Balls in Match Mode, Infinite Training Badge in Training Mode) */}
      <div className="pointer-events-none absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2 bg-[#FFFDF8] border-[4px] border-[#0055FF] rounded-full px-2 py-3 shadow-[0_6px_0_#002280]">
        {porteroMode === 'training' ? (
          <>
            <span className="font-cartoon text-2xl sm:text-3xl font-extrabold text-[#0055FF] leading-none">
              ∞
            </span>
            <span className="font-cartoon text-[9px] sm:text-[10px] font-bold uppercase tracking-wide text-[#0044CC]">
              Entreno
            </span>
            <div className="w-9 rounded-full bg-rose-100 border-2 border-rose-300 py-1 text-center">
              <div className="text-[8px] font-bold uppercase text-rose-600 leading-none">Goles</div>
              <div className="font-cartoon text-sm font-extrabold text-rose-700 tabular-nums leading-tight">
                {goalsConceded}
              </div>
            </div>
          </>
        ) : (
          <>
            {[0, 1, 2].map((idx) => (
              <SoccerBallIcon key={idx} lost={idx >= livesLeft} />
            ))}
            <div className="w-8 h-3.5 rounded-b-full bg-sky-200 border-t-2 border-[#0055FF]/30 mt-0.5" />
          </>
        )}
      </div>

      {/* Center Live Save / Goal Pop Cue */}
      {cueBanner && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-24 sm:top-28 left-1/2 -translate-x-1/2 z-20 animate-pop-in">
          <div
            className={`px-6 py-1.5 rounded-full border-[3px] border-white font-cartoon text-lg sm:text-2xl font-bold text-white shadow-[0_5px_0_rgba(15,23,42,0.45)] whitespace-nowrap ${
              cueBanner.tone === 'goal'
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
              <span>Mueve el ratón o tus manos en la cámara</span>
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
                onClick={startGame}
                className="w-full h-11 rounded-2xl bg-sky-100 hover:bg-sky-200 text-[#0044CC] font-cartoon text-base font-bold border-2 border-[#93C5FD] cursor-pointer"
              >
                Reiniciar partido
              </button>
              {porteroMode === 'training' && (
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
        <div className="absolute inset-0 z-30 bg-[#061529]/45 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-7 max-w-lg w-full text-center shadow-[0_12px_0_#002280] space-y-4">
            <div className="flex justify-center -mt-2">
              <SuperPorteroLogoSvg />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#0055FF]">
                {variant === 'strikers'
                  ? 'Chutadores Moko en el Campo · Récord: '
                  : variant === '2d'
                    ? 'Estadio Imagen + Chutadores Moko + Focos Nocturnos · Récord: '
                    : 'Primera Persona 100% 3D · Récord: '}
                {bestScore} paradas
              </div>
              <p className="text-sm text-slate-700 font-semibold leading-relaxed">
                {variant === 'strikers' ? (
                  <>
                    ¡Duelo directo contra <strong>Moko Azul y Moko Rojo</strong>! A las{' '}
                    <strong>25 paradas</strong> cae la noche y a las <strong>50 paradas</strong> se
                    suma <strong>Moko Amarillo</strong> para lanzar entre los 3.
                  </>
                ) : variant === '2d' ? (
                  <>
                    ¡Duelo contra <strong>Moko Azul y Moko Rojo</strong> con público animado, vallas
                    Moko y torres de luz! A las <strong>25 paradas</strong> se hace de noche y a las{' '}
                    <strong>50 paradas</strong> entra <strong>Moko Amarillo</strong> (3 lanzadores).
                  </>
                ) : (
                  <>
                    ¡Ponte bajo los palos! Mueve tus <strong>dos manos</strong> frente a la cámara del
                    móvil para controlar los guantes transparentes y parar los balones 3D antes de
                    que entren.
                  </>
                )}
              </p>
            </div>

            <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl px-4 py-2.5 text-xs font-bold text-[#0044CC] flex items-center justify-center gap-2">
              {handsConnected ? (
                <>
                  <Hand className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700">
                    ¡Detección de manos conectada! Mueve los brazos para probar los guantes
                  </span>
                </>
              ) : (
                <>
                  <MousePointer className="w-4 h-4 shrink-0" />
                  <span>
                    Conecta la cámara móvil para jugar con tus manos (o usa ratón / WASD y flechas)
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
                1 Portero (2 Guantes)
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
                  setPorteroMode('match');
                  setRemainingSec(ROUND_SEC);
                }}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  porteroMode === 'match'
                    ? 'bg-[#0055FF] text-white shadow-[0_3px_0_#002280]'
                    : 'text-[#0044CC] hover:bg-white/70'
                }`}
              >
                Partido (3 Goles)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPorteroMode('training');
                  setRemainingSec(0);
                }}
                className={`h-10 rounded-xl font-cartoon font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  porteroMode === 'training'
                    ? 'bg-emerald-600 text-white shadow-[0_3px_0_#065f46]'
                    : 'text-emerald-800 hover:bg-white/70'
                }`}
              >
                Entreno (Sin límite ∞)
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={startGame}
                className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#15803D] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
              >
                <Play className="w-6 h-6 fill-white" />
                {porteroMode === 'training' ? '¡EMPEZAR ENTRENO! ∞' : '¡A PARAR BALONES!'}
              </button>

              {onSwitchVariant && (
                <button
                  type="button"
                  onClick={onSwitchVariant}
                  className="w-full h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  {variant === 'strikers'
                    ? 'Cambiar a Estadio Imagen + Público animado →'
                    : variant === '2d'
                      ? 'Cambiar a versión Estadio 100% 3D →'
                      : 'Probar versión Chutadores Moko (Protagonistas) →'}
                </button>
              )}
            </div>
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
                {porteroMode === 'training'
                  ? '¡Fin del Entrenamiento!'
                  : livesLeft === 0
                    ? '¡Fin de los 3 Balones!'
                    : '¡Final del Partido!'}
              </h2>
              <p className="text-sm text-slate-600 font-semibold mt-1">
                {porteroMode === 'training'
                  ? `Tiempo: ${formatClock(remainingSec, true)} · Goles encajados: ${goalsConceded}`
                  : totalSaves >= 10
                    ? '¡Reflejos de muro profesional en la portería!'
                    : '¡Buen calentamiento bajo los palos!'}
              </p>
            </div>

            {playerCount === 2 ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-sky-50 border-[3px] border-[#0044CC] rounded-2xl p-2.5 shadow-[0_4px_0_#002280]">
                  <div className="font-cartoon text-[11px] font-bold uppercase text-[#0044CC]">
                    🔵 J1
                  </div>
                  <div className="font-cartoon text-3xl font-bold text-[#003399] tabular-nums">
                    {savesP1}
                  </div>
                </div>
                <div className="bg-rose-50 border-[3px] border-[#DC2626] rounded-2xl p-2.5 shadow-[0_4px_0_#7F1D1D]">
                  <div className="font-cartoon text-[11px] font-bold uppercase text-[#DC2626]">
                    🔴 J2
                  </div>
                  <div className="font-cartoon text-3xl font-bold text-[#991B1B] tabular-nums">
                    {savesP2}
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
                <div className="bg-sky-50 border-[3px] border-[#0044CC] rounded-2xl p-3 shadow-[0_4px_0_#002280]">
                  <div className="font-cartoon text-xs font-bold uppercase text-[#0044CC]">
                    Paradas
                  </div>
                  <div className="font-cartoon text-4xl font-bold text-[#003399] tabular-nums">
                    {totalSaves}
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

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={startGame}
                className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white font-cartoon text-2xl font-bold shadow-[0_6px_0_#002280] border-[3px] border-white inline-flex items-center justify-center gap-2 transition-transform active:translate-y-0.5 cursor-pointer"
              >
                <RotateCcw className="w-6 h-6" />
                ¡JUGAR OTRA VEZ!
              </button>

              {onSwitchVariant && (
                <button
                  type="button"
                  onClick={onSwitchVariant}
                  className="w-full h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  {variant === 'strikers'
                    ? 'Cambiar a Estadio Imagen + Público animado →'
                    : variant === '2d'
                      ? 'Cambiar a versión Estadio 100% 3D →'
                      : 'Probar versión Chutadores Moko (Protagonistas) →'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
