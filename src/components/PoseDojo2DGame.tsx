import { useCallback, useEffect, useRef, useState } from 'react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  PoseDojoScene2D,
  type DojoPose2DName,
} from '../games/poseDojo/dojoScene2d';
import type { GameStateSnapshot, MotionAction, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';

interface PoseDojo2DGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  onSwitchTo3D?: () => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type DojoPhase = 'READY' | 'PLAYING' | 'FINISHED';

interface DojoPoseDef {
  action: MotionAction;
  title: string;
  cue: string;
  keyHint: string;
}

const DOJO_POSES: DojoPoseDef[] = [
  { action: 'PUNCH', title: '¡GOLPE KARATE!', cue: 'Lanza un golpe al frente', keyHint: 'F' },
  { action: 'HANDS_UP', title: '¡MANOS ARRIBA!', cue: 'Sube los dos brazos', keyHint: 'W' },
  { action: 'DUCK', title: '¡POSTURA BAJA!', cue: 'Agáchate como ninja', keyHint: 'S' },
  { action: 'MOVE_LEFT', title: '¡PASO IZQUIERDA!', cue: 'Inclínate a la izquierda', keyHint: 'A' },
  { action: 'MOVE_RIGHT', title: '¡PASO DERECHA!', cue: 'Inclínate a la derecha', keyHint: 'D' },
  { action: 'JUMP', title: '¡SALTO NINJA!', cue: 'Salta bien alto', keyHint: 'Espacio' },
  { action: 'FREEZE', title: '¡ESTATUA ZEN!', cue: 'Quédate quieto en equilibrio', keyHint: 'Q' },
  { action: 'RUN_IN_PLACE', title: '¡PASOS RÁPIDOS!', cue: 'Corre rápido en el sitio', keyHint: 'E' },
];

const ROUND_DURATION_SEC = 45;
const POSE_TIMEOUT_SEC = 5.6;

function formatClockSec(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function PoseSilhouetteSvg({ action }: { action: MotionAction }) {
  switch (action) {
    case 'PUNCH':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="20" cy="10" r="5" fill="#0044CC" />
          <path
            d="M15 17 L26 17 L39 14 L39 19 L27 23 L25 29 L31 39 L26 41 L20 31 L14 41 L9 39 L15 28 L9 24 L12 19 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'HANDS_UP':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="12" r="5" fill="#0044CC" />
          <path
            d="M10 6 L17 17 L27 17 L34 6 L38 9 L30 22 L27 29 L31 40 L26 41 L22 32 L18 41 L13 40 L17 29 L14 22 L6 9 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'DUCK':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="17" r="5" fill="#0044CC" />
          <path
            d="M14 23 L30 23 L33 32 L27 32 L26 39 L21 39 L21 32 L17 32 L16 39 L11 39 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'MOVE_LEFT':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="19" cy="11" r="5" fill="#0044CC" />
          <path
            d="M5 17 L18 17 L28 21 L24 30 L32 39 L27 41 L20 32 L12 40 L8 37 L15 26 L5 22 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'MOVE_RIGHT':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="25" cy="11" r="5" fill="#0044CC" />
          <path
            d="M39 17 L26 17 L16 21 L20 30 L12 39 L17 41 L24 32 L32 40 L36 37 L29 26 L39 22 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'JUMP':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="8" r="5" fill="#0044CC" />
          <path
            d="M8 10 L17 15 L27 15 L36 10 L38 14 L28 20 L26 26 L34 32 L30 36 L22 30 L14 36 L10 32 L18 26 L16 20 L6 14 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'FREEZE':
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="22" cy="10" r="5" fill="#0044CC" />
          <path
            d="M6 18 L38 18 L38 22 L26 22 L26 29 L33 32 L31 36 L24 33 L24 41 L19 41 L19 22 L6 22 Z"
            fill="#0044CC"
          />
        </svg>
      );
    case 'RUN_IN_PLACE':
    default:
      return (
        <svg viewBox="0 0 44 44" className="w-9 h-9 shrink-0" aria-hidden="true">
          <circle cx="23" cy="10" r="5" fill="#0044CC" />
          <path
            d="M12 18 L24 16 L34 21 L31 25 L25 22 L24 29 L32 37 L28 40 L21 32 L14 40 L10 37 L17 28 L10 23 Z"
            fill="#0044CC"
          />
        </svg>
      );
  }
}

export function PoseDojo2DGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  onSwitchTo3D,
  externalPaused = false,
  fullscreenLayout = false,
}: PoseDojo2DGameProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<PoseDojoScene2D | null>(null);

  const [phase, setPhase] = useState<DojoPhase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_DURATION_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [comboP1, setComboP1] = useState(0);
  const [currentPoseIdx, setCurrentPoseIdx] = useState(0);
  const [cueBanner, setCueBanner] = useState<string | null>(null);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);

  const phaseRef = useRef<DojoPhase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const telemetryP1Ref = useRef<TelemetryPacket | null>(
    telemetryP1 ?? liveTelemetryBus.getLatest(1),
  );
  const telemetryP2Ref = useRef<TelemetryPacket | null>(
    telemetryP2 ?? liveTelemetryBus.getLatest(2),
  );
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);

  playerCountRef.current = playerCount;
  if (telemetryP1) telemetryP1Ref.current = telemetryP1;
  if (telemetryP2) telemetryP2Ref.current = telemetryP2;
  onGameStateRef.current = onGameStateChange;
  externalPausedRef.current = externalPaused;

  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const combo1Ref = useRef(0);
  const remainingRef = useRef(ROUND_DURATION_SEC);
  const poseIdxRef = useRef(0);
  const poseTimerRef = useRef(0);
  const advanceDelayRef = useRef<number | null>(null);
  const p1MatchedRef = useRef(false);
  const p2MatchedRef = useRef(false);
  const p1RigPoseRef = useRef<{ pose: DojoPose2DName; timer: number }>({ pose: 'PUNCH', timer: 0 });
  const p2RigPoseRef = useRef<{ pose: DojoPose2DName; timer: number }>({ pose: 'PUNCH', timer: 0 });
  const p1RingFlashRef = useRef(0);
  const p2RingFlashRef = useRef(0);
  const lastJumpSeq1Ref = useRef<number | null>(null);
  const lastJumpSeq2Ref = useRef<number | null>(null);
  const cueTimerRef = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);

  const showCueBanner = useCallback((msg: string) => {
    setCueBanner(msg);
    if (cueTimerRef.current) window.clearTimeout(cueTimerRef.current);
    cueTimerRef.current = window.setTimeout(() => {
      setCueBanner(null);
    }, 950);
  }, []);

  const pickNextPoseIdx = useCallback((prevIdx: number): number => {
    let next = Math.floor(Math.random() * DOJO_POSES.length);
    if (next === prevIdx) {
      next = (prevIdx + 1 + Math.floor(Math.random() * (DOJO_POSES.length - 1))) % DOJO_POSES.length;
    }
    return next;
  }, []);

  const triggerMatchForPlayer = useCallback(
    (slot: 1 | 2, action: MotionAction) => {
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      const targetPose = DOJO_POSES[poseIdxRef.current];
      if (!targetPose || action !== targetPose.action) return;

      if (slot === 1 && !p1MatchedRef.current) {
        p1MatchedRef.current = true;
        combo1Ref.current += 1;
        const pts = combo1Ref.current >= 4 ? 3 : 2;
        score1Ref.current += pts;
        setScoreP1(score1Ref.current);
        setComboP1(combo1Ref.current);

        p1RigPoseRef.current = { pose: action, timer: 1.15 };
        p1RingFlashRef.current = 0.75;
        sceneRef.current?.spawnBurst(playerCountRef.current === 2 ? 0.24 : 0.25, 0.72);

        if (combo1Ref.current >= 3) {
          soundFx.playBoostPad();
          showCueBanner(`¡RACHA x${combo1Ref.current}! +${pts} 🥋`);
        } else {
          soundFx.playHit();
          showCueBanner(`¡CLAVADO! +${pts} ⭐`);
        }
      } else if (slot === 2 && playerCountRef.current === 2 && !p2MatchedRef.current) {
        p2MatchedRef.current = true;
        const pts = p1MatchedRef.current ? 2 : 3;
        score2Ref.current += pts;
        setScoreP2(score2Ref.current);

        p2RigPoseRef.current = { pose: action, timer: 1.15 };
        p2RingFlashRef.current = 0.75;
        sceneRef.current?.spawnBurst(0.76, 0.72);
        soundFx.playHit();
        showCueBanner(`¡NUBE ROJA CLAVADO! +${pts} 🔥`);
      }

      if (
        (playerCountRef.current === 1 && p1MatchedRef.current) ||
        (playerCountRef.current === 2 && p1MatchedRef.current && p2MatchedRef.current)
      ) {
        if (advanceDelayRef.current === null) {
          advanceDelayRef.current = 0.75;
        }
      }
    },
    [showCueBanner],
  );

  const startRound = useCallback(() => {
    score1Ref.current = 0;
    score2Ref.current = 0;
    combo1Ref.current = 0;
    remainingRef.current = ROUND_DURATION_SEC;
    poseIdxRef.current = 0;
    poseTimerRef.current = 0;
    advanceDelayRef.current = null;
    p1MatchedRef.current = false;
    p2MatchedRef.current = false;
    recordedFinishRef.current = false;

    setScoreP1(0);
    setScoreP2(0);
    setComboP1(0);
    setRemainingSec(ROUND_DURATION_SEC);
    setCurrentPoseIdx(0);
    setUnlockedBadge(null);
    setCueBanner(null);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playResumeSuccess();
  }, []);

  // Broadcast game state snapshots for TV/Mobile sync & Cup scoring
  useEffect(() => {
    onGameStateRef.current?.({
      game: 'pose-dojo-2d',
      status: phase,
      jumps: scoreP1,
      jumpsP2: scoreP2,
      remainingSec: Math.ceil(remainingSec),
      durationSec: ROUND_DURATION_SEC,
      playerCount,
    });
  }, [phase, playerCount, remainingSec, scoreP1, scoreP2]);

  // Process telemetry packet helper
  const processTelemetryPacket = useCallback(
    (packet: TelemetryPacket | null) => {
      if (!packet) return;
      if (packet.playerSlot === 2) {
        telemetryP2Ref.current = packet;
      } else {
        telemetryP1Ref.current = packet;
      }

      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      const targetAction = DOJO_POSES[poseIdxRef.current]?.action;
      if (!targetAction) return;

      if (packet.playerSlot === 2) {
        if (
          packet.activeActions.includes(targetAction) ||
          packet.primaryAction === targetAction ||
          (targetAction === 'JUMP' &&
            packet.jumpSeq != null &&
            packet.jumpSeq !== lastJumpSeq2Ref.current)
        ) {
          triggerMatchForPlayer(2, targetAction);
        }
        if (packet.jumpSeq != null) lastJumpSeq2Ref.current = packet.jumpSeq;
        return;
      }

      const p1JumpFired =
        packet.jumpSeq != null &&
        lastJumpSeq1Ref.current !== null &&
        packet.jumpSeq !== lastJumpSeq1Ref.current;
      if (packet.jumpSeq != null) lastJumpSeq1Ref.current = packet.jumpSeq;

      if (
        packet.activeActions.includes(targetAction) ||
        packet.primaryAction === targetAction ||
        (targetAction === 'JUMP' && p1JumpFired)
      ) {
        triggerMatchForPlayer(1, targetAction);
      }

      if (playerCountRef.current === 2 && packet.p2) {
        const p2 = packet.p2;
        const p2JumpFired =
          p2.jumpSeq != null &&
          lastJumpSeq2Ref.current !== null &&
          p2.jumpSeq !== lastJumpSeq2Ref.current;
        if (p2.jumpSeq != null) lastJumpSeq2Ref.current = p2.jumpSeq;

        if (
          p2.activeActions.includes(targetAction) ||
          p2.primaryAction === targetAction ||
          (targetAction === 'JUMP' && p2JumpFired)
        ) {
          triggerMatchForPlayer(2, targetAction);
        }
      }
    },
    [triggerMatchForPlayer],
  );

  useEffect(() => {
    const unsub = liveTelemetryBus.subscribeTelemetry(processTelemetryPacket);
    return () => {
      unsub();
    };
  }, [processTelemetryPacket]);

  useEffect(() => {
    if (telemetryP1) processTelemetryPacket(telemetryP1);
  }, [processTelemetryPacket, telemetryP1]);

  useEffect(() => {
    if (telemetryP2) processTelemetryPacket(telemetryP2);
  }, [processTelemetryPacket, telemetryP2]);

  // Keyboard fallback for desktop / remote testing
  useEffect(() => {
    const keyMap: Record<string, MotionAction> = {
      KeyF: 'PUNCH',
      KeyW: 'HANDS_UP',
      ArrowUp: 'HANDS_UP',
      KeyS: 'DUCK',
      ArrowDown: 'DUCK',
      KeyA: 'MOVE_LEFT',
      ArrowLeft: 'MOVE_LEFT',
      KeyD: 'MOVE_RIGHT',
      ArrowRight: 'MOVE_RIGHT',
      Space: 'JUMP',
      KeyQ: 'FREEZE',
      KeyE: 'RUN_IN_PLACE',
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          startRound();
        }
        return;
      }
      const act = keyMap[e.code];
      if (!act) return;
      e.preventDefault();
      if (phaseRef.current === 'PLAYING') {
        p1RigPoseRef.current = { pose: act, timer: 0.75 };
        triggerMatchForPlayer(1, act);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startRound, triggerMatchForPlayer]);

  // Main 2D Canvas Animation + Game Loop (zero WebGL!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const scene = new PoseDojoScene2D(canvas);
    sceneRef.current = scene;

    const onResize = () => scene.resize();
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let lastMs = performance.now();
    let lastSecUiPush = ROUND_DURATION_SEC;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) / 1000));
      lastMs = now;

      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        const ceilSec = Math.ceil(remainingRef.current);
        if (ceilSec !== lastSecUiPush) {
          lastSecUiPush = ceilSec;
          setRemainingSec(remainingRef.current);
        }

        if (remainingRef.current <= 0) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setRemainingSec(0);
          soundFx.playRoundFinish();
          scene.spawnBurst(0.25, 0.65);
          if (playerCountRef.current === 2) scene.spawnBurst(0.76, 0.65);

          if (!recordedFinishRef.current) {
            recordedFinishRef.current = true;
            const res = recordMokoGameResult({
              game: 'pose-dojo-2d',
              score: Math.max(score1Ref.current, playerCountRef.current === 2 ? score2Ref.current : 0),
              playerCount: playerCountRef.current,
            });
            if (res.newlyUnlocked.length > 0) {
              setUnlockedBadge(res.newlyUnlocked[0].title);
              soundFx.playAchievementUnlock();
            }
          }
        } else {
          poseTimerRef.current += dt;

          if (advanceDelayRef.current !== null) {
            advanceDelayRef.current -= dt;
            if (advanceDelayRef.current <= 0) {
              advanceDelayRef.current = null;
              poseTimerRef.current = 0;
              p1MatchedRef.current = false;
              p2MatchedRef.current = false;
              const nextIdx = pickNextPoseIdx(poseIdxRef.current);
              poseIdxRef.current = nextIdx;
              setCurrentPoseIdx(nextIdx);
            }
          } else if (poseTimerRef.current >= POSE_TIMEOUT_SEC) {
            if (!p1MatchedRef.current) {
              combo1Ref.current = 0;
              setComboP1(0);
            }
            poseTimerRef.current = 0;
            p1MatchedRef.current = false;
            p2MatchedRef.current = false;
            const nextIdx = pickNextPoseIdx(poseIdxRef.current);
            poseIdxRef.current = nextIdx;
            setCurrentPoseIdx(nextIdx);
          }
        }
      }

      const activeTargetAction = DOJO_POSES[poseIdxRef.current]?.action ?? 'PUNCH';
      const holoPose: DojoPose2DName =
        phaseRef.current === 'FINISHED' ? 'CELEBRATE' : activeTargetAction;

      let p1Pose: DojoPose2DName = 'IDLE';
      if (phaseRef.current === 'READY') {
        p1Pose = 'PUNCH';
      } else if (phaseRef.current === 'FINISHED') {
        p1Pose = 'CELEBRATE';
      } else if (p1RigPoseRef.current.timer > 0) {
        p1RigPoseRef.current.timer = Math.max(0, p1RigPoseRef.current.timer - dt);
        p1Pose = p1RigPoseRef.current.pose;
      } else {
        const liveAct = telemetryP1Ref.current?.primaryAction;
        if (liveAct && liveAct !== 'IDLE') p1Pose = liveAct;
      }

      let p2Pose: DojoPose2DName = 'IDLE';
      if (playerCountRef.current === 2) {
        if (phaseRef.current === 'READY') {
          p2Pose = 'PUNCH';
        } else if (phaseRef.current === 'FINISHED') {
          p2Pose = 'CELEBRATE';
        } else if (p2RigPoseRef.current.timer > 0) {
          p2RigPoseRef.current.timer = Math.max(0, p2RigPoseRef.current.timer - dt);
          p2Pose = p2RigPoseRef.current.pose;
        } else {
          const liveAct2 =
            telemetryP2Ref.current?.primaryAction ?? telemetryP1Ref.current?.p2?.primaryAction;
          if (liveAct2 && liveAct2 !== 'IDLE') p2Pose = liveAct2;
        }
      }

      p1RingFlashRef.current = Math.max(0, p1RingFlashRef.current - dt * 1.4);
      p2RingFlashRef.current = Math.max(0, p2RingFlashRef.current - dt * 1.4);

      scene.render({
        playerCount: playerCountRef.current,
        holoPose,
        p1Pose,
        p2Pose,
        p1RingFlash: p1RingFlashRef.current,
        p2RingFlash: p2RingFlashRef.current,
        nowMs: now,
        dtSec: dt,
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const unregister = registerMemoryCleanup(() => scene.dispose());
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      unregister();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [pickNextPoseIdx]);

  const activePose = DOJO_POSES[currentPoseIdx] ?? DOJO_POSES[0];
  const timerPct = Math.max(0, Math.min(100, (remainingSec / ROUND_DURATION_SEC) * 100));

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden bg-[#38BDF8] select-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/30 bg-[#38BDF8] shadow-2xl select-none'
      }
    >
      {/* Optimized Full-HD WebP Dojo Background Image (113 KB) */}
      <img
        src="/assets/pose-dojo-2d-bg.webp"
        alt=""
        aria-hidden="true"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
      />

      {/* Lightweight 2D Canvas Overlay for Hologram, Sakura Petals & Cartoon Mascots */}
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none block" />

      {/* Top HUD Row */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-10 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-[#93C5FD] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_rgba(0,34,128,0.65)]">
          <div className="scale-90 -my-2 -ml-1">
            <BlueHudHead />
          </div>
          <span
            className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-white leading-none"
            style={{ textShadow: '0 2px 0 #002280' }}
          >
            {scoreP1}
          </span>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="relative flex items-center bg-gradient-to-b from-[#1E3A8A] to-[#0F2461] border-[3px] border-[#93C5FD] rounded-full pl-11 pr-5 py-1 shadow-[0_4px_0_rgba(15,23,42,0.5)]">
            <svg viewBox="0 0 44 44" className="w-11 h-11 absolute -left-2 -top-1 drop-shadow" aria-hidden="true">
              <rect x="17" y="1" width="10" height="5" rx="2" fill="#2563EB" stroke="#FFFFFF" strokeWidth="1.5" />
              <circle cx="22" cy="24" r="16" fill="#2563EB" stroke="#FFFFFF" strokeWidth="2.5" />
              <circle cx="22" cy="24" r="12" fill="#FFFFFF" />
              <line x1="22" y1="24" x2="22" y2="15" stroke="#0F172A" strokeWidth="2.8" strokeLinecap="round" />
              <line x1="22" y1="24" x2="29" y2="27" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span
              className="font-cartoon tabular-nums text-2xl sm:text-3xl font-bold text-white tracking-wider leading-none"
              style={{ textShadow: '0 2px 0 #09153E' }}
            >
              {formatClockSec(remainingSec)}
            </span>
          </div>

          <div className="w-40 sm:w-52 h-4 rounded-full bg-[#0F2461] border-2 border-[#93C5FD] p-0.5 shadow-[0_3px_0_rgba(15,23,42,0.45)] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-b from-[#FDE047] via-[#FACC15] to-[#EAB308] transition-[width] duration-100"
              style={{ width: `${Math.max(4, timerPct)}%` }}
            />
          </div>
        </div>

        {playerCount === 2 ? (
          <div className="flex items-center gap-2 sm:gap-3 bg-gradient-to-b from-[#FF5232] to-[#DC2626] border-[3px] border-[#FCA5A5] rounded-full pl-2 pr-5 py-1 shadow-[0_5px_0_rgba(127,29,29,0.65)]">
            <div className="scale-90 -my-2 -ml-1">
              <RedHudHead />
            </div>
            <span
              className="font-cartoon tabular-nums text-3xl sm:text-4xl font-bold text-white leading-none"
              style={{ textShadow: '0 2px 0 #7F1D1D' }}
            >
              {scoreP2}
            </span>
          </div>
        ) : (
          <div className="w-24 sm:w-32" aria-hidden="true" />
        )}
      </div>

      {/* Hero Cartoon Title Banner */}
      <div className="pointer-events-none absolute top-[72px] sm:top-[84px] inset-x-0 z-10 flex items-center justify-center px-3">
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
            <span className="text-white">¡IMITA LAS </span>
            <span className="text-[#FACC15]">POSES!</span>
          </h1>

          <svg viewBox="0 0 46 36" className="w-8 h-7 sm:w-11 sm:h-9 shrink-0 rotate-6" aria-hidden="true">
            <polygon points="42,4 8,14 12,21 44,16" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
            <polygon points="36,24 4,24 4,31 38,33" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.5" />
          </svg>
        </div>
      </div>

      {/* Live Hit / Combo Banner */}
      {cueBanner && phase === 'PLAYING' && (
        <div
          className={`pointer-events-none ${
            fullscreenLayout ? 'top-[206px] sm:top-[224px]' : 'top-[132px] sm:top-[146px]'
          } absolute left-1/2 -translate-x-1/2 z-20 animate-pop-in`}
        >
          <div
            className="px-5 py-1.5 rounded-full bg-[#22C55E] border-[3px] border-white text-white font-cartoon text-base sm:text-xl font-bold shadow-[0_4px_0_#15803D] whitespace-nowrap"
            style={{ textShadow: '0 2px 0 #14532D' }}
          >
            {cueBanner}
          </div>
        </div>
      )}

      {/* Pose Instruction Pill (under title in TV mode so bottom floor stays spotless) */}
      <div
        className={`pointer-events-none ${
          fullscreenLayout ? 'top-[132px] sm:top-[148px]' : 'bottom-4'
        } absolute left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 max-w-[92vw]`}
      >
        <svg viewBox="0 0 34 32" className="hidden sm:block w-7 h-7 shrink-0" aria-hidden="true">
          <polygon points="2,6 28,12 25,18 2,14" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
          <polygon points="6,23 30,22 29,28 4,30" fill="#FACC15" stroke="#CA8A04" strokeWidth="1.2" />
        </svg>

        <div className="bg-[#FFFDF8] border-[4px] border-[#0044CC] rounded-full px-5 sm:px-7 py-2 shadow-[0_6px_0_#002A80] flex items-center gap-3.5">
          <PoseSilhouetteSvg action={activePose.action} />
          <div className="text-left leading-tight">
            <div className="font-cartoon text-sm sm:text-xl font-bold text-[#0044CC] whitespace-nowrap">
              {phase === 'PLAYING' ? activePose.title : '¡Copia los movimientos'}
            </div>
            <div className="font-cartoon text-xs sm:text-base font-bold text-[#1D4ED8] whitespace-nowrap">
              {phase === 'PLAYING'
                ? `${activePose.cue}${comboP1 >= 2 ? ` · Racha x${comboP1}` : ''}`
                : 'de MOKO!'}
            </div>
          </div>
        </div>
      </div>

      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="absolute bottom-2.5 left-2.5 sm:bottom-4 sm:left-4 z-20 flex flex-wrap gap-1 max-w-[230px]">
          {DOJO_POSES.slice(0, 6).map((p) => (
            <button
              key={p.action}
              type="button"
              onClick={() => triggerMatchForPlayer(1, p.action)}
              title={`${p.title} (${p.keyHint})`}
              className={`h-8 px-2 rounded-xl border-2 text-[11px] font-bold cursor-pointer transition-transform active:scale-95 ${
                p.action === activePose.action
                  ? 'bg-[#FACC15] text-[#0F172A] border-[#0044CC] shadow'
                  : 'bg-white/90 text-[#0044CC] border-[#93C5FD]'
              }`}
            >
              {p.keyHint}
            </button>
          ))}
        </div>
      )}

      {/* READY Overlay */}
      {phase === 'READY' && (
        <div className="absolute inset-0 z-20 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] border-[5px] border-[#0044CC] rounded-[32px] p-5 sm:p-7 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_#002A80]">
            <div className="inline-block px-3.5 py-1 rounded-full bg-[#FACC15] border-2 border-[#CA8A04] text-[#0F172A] font-cartoon text-xs font-bold tracking-wide">
              🥋 DOJO MOKO 2D · FONDO ILUSTRADO
            </div>
            <h2 className="font-cartoon text-3xl sm:text-4xl font-bold text-[#0044CC] leading-tight">
              ¡Imita las Poses!
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 font-semibold leading-relaxed">
              Versión 2D ligera optimizada para Smart TV sobre el dojo de cerezos. Copia cada
              postura de la figura azul antes de que acabe el tiempo.
            </p>

            <div className="grid grid-cols-2 gap-2 p-1.5 bg-sky-100 border-2 border-[#93C5FD] rounded-2xl">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white shadow'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                1 Niño (Solo)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white shadow'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                2 Niños (Azul vs Rojo)
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={startRound}
                className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#4ADE80] to-[#16A34A] hover:brightness-105 active:translate-y-0.5 text-white font-cartoon text-xl font-bold border-4 border-white shadow-[0_5px_0_#14532D] transition-all cursor-pointer"
                style={{ textShadow: '0 2px 0 #14532D' }}
              >
                ¡ENTRAR AL DOJO 2D! 🥋
              </button>

              {onSwitchTo3D && (
                <button
                  type="button"
                  onClick={onSwitchTo3D}
                  className="w-full h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Cambiar a versión Dojo 3D WebGL →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FINISHED Podium Overlay */}
      {phase === 'FINISHED' && (
        <div className="absolute inset-0 z-20 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF8] border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-[0_12px_0_#002A80]">
            <div className="text-5xl">🏆</div>
            <h2 className="font-cartoon text-3xl font-bold text-[#0044CC]">
              {playerCount === 1
                ? '¡Entrenamiento Completado!'
                : scoreP1 === scoreP2
                  ? '¡Empate Ninja!'
                  : scoreP1 > scoreP2
                    ? '¡Chispa Azul Maestro Dojo!'
                    : '¡Nube Roja Maestro Dojo!'}
            </h2>

            {unlockedBadge && (
              <div className="inline-block px-3.5 py-1 rounded-full bg-amber-300 border-2 border-amber-500 text-slate-900 text-xs font-extrabold">
                ⭐ Nuevo Logro: {unlockedBadge}
              </div>
            )}

            {playerCount === 1 ? (
              <div className="bg-[#0055FF] text-white rounded-2xl p-4 border-4 border-[#93C5FD]">
                <div className="text-xs font-bold opacity-90">🔵 Chispa Azul · Puntuación</div>
                <div className="font-cartoon tabular-nums text-4xl font-bold">{scoreP1} pts</div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-[#0055FF] text-white rounded-2xl p-3 border-4 border-[#93C5FD]">
                  <div className="text-xs font-bold opacity-90">🔵 Chispa Azul</div>
                  <div className="font-cartoon tabular-nums text-3xl font-bold">{scoreP1} pts</div>
                </div>
                <div className="bg-[#F03A17] text-white rounded-2xl p-3 border-4 border-[#FCA5A5]">
                  <div className="text-xs font-bold opacity-90">🔴 Nube Roja</div>
                  <div className="font-cartoon tabular-nums text-3xl font-bold">{scoreP2} pts</div>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={startRound}
                className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#EAB308] hover:brightness-105 text-[#0F172A] font-cartoon text-xl font-bold border-4 border-white shadow-[0_5px_0_#92400E] transition-all cursor-pointer"
              >
                ¡OTRA RONDA EN EL DOJO! 🔄
              </button>

              {onSwitchTo3D && (
                <button
                  type="button"
                  onClick={onSwitchTo3D}
                  className="w-full h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Comparar con Dojo 3D WebGL →
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
