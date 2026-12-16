import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Heart, Pause, Play, RotateCcw, Sparkles, Star, Trophy, User, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  drawApproachingCardboardWall,
  drawPlayerShadowAvatar,
  drawStageConfetti,
  drawTheaterStageBackdrop,
  MIRROR_WALL_SPECS,
  type MirrorPoseId,
  type MirrorWallSpec,
  type StageConfetti,
} from '../games/espejoLoco/silhouetteWalls';
import type { GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { observeElementResize } from '../utils/tvCompatPolyfills';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface EspejoLocoGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED';

const TOTAL_WALLS = 10;
const WALL_DURATION_SEC = 4.6;

function detectSkeletonPoseMatch(
  target: MirrorPoseId,
  pkt: TelemetryPacket | null,
  skel: MiniSkeletonPoint[] | null,
  manualPose: MirrorPoseId | 'idle',
  manualUntilMs: number,
  now: number,
): boolean {
  if (now < manualUntilMs && manualPose === target) {
    return true;
  }

  const actions = pkt?.activeActions ?? [];
  const lane = pkt?.lane;

  if (skel && skel.length >= 11) {
    const nose = skel[0];
    const lSh = skel[1];
    const rSh = skel[2];
    const lEl = skel[3];
    const rEl = skel[4];
    const lWr = skel[5];
    const rWr = skel[6];
    const lHip = skel[7];
    const rHip = skel[8];

    const shoulderMidY = (lSh.y + rSh.y) * 0.5;
    const hipMidX = (lHip.x + rHip.x) * 0.5;

    switch (target) {
      case 'star':
        return (
          actions.includes('HANDS_UP') ||
          (lWr.y < shoulderMidY - 0.03 && rWr.y < shoulderMidY - 0.03)
        );
      case 'crouch':
        return actions.includes('DUCK') || nose.y > 0.44 || shoulderMidY > 0.56;
      case 'left':
        // Mirrored camera: stepping left moves user's hip toward right or left depending on mirror
        return lane === 'MOVE_LEFT' || actions.includes('MOVE_LEFT') || hipMidX > 0.58;
      case 'right':
        return lane === 'MOVE_RIGHT' || actions.includes('MOVE_RIGHT') || hipMidX < 0.42;
      case 'tpose': {
        const armSpan = Math.abs(lWr.x - rWr.x);
        const nearShoulderH =
          Math.abs(lWr.y - lSh.y) < 0.16 && Math.abs(rWr.y - rSh.y) < 0.16;
        return actions.includes('PUNCH') || (armSpan > 0.42 && nearShoulderH);
      }
      case 'trex':
        return (
          actions.includes('FREEZE') ||
          (Math.abs(lWr.x - lEl.x) < 0.14 &&
            Math.abs(rWr.x - rEl.x) < 0.14 &&
            lWr.y < lHip.y &&
            rWr.y < rHip.y)
        );
      case 'jump':
        return (
          actions.includes('JUMP') ||
          actions.includes('HANDS_UP') ||
          nose.y < 0.2
        );
    }
  }

  // Fallback purely from TelemetryPacket actions (if no skeleton sent)
  switch (target) {
    case 'star':
      return actions.includes('HANDS_UP');
    case 'crouch':
      return actions.includes('DUCK');
    case 'left':
      return lane === 'MOVE_LEFT' || actions.includes('MOVE_LEFT');
    case 'right':
      return lane === 'MOVE_RIGHT' || actions.includes('MOVE_RIGHT');
    case 'tpose':
      return actions.includes('PUNCH');
    case 'trex':
      return actions.includes('FREEZE');
    case 'jump':
      return actions.includes('JUMP');
  }
}

export function EspejoLocoGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: EspejoLocoGameProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [wallIndex, setWallIndex] = useState(1);
  const [currentSpec, setCurrentSpec] = useState<MirrorWallSpec>(MIRROR_WALL_SPECS[0]);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [hearts, setHearts] = useState(3);
  const [streak, setStreak] = useState(0);
  const [matchedLive, setMatchedLive] = useState(false);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['espejo-loco']?.bestScore ?? 0,
  );
  const [callout, setCallout] = useState<{
    text: string;
    tone: 'green' | 'gold' | 'red';
  } | null>(null);

  const phaseRef = useRef<Phase>('READY');
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);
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

  const wallQueueRef = useRef<MirrorWallSpec[]>([]);
  const wallIdxRef = useRef(0);
  const wallProgressRef = useRef(0.08);
  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const heartsRef = useRef(3);
  const streakRef = useRef(0);
  const p1LastMatchedAtRef = useRef(0);
  const p2LastMatchedAtRef = useRef(0);
  const manualPoseP1Ref = useRef<{ pose: MirrorPoseId | 'idle'; until: number }>({
    pose: 'idle',
    until: 0,
  });
  const manualPoseP2Ref = useRef<{ pose: MirrorPoseId | 'idle'; until: number }>({
    pose: 'idle',
    until: 0,
  });
  const flashRef = useRef(0);
  const wobbleRef = useRef(0);
  const confettiRef = useRef<StageConfetti[]>([]);
  const recordedFinishRef = useRef(false);
  const calloutTimerRef = useRef<number | null>(null);

  const showCallout = useCallback(
    (text: string, tone: 'green' | 'gold' | 'red', ms = 1100) => {
      setCallout({ text, tone });
      if (calloutTimerRef.current) window.clearTimeout(calloutTimerRef.current);
      calloutTimerRef.current = window.setTimeout(() => setCallout(null), ms);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (calloutTimerRef.current) window.clearTimeout(calloutTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const ingest = (pkt: TelemetryPacket) => {
      const now = performance.now();
      if (pkt.playerSlot === 2) {
        telP2Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 11) {
          skelP2Ref.current = { pts: pkt.skeleton, at: now };
        }
      } else {
        telP1Ref.current = pkt;
        if (pkt.skeleton && pkt.skeleton.length >= 11) {
          skelP1Ref.current = { pts: pkt.skeleton, at: now };
        }
        if (pkt.p2?.skeleton && pkt.p2.skeleton.length >= 11) {
          skelP2Ref.current = { pts: pkt.p2.skeleton, at: now };
        }
      }
    };
    const e1 = liveTelemetryBus.getLatest(1);
    if (e1) ingest(e1);
    const e2 = liveTelemetryBus.getLatest(2);
    if (e2) ingest(e2);
    return liveTelemetryBus.subscribeTelemetry(ingest);
  }, []);

  const triggerManualPose = useCallback((slot: 1 | 2, pose: MirrorPoseId) => {
    const ref = slot === 1 ? manualPoseP1Ref : manualPoseP2Ref;
    ref.current = { pose, until: performance.now() + 1400 };
  }, []);

  const finishGame = useCallback(() => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const total =
        score1Ref.current + (playerCountRef.current === 2 ? score2Ref.current : 0);
      const res = recordMokoGameResult({
        game: 'espejo-loco',
        score: total,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records['espejo-loco']?.bestScore ?? total);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: 'espejo-loco',
        status: 'FINISHED',
        jumps: score1Ref.current,
        jumpsP2: playerCountRef.current === 2 ? score2Ref.current : undefined,
        remainingSec: 0,
        durationSec: Math.round(TOTAL_WALLS * WALL_DURATION_SEC),
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const startGameImmediate = useCallback(() => {
    const queue: MirrorWallSpec[] = [];
    for (let i = 0; i < TOTAL_WALLS; i++) {
      const idx = (i + Math.floor(Math.random() * 2)) % MIRROR_WALL_SPECS.length;
      queue.push(MIRROR_WALL_SPECS[idx]);
    }
    // Guarantee clean variety in first 4 walls
    queue[0] = MIRROR_WALL_SPECS[0];
    queue[1] = MIRROR_WALL_SPECS[1];
    queue[2] = MIRROR_WALL_SPECS[2];
    queue[3] = MIRROR_WALL_SPECS[4];

    wallQueueRef.current = queue;
    wallIdxRef.current = 0;
    wallProgressRef.current = 0.08;
    score1Ref.current = 0;
    score2Ref.current = 0;
    heartsRef.current = 3;
    streakRef.current = 0;
    p1LastMatchedAtRef.current = 0;
    p2LastMatchedAtRef.current = 0;
    flashRef.current = 0;
    wobbleRef.current = 0;
    confettiRef.current = [];
    recordedFinishRef.current = false;

    setWallIndex(1);
    setCurrentSpec(queue[0]);
    setScoreP1(0);
    setScoreP2(0);
    setHearts(3);
    setStreak(0);
    setMatchedLive(false);
    setCallout(null);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: 'espejo-loco',
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: playerCountRef.current === 2 ? 0 : undefined,
      remainingSec: Math.round(TOTAL_WALLS * WALL_DURATION_SEC),
      durationSec: Math.round(TOTAL_WALLS * WALL_DURATION_SEC),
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
    const remainingWalls = Math.max(0, TOTAL_WALLS - wallIdxRef.current);
    onGameStateRef.current?.({
      game: 'espejo-loco',
      status: isCountingDown
        ? 'COUNTDOWN'
        : phaseRef.current === 'PAUSED'
          ? 'PLAYING'
          : phaseRef.current,
      countdownSec: countdownSec ?? undefined,
      jumps: score1Ref.current,
      jumpsP2: playerCount === 2 ? score2Ref.current : undefined,
      remainingSec: Math.round(remainingWalls * WALL_DURATION_SEC),
      durationSec: Math.round(TOTAL_WALLS * WALL_DURATION_SEC),
      playerCount,
    });
  }, [playerCount, isCountingDown, countdownSec, phase]);

  // Keyboard & TV Remote Pose Controls
  useEffect(() => {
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
      if (e.code === 'KeyW') {
        e.preventDefault();
        triggerManualPose(1, 'star');
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        triggerManualPose(1, 'crouch');
      } else if (e.code === 'KeyA') {
        e.preventDefault();
        triggerManualPose(1, 'left');
      } else if (e.code === 'KeyD') {
        e.preventDefault();
        triggerManualPose(1, 'right');
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        triggerManualPose(1, 'tpose');
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        triggerManualPose(1, 'trex');
      } else if (e.code === 'Space') {
        e.preventDefault();
        triggerManualPose(1, 'jump');
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        triggerManualPose(isDual ? 2 : 1, 'star');
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        triggerManualPose(isDual ? 2 : 1, 'crouch');
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        triggerManualPose(isDual ? 2 : 1, 'left');
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        triggerManualPose(isDual ? 2 : 1, 'right');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startGame, togglePause, triggerManualPose]);

  // Main Canvas Stage + Silhouette Wall Animation Loop
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let canvasW = 1280;
    let canvasH = 720;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width || container.clientWidth || 1280));
      const h = Math.max(240, Math.round(rect.height || container.clientHeight || 720));
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvasW = w;
      canvasH = h;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    syncSize();
    const stopResize = observeElementResize(container, syncSize);

    const spawnConfettiBurst = () => {
      const colors = ['#FACC15', '#4ADE80', '#38BDF8', '#F472B6', '#FFFFFF'];
      const arr = confettiRef.current;
      for (let i = 0; i < 42; i++) {
        if (arr.length > 100) arr.shift();
        arr.push({
          x: canvasW * 0.5 + (Math.random() - 0.5) * canvasW * 0.45,
          y: canvasH * 0.45 + (Math.random() - 0.5) * canvasH * 0.25,
          vx: (Math.random() - 0.5) * 380,
          vy: -140 - Math.random() * 240,
          size: 8 + Math.random() * 7,
          color: colors[i % colors.length],
          life: 1.0 + Math.random() * 0.5,
          maxLife: 1.5,
        });
      }
    };

    let rafId = 0;
    let prevMs = performance.now();
    let lastLiveFlag = false;
    let uiSyncAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) / 1000));
      prevMs = now;
      const timeSec = now / 1000;
      const isDual = playerCountRef.current === 2;
      const isRunning = phaseRef.current === 'PLAYING' && !externalPausedRef.current;

      const curWallSpec =
        wallQueueRef.current[wallIdxRef.current] ?? MIRROR_WALL_SPECS[0];

      const skel1 =
        skelP1Ref.current && now - skelP1Ref.current.at < 500
          ? skelP1Ref.current.pts
          : null;
      const skel2 =
        skelP2Ref.current && now - skelP2Ref.current.at < 500
          ? skelP2Ref.current.pts
          : null;

      const p1MatchedNow = detectSkeletonPoseMatch(
        curWallSpec.id,
        telP1Ref.current,
        skel1,
        manualPoseP1Ref.current.pose,
        manualPoseP1Ref.current.until,
        now,
      );
      const p2MatchedNow = isDual
        ? detectSkeletonPoseMatch(
            curWallSpec.id,
            telP2Ref.current ?? telP1Ref.current,
            skel2,
            manualPoseP2Ref.current.pose,
            manualPoseP2Ref.current.until,
            now,
          )
        : true;

      if (p1MatchedNow) p1LastMatchedAtRef.current = now;
      if (p2MatchedNow) p2LastMatchedAtRef.current = now;

      const combinedLiveMatch = isDual ? p1MatchedNow || p2MatchedNow : p1MatchedNow;
      if (combinedLiveMatch !== lastLiveFlag) {
        lastLiveFlag = combinedLiveMatch;
        setMatchedLive(combinedLiveMatch);
      }

      if (isRunning) {
        const paceMult = 1 + wallIdxRef.current * 0.04;
        wallProgressRef.current += (dt / WALL_DURATION_SEC) * paceMult;

        if (wallProgressRef.current >= 1.0) {
          // Resolve Wall Judgment! (380ms grace window so brief camera jitter never feels unfair)
          const p1Pass = p1MatchedNow || now - p1LastMatchedAtRef.current < 380;
          const p2Pass = isDual
            ? p2MatchedNow || now - p2LastMatchedAtRef.current < 380
            : false;

          let anyScored = false;
          if (p1Pass) {
            const pts = 100 + streakRef.current * 25;
            score1Ref.current += pts;
            setScoreP1(score1Ref.current);
            anyScored = true;
          }
          if (isDual && p2Pass) {
            const pts = 100 + streakRef.current * 25;
            score2Ref.current += pts;
            setScoreP2(score2Ref.current);
            anyScored = true;
          }

          if (anyScored) {
            streakRef.current += 1;
            setStreak(streakRef.current);
            flashRef.current = 0.72;
            spawnConfettiBurst();
            soundFx.playHit();
            showCallout(
              streakRef.current >= 2
                ? `📸 ¡FOTO PERFECTA! Racha x${streakRef.current}`
                : '📸 ¡ENCAJE PERFECTO! +100',
              'green',
            );
          } else {
            streakRef.current = 0;
            setStreak(0);
            heartsRef.current = Math.max(0, heartsRef.current - 1);
            setHearts(heartsRef.current);
            wobbleRef.current = 26;
            soundFx.playPausePrompt();
            showCallout('¡BONK! Casi encajas en el muro', 'red');
          }

          // Advance to next wall or finish show
          if (heartsRef.current <= 0 || wallIdxRef.current + 1 >= TOTAL_WALLS) {
            finishGame();
          } else {
            wallIdxRef.current += 1;
            wallProgressRef.current = 0.08;
            p1LastMatchedAtRef.current = 0;
            p2LastMatchedAtRef.current = 0;
            setWallIndex(wallIdxRef.current + 1);
            setCurrentSpec(wallQueueRef.current[wallIdxRef.current]);
          }
        }
      }

      // FX decay & confetti gravity
      flashRef.current = Math.max(0, flashRef.current - dt * 2.4);
      wobbleRef.current *= Math.exp(-dt * 8);
      const conf = confettiRef.current;
      for (let i = conf.length - 1; i >= 0; i--) {
        const c = conf[i];
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.vy += 420 * dt;
        c.life -= dt;
        if (c.life <= 0) conf.splice(i, 1);
      }

      // Draw Stage + Wall + Live Shadows
      ctx.clearRect(0, 0, canvasW, canvasH);
      const wobbleOffset =
        wobbleRef.current > 0.5 ? Math.sin(timeSec * 52) * wobbleRef.current : 0;
      drawTheaterStageBackdrop(ctx, canvasW, canvasH, timeSec, flashRef.current);

      if (phaseRef.current !== 'READY') {
        drawApproachingCardboardWall(
          ctx,
          canvasW,
          canvasH,
          curWallSpec,
          wallProgressRef.current,
          combinedLiveMatch,
          isDual,
          wobbleOffset,
        );
      }

      // Draw Shadow Puppets in Foreground
      const shadowBaseY = canvasH * 0.89;
      const shadowH = canvasH * 0.48;
      const p1Pose: MirrorPoseId | 'idle' =
        now < manualPoseP1Ref.current.until ? manualPoseP1Ref.current.pose : 'idle';
      const p2Pose: MirrorPoseId | 'idle' =
        now < manualPoseP2Ref.current.until ? manualPoseP2Ref.current.pose : 'idle';

      if (isDual) {
        drawPlayerShadowAvatar(
          ctx,
          canvasW * 0.34,
          shadowBaseY,
          shadowH * 0.88,
          p1Pose,
          skel1,
          '#38BDF8',
          p1MatchedNow,
        );
        drawPlayerShadowAvatar(
          ctx,
          canvasW * 0.66,
          shadowBaseY,
          shadowH * 0.88,
          p2Pose,
          skel2,
          '#F87171',
          p2MatchedNow,
        );
      } else {
        drawPlayerShadowAvatar(
          ctx,
          canvasW * 0.5,
          shadowBaseY,
          shadowH,
          p1Pose,
          skel1,
          '#38BDF8',
          p1MatchedNow,
        );
      }

      drawStageConfetti(ctx, confettiRef.current);

      uiSyncAccum += dt;
      if (isRunning && uiSyncAccum >= 0.25) {
        uiSyncAccum = 0;
        const wallsLeft = Math.max(0, TOTAL_WALLS - wallIdxRef.current);
        onGameStateRef.current?.({
          game: 'espejo-loco',
          status: 'PLAYING',
          jumps: score1Ref.current,
          jumpsP2: isDual ? score2Ref.current : undefined,
          remainingSec: Math.round(wallsLeft * WALL_DURATION_SEC),
          durationSec: Math.round(TOTAL_WALLS * WALL_DURATION_SEC),
          playerCount: playerCountRef.current,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    const unregister = registerMemoryCleanup(() => cancelAnimationFrame(rafId));

    return () => {
      cancelAnimationFrame(rafId);
      unregister();
      stopResize();
    };
  }, [finishGame, showCallout]);

  return (
    <div
      ref={containerRef}
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#070B18] overflow-hidden select-none touch-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-[#FACC15] bg-[#070B18] shadow-2xl select-none touch-none'
      }
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top TV Show HUD */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-20 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="bg-[#0044CC] border-[3px] border-white rounded-2xl px-3 py-1.5 shadow-[0_4px_0_#002280] flex items-center gap-2 text-white">
            <BlueHudHead className="w-7 h-7" />
            <div>
              <div className="text-[10px] font-extrabold text-sky-200 leading-none">J1 AZUL</div>
              <div className="font-mono tabular-nums text-xl font-black text-[#FDE047] leading-tight">
                {scoreP1}
              </div>
            </div>
          </div>

          {playerCount === 2 && (
            <div className="bg-[#DC2626] border-[3px] border-white rounded-2xl px-3 py-1.5 shadow-[0_4px_0_#7F1D1D] flex items-center gap-2 text-white">
              <RedHudHead className="w-7 h-7" />
              <div>
                <div className="text-[10px] font-extrabold text-rose-100 leading-none">J2 ROJO</div>
                <div className="font-mono tabular-nums text-xl font-black text-[#FDE047] leading-tight">
                  {scoreP2}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Center Show Prompt */}
        {phase === 'PLAYING' && (
          <div
            className={`px-4 py-1.5 rounded-2xl border-[3px] text-center shadow-lg transition-colors ${
              matchedLive
                ? 'bg-[#22C55E] border-white text-white'
                : 'bg-[#FACC15] border-white text-slate-950'
            }`}
          >
            <div className="font-cartoon text-lg sm:text-xl font-black leading-none">
              {matchedLive ? '¡ENCAJA PERFECTO!' : currentSpec.title}
            </div>
            <div className="text-[11px] font-extrabold opacity-90 mt-0.5">
              {currentSpec.cue} ({currentSpec.keyHint})
            </div>
          </div>
        )}

        {/* Right: Wall counter, Hearts, Pause */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="bg-[#111B38] border-[3px] border-[#FACC15] rounded-2xl px-3 py-1.5 text-white flex items-center gap-2">
            <span className="font-mono tabular-nums text-xs sm:text-sm font-black text-[#FDE047]">
              Muro {wallIndex}/{TOTAL_WALLS}
            </span>
            <span className="flex items-center gap-0.5" aria-label={`Vidas: ${hearts}`}>
              {[0, 1, 2].map((i) => (
                <Heart
                  key={i}
                  className={`w-4 h-4 ${
                    i < hearts ? 'fill-rose-500 text-rose-500' : 'text-slate-600'
                  }`}
                />
              ))}
            </span>
          </div>

          {(phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={togglePause}
              aria-label={phase === 'PAUSED' ? 'Reanudar' : 'Pausar'}
              className="w-10 h-10 rounded-2xl bg-[#FACC15] border-[3px] border-white text-slate-950 flex items-center justify-center cursor-pointer"
            >
              {phase === 'PAUSED' ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
            </button>
          )}
        </div>
      </div>

      {/* Live Callout Banner */}
      {callout && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-20">
          <div
            className={`px-5 py-2 rounded-2xl border-[3px] border-white font-cartoon font-black text-base sm:text-xl shadow-xl ${
              callout.tone === 'green'
                ? 'bg-[#22C55E] text-white'
                : callout.tone === 'gold'
                  ? 'bg-[#FACC15] text-slate-950'
                  : 'bg-[#EF4444] text-white'
            }`}
          >
            {callout.text}
          </div>
        </div>
      )}

      {/* Quick Tactile / Remote Pose Strip at Bottom during PLAYING */}
      {phase === 'PLAYING' && !externalPaused && (
        <div className="absolute bottom-2.5 inset-x-3 z-20 flex flex-wrap items-center justify-center gap-1.5">
          {MIRROR_WALL_SPECS.map((spec) => {
            const activeTarget = spec.id === currentSpec.id;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => triggerManualPose(1, spec.id)}
                className={`h-10 px-3 rounded-xl border-2 font-cartoon font-bold text-xs cursor-pointer transition-transform ${
                  activeTarget
                    ? 'bg-[#FACC15] border-white text-slate-950 scale-105'
                    : 'bg-slate-900/90 border-slate-600 text-slate-200 hover:border-white'
                }`}
              >
                {spec.title}
              </button>
            );
          })}
          {streak >= 2 && (
            <span className="px-2.5 py-1 rounded-xl bg-emerald-600 text-white font-mono text-xs font-extrabold inline-flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5" />x{streak}
            </span>
          )}
        </div>
      )}

      {/* Countdown */}
      {isCountingDown && countdownSec !== null && (
        <GameCountdownOverlay seconds={countdownSec} />
      )}

      {/* READY Modal */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-[#070B18]/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[5px] border-[#FACC15] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#CA8A04] space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#111B38] border-[3px] border-[#FACC15] shadow-[0_5px_0_#CA8A04] flex items-center justify-center text-[#FACC15]">
              <Camera className="w-9 h-9" />
            </div>
            <h2 className="font-cartoon text-3xl font-black text-[#1E1B4B]">
              ¡Espejo Loco!
            </h2>
            <p className="text-sm text-slate-600 font-semibold leading-relaxed">
              Imita con tu cuerpo la silueta recortada en el muro gigante antes de que llegue al escenario. ¡Pasa los 10 muros sin chocarte!
            </p>

            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-10 px-4 rounded-xl border-2 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white border-[#0033AA]'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <User className="w-4 h-4" />1 Jugador
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`h-10 px-4 rounded-xl border-2 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#EF4444] text-white border-[#991B1B]'
                    : 'bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <Users className="w-4 h-4" />2 Jugadores
              </button>
            </div>

            {bestScore > 0 && (
              <div className="text-xs font-extrabold text-amber-700 inline-flex items-center gap-1">
                <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                Récord: {bestScore} pts
              </div>
            )}

            <button
              type="button"
              onClick={startGame}
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#FACC15] to-[#EA580C] hover:brightness-105 text-slate-950 font-cartoon font-black text-xl border-[3px] border-white shadow-[0_6px_0_#9A3412] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-slate-950" />
              ¡QUE EMPIECE EL SHOW!
            </button>
          </div>
        </div>
      )}

      {/* PAUSED Overlay */}
      {phase === 'PAUSED' && !externalPaused && (
        <div className="absolute inset-0 z-30 bg-[#070B18]/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[4px] border-[#FACC15] rounded-3xl p-6 max-w-sm w-full text-center space-y-4">
            <h3 className="font-cartoon text-2xl font-black text-[#1E1B4B]">Show en Pausa</h3>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={togglePause}
                className="flex-1 h-12 rounded-2xl bg-[#22C55E] text-white font-cartoon font-bold cursor-pointer"
              >
                Seguir
              </button>
              <button
                type="button"
                onClick={startGame}
                className="flex-1 h-12 rounded-2xl bg-[#FACC15] text-slate-950 font-cartoon font-bold cursor-pointer"
              >
                Reiniciar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone FINISHED Modal */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-30 bg-[#070B18]/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[5px] border-[#FACC15] rounded-[32px] p-6 max-w-md w-full text-center shadow-[0_12px_0_#CA8A04] space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FACC15] flex items-center justify-center">
              <Trophy className="w-8 h-8 text-amber-900" />
            </div>
            <h2 className="font-cartoon text-3xl font-black text-[#1E1B4B]">¡Fin del Show!</h2>
            <p className="font-mono tabular-nums text-2xl font-black text-slate-900">
              {playerCount === 2 ? `J1: ${scoreP1} · J2: ${scoreP2}` : `${scoreP1} pts`}
            </p>
            <button
              type="button"
              onClick={startGame}
              className="w-full h-12 rounded-2xl bg-[#22C55E] text-white font-cartoon font-black text-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              Jugar otra vez
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
