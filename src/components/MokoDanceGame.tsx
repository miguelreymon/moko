import { useCallback, useEffect, useRef, useState } from 'react';
import { Music, RotateCcw, Snowflake, Trophy, Users, Volume2, VolumeX } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  MokoDanceWorld3D,
  type DancerInputState,
} from '../three/mokoDance/danceWorld3d';
import type { GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { registerMemoryCleanup } from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface MokoDanceGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'DANCING' | 'FROZEN' | 'CAUGHT_MOVING' | 'FINISHED';

const ROUND_SEC = 60;
const FREEZE_GRACE_SEC = 0.55; // Brief human reaction buffer right after music cuts
const FREEZE_HOLD_SEC = 2.45; // Strict statue window after grace
const MOVE_FAIL_THRESHOLD = 0.145; // Normalized displacement relative to shoulder span
const SHARP_SPIKE_THRESHOLD = 0.21;

function cloneSkeleton(pts: MiniSkeletonPoint[]): MiniSkeletonPoint[] {
  return pts.map((p) => ({ x: p.x, y: p.y, v: p.v }));
}

function measureSkeletonMotion(
  a: MiniSkeletonPoint[],
  b: MiniSkeletonPoint[],
): number {
  const ls = b[1];
  const rs = b[2];
  const shoulderSpan =
    ls?.v >= 0.2 && rs?.v >= 0.2
      ? Math.max(0.11, Math.hypot(rs.x - ls.x, rs.y - ls.y))
      : 0.22;

  // Compare nose, shoulders, elbows, wrists, hips (indices 0..8)
  let total = 0;
  let peak = 0;
  let count = 0;
  const maxIdx = Math.min(9, a.length, b.length);
  for (let i = 0; i < maxIdx; i++) {
    if (a[i].v >= 0.22 && b[i].v >= 0.22) {
      const d = Math.hypot(b[i].x - a[i].x, b[i].y - a[i].y) / shoulderSpan;
      total += d;
      if (d > peak) peak = d;
      count++;
    }
  }
  if (count === 0) return 0;
  const avg = total / count;
  // Blend average + peak limb motion so waving a single arm during Freeze catches you!
  return avg * 0.55 + peak * 0.45;
}

export function MokoDanceGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: MokoDanceGameProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<MokoDanceWorld3D | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [freezeClears, setFreezeClears] = useState(0);
  const [stillnessPct, setStillnessPct] = useState(100);
  const [freezeProgressPct, setFreezeProgressPct] = useState(0);
  const [statusBanner, setStatusBanner] = useState<string>('¡Baila frente a la cámara!');
  const [lostByMoving, setLostByMoving] = useState<1 | 2 | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['moko-dance']?.bestScore ?? 0,
  );
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [webglError, setWebglError] = useState(false);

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
  if (telemetryP1) telP1Ref.current = telemetryP1;
  if (telemetryP2) telP2Ref.current = telemetryP2;

  const lastSkel1Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);
  const lastSkel2Ref = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  const prevDanceSkel1Ref = useRef<MiniSkeletonPoint[] | null>(null);
  const prevDanceSkel2Ref = useRef<MiniSkeletonPoint[] | null>(null);
  const freezeAnchor1Ref = useRef<MiniSkeletonPoint[] | null>(null);
  const freezeAnchor2Ref = useRef<MiniSkeletonPoint[] | null>(null);
  const moveStreak1Ref = useRef(0);
  const moveStreak2Ref = useRef(0);

  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const freezeClearsRef = useRef(0);
  const lostByMovingRef = useRef<1 | 2 | null>(null);
  const recordedFinishRef = useRef(false);

  // Desktop keyboard fallback state for playing/testing without a phone camera
  const keysRef = useRef({ left: false, right: false, up: false, down: false });
  const fallbackStateRef = useRef({ moveX: 0, armsUp: 0, crouch: 0, movedInFreeze: false });

  // Phase timing refs managed cleanly inside RAF loop
  const gameStartMsRef = useRef(0);
  const subPhaseEndMsRef = useRef(0);
  const freezeStartedMsRef = useRef(0);
  const caughtUntilMsRef = useRef(0);
  const nextBeatMsRef = useRef(0);
  const beatStepRef = useRef(0);
  const lastGrooveScore1MsRef = useRef(0);
  const lastGrooveScore2MsRef = useRef(0);

  const finishRound = useCallback((moverSlot: 1 | 2 | null) => {
    if (phaseRef.current === 'FINISHED') return;
    phaseRef.current = 'FINISHED';
    setPhase('FINISHED');
    setLostByMoving(moverSlot);

    if (moverSlot === null) {
      soundFx.playRoundFinish();
    }

    if (!recordedFinishRef.current) {
      recordedFinishRef.current = true;
      const bestHuman = Math.max(
        score1Ref.current,
        playerCountRef.current === 2 ? score2Ref.current : 0,
      );
      const res = recordMokoGameResult({
        game: 'moko-dance',
        score: bestHuman,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records['moko-dance']?.bestScore ?? bestHuman);
      if (res.newlyUnlocked.length > 0) {
        setUnlockedBadge(res.newlyUnlocked[0].title);
        soundFx.playAchievementUnlock();
      }
    }

    onGameStateRef.current?.({
      game: 'moko-dance',
      status: 'FINISHED',
      jumps: score1Ref.current,
      jumpsP2: score2Ref.current,
      remainingSec: 0,
      durationSec: ROUND_SEC,
      playerCount: playerCountRef.current,
    });
  }, []);

  const triggerCaughtMoving = useCallback((slot: 1 | 2) => {
    if (phaseRef.current !== 'FROZEN') return;
    phaseRef.current = 'CAUGHT_MOVING';
    lostByMovingRef.current = slot;
    setPhase('CAUGHT_MOVING');
    setLostByMoving(slot);
    setStillnessPct(0);
    setStatusBanner(
      playerCountRef.current === 2
        ? `🚨 ¡${slot === 1 ? 'Azul (J1)' : 'Rojo (J2)'} se movió!`
        : '🚨 ¡TE MOVISTE! ¡ESTATUA ROTA!',
    );
    soundFx.playObstacleBonk();
    caughtUntilMsRef.current = performance.now() + 1450;

    if (playerCountRef.current === 2) {
      if (slot === 1) {
        score2Ref.current += 25;
        setScoreP2(score2Ref.current);
      } else {
        score1Ref.current += 25;
        setScoreP1(score1Ref.current);
      }
    }
  }, []);

  const enterDancingSubPhase = useCallback((nowMs: number, fromStatueBonus = false) => {
    phaseRef.current = 'DANCING';
    setPhase('DANCING');
    setStillnessPct(100);
    setFreezeProgressPct(0);
    freezeAnchor1Ref.current = null;
    freezeAnchor2Ref.current = null;
    moveStreak1Ref.current = 0;
    moveStreak2Ref.current = 0;
    fallbackStateRef.current.movedInFreeze = false;

    const danceDurationMs = 4600 + Math.random() * 3400; // 4.6s - 8.0s before sudden stop
    subPhaseEndMsRef.current = nowMs + danceDurationMs;
    nextBeatMsRef.current = nowMs + 40;

    if (fromStatueBonus) {
      freezeClearsRef.current += 1;
      setFreezeClears(freezeClearsRef.current);
      score1Ref.current += 20;
      setScoreP1(score1Ref.current);
      if (playerCountRef.current === 2) {
        score2Ref.current += 20;
        setScoreP2(score2Ref.current);
      }
      setStatusBanner('✨ ¡ESTATUA PERFECTA +20! ¡A BAILAR!');
      soundFx.playResumeSuccess();
    } else {
      setStatusBanner('🎵 ¡BAILA AL RITMO DE LA MÚSICA!');
    }
  }, []);

  const enterFrozenSubPhase = useCallback((nowMs: number) => {
    phaseRef.current = 'FROZEN';
    setPhase('FROZEN');
    freezeStartedMsRef.current = nowMs;
    subPhaseEndMsRef.current = nowMs + (FREEZE_GRACE_SEC + FREEZE_HOLD_SEC) * 1000;
    freezeAnchor1Ref.current = null;
    freezeAnchor2Ref.current = null;
    moveStreak1Ref.current = 0;
    moveStreak2Ref.current = 0;
    fallbackStateRef.current.movedInFreeze = false;
    setStillnessPct(100);
    setFreezeProgressPct(0);
    setStatusBanner('🧊 ¡QUIETO! ¡NO TE MUEVAS!');
    soundFx.playPausePrompt();
  }, []);

  const startGameImmediate = useCallback(() => {
    const now = performance.now();
    score1Ref.current = 0;
    score2Ref.current = 0;
    freezeClearsRef.current = 0;
    recordedFinishRef.current = false;
    beatStepRef.current = 0;
    prevDanceSkel1Ref.current = null;
    prevDanceSkel2Ref.current = null;
    gameStartMsRef.current = now;

    setScoreP1(0);
    setScoreP2(0);
    setFreezeClears(0);
    lostByMovingRef.current = null;
    setLostByMoving(null);
    setUnlockedBadge(null);
    setRemainingSec(ROUND_SEC);
    enterDancingSubPhase(now, false);
  }, [enterDancingSubPhase]);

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

  useEffect(() => {
    const mappedStatus = isCountingDown
      ? 'COUNTDOWN'
      : phase === 'READY'
        ? 'READY'
        : phase === 'FINISHED'
          ? 'FINISHED'
          : 'PLAYING';
    onGameStateRef.current?.({
      game: 'moko-dance',
      status: mappedStatus,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: scoreP2,
      remainingSec,
      durationSec: ROUND_SEC,
      playerCount,
    });
  }, [phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSec, playerCount]);

  // Mount Three.js 3D Moko Dance World
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let world: MokoDanceWorld3D;
    try {
      world = new MokoDanceWorld3D(container, playerCountRef.current, () => {
        setWebglError(true);
      });
      worldRef.current = world;
    } catch {
      setWebglError(true);
      return;
    }

    const onResize = () => world.resize();
    window.addEventListener('resize', onResize);
    const unregister = registerMemoryCleanup(() => world.dispose());

    return () => {
      window.removeEventListener('resize', onResize);
      unregister();
      world.dispose();
      worldRef.current = null;
    };
  }, []);

  useEffect(() => {
    worldRef.current?.setPlayerCount(playerCount);
  }, [playerCount]);

  // Live telemetry subscription (mirrors player's skeleton immediately!)
  useEffect(() => {
    const ingest = (packet: TelemetryPacket | null) => {
      if (!packet) return;
      const now = performance.now();
      if (packet.playerSlot === 2) {
        telP2Ref.current = packet;
        if (packet.skeleton && packet.skeleton.length >= 11) {
          lastSkel2Ref.current = { pts: packet.skeleton, at: now };
        }
        return;
      }

      telP1Ref.current = packet;
      if (packet.skeleton && packet.skeleton.length >= 11) {
        lastSkel1Ref.current = { pts: packet.skeleton, at: now };
      }
      if (packet.p2?.skeleton && packet.p2.skeleton.length >= 11) {
        lastSkel2Ref.current = { pts: packet.p2.skeleton, at: now };
      }
    };

    ingest(liveTelemetryBus.getLatest(1));
    ingest(liveTelemetryBus.getLatest(2));
    return liveTelemetryBus.subscribeTelemetry(ingest);
  }, []);

  // Keyboard fallback & Smart TV remote controls
  useEffect(() => {
    const updateKey = (code: string, down: boolean) => {
      if (code === 'ArrowLeft' || code === 'KeyA') keysRef.current.left = down;
      if (code === 'ArrowRight' || code === 'KeyD') keysRef.current.right = down;
      if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') keysRef.current.up = down;
      if (code === 'ArrowDown' || code === 'KeyS') keysRef.current.down = down;
      if (down && phaseRef.current === 'FROZEN') {
        const elapsedFreeze = (performance.now() - freezeStartedMsRef.current) / 1000;
        if (elapsedFreeze > FREEZE_GRACE_SEC) {
          fallbackStateRef.current.movedInFreeze = true;
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          startGame();
        }
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      updateKey(e.code, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      updateKey(e.code, false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startGame]);

  // Main 60fps Game + Music + Real-Time 3D Pose Mirroring Loop
  useEffect(() => {
    let rafId = 0;
    let lastMs = performance.now();
    let lastUiRem = ROUND_SEC;
    let lastCamFlag = false;
    let lastUiSyncMs = 0;
    let lastSnapKey = '';

    const frame = (now: number) => {
      const frameMs = now - lastMs;
      const dtSec = Math.min(0.05, Math.max(0.004, frameMs / 1000));
      lastMs = now;

      const sk1 =
        lastSkel1Ref.current && now - lastSkel1Ref.current.at < 750
          ? lastSkel1Ref.current.pts
          : undefined;
      const sk2 =
        lastSkel2Ref.current && now - lastSkel2Ref.current.at < 750
          ? lastSkel2Ref.current.pts
          : undefined;

      const hasCamNow = Boolean(sk1);
      if (hasCamNow !== lastCamFlag) {
        lastCamFlag = hasCamNow;
        setCameraActive(hasCamNow);
      }

      // Keyboard fallback kinematics
      const ks = keysRef.current;
      const targetMoveX = (ks.right ? 1 : 0) - (ks.left ? 1 : 0);
      const targetArmsUp = ks.up ? 1 : 0;
      const targetCrouch = ks.down ? 1 : 0;
      fallbackStateRef.current.moveX +=
        (targetMoveX - fallbackStateRef.current.moveX) * Math.min(1, dtSec * 10);
      fallbackStateRef.current.armsUp +=
        (targetArmsUp - fallbackStateRef.current.armsUp) * Math.min(1, dtSec * 12);
      fallbackStateRef.current.crouch +=
        (targetCrouch - fallbackStateRef.current.crouch) * Math.min(1, dtSec * 12);

      const curPhase = phaseRef.current;
      const isActiveRound =
        curPhase === 'DANCING' || curPhase === 'FROZEN' || curPhase === 'CAUGHT_MOVING';

      if (isActiveRound && externalPausedRef.current) {
        gameStartMsRef.current += frameMs;
        subPhaseEndMsRef.current += frameMs;
        freezeStartedMsRef.current += frameMs;
        caughtUntilMsRef.current += frameMs;
        nextBeatMsRef.current += frameMs;
      }

      // Clock & Music & Freeze Dance rules when playing
      if (isActiveRound && !externalPausedRef.current) {
        const elapsedTotalSec = (now - gameStartMsRef.current) / 1000;
        const rem = Math.max(0, Math.ceil(ROUND_SEC - elapsedTotalSec));
        if (rem !== lastUiRem) {
          lastUiRem = rem;
          setRemainingSec(rem);
        }

        if (rem <= 0 && curPhase !== 'CAUGHT_MOVING') {
          finishRound(null);
        } else if (curPhase === 'DANCING') {
          // 1. Play upbeat funky music step every 230ms
          if (now >= nextBeatMsRef.current) {
            nextBeatMsRef.current = now + 230;
            beatStepRef.current += 1;
            soundFx.playFunkGrooveStep(beatStepRef.current);
          }

          // 2. Award Groove points for real dancing movement
          if (sk1) {
            if (prevDanceSkel1Ref.current && now - lastGrooveScore1MsRef.current > 360) {
              const delta1 = measureSkeletonMotion(prevDanceSkel1Ref.current, sk1);
              if (delta1 > 0.085) {
                lastGrooveScore1MsRef.current = now;
                score1Ref.current += delta1 > 0.22 ? 2 : 1;
                setScoreP1(score1Ref.current);
                prevDanceSkel1Ref.current = cloneSkeleton(sk1);
              }
            } else if (!prevDanceSkel1Ref.current) {
              prevDanceSkel1Ref.current = cloneSkeleton(sk1);
            }
          } else if (
            (Math.abs(targetMoveX) > 0 || targetArmsUp > 0 || targetCrouch > 0) &&
            now - lastGrooveScore1MsRef.current > 420
          ) {
            lastGrooveScore1MsRef.current = now;
            score1Ref.current += 1;
            setScoreP1(score1Ref.current);
          }

          if (playerCountRef.current === 2 && sk2) {
            if (prevDanceSkel2Ref.current && now - lastGrooveScore2MsRef.current > 360) {
              const delta2 = measureSkeletonMotion(prevDanceSkel2Ref.current, sk2);
              if (delta2 > 0.085) {
                lastGrooveScore2MsRef.current = now;
                score2Ref.current += delta2 > 0.22 ? 2 : 1;
                setScoreP2(score2Ref.current);
                prevDanceSkel2Ref.current = cloneSkeleton(sk2);
              }
            } else if (!prevDanceSkel2Ref.current) {
              prevDanceSkel2Ref.current = cloneSkeleton(sk2);
            }
          }

          // 3. Sudden music stop -> FREEZE!
          if (now >= subPhaseEndMsRef.current) {
            enterFrozenSubPhase(now);
          }
        } else if (curPhase === 'FROZEN') {
          const freezeElapsedSec = (now - freezeStartedMsRef.current) / 1000;
          const strictFrac = clamp01(
            (freezeElapsedSec - FREEZE_GRACE_SEC) / FREEZE_HOLD_SEC,
          );

          if (freezeElapsedSec >= FREEZE_GRACE_SEC) {
            // Capture anchor snapshot once reaction grace ends
            if (sk1 && !freezeAnchor1Ref.current) {
              freezeAnchor1Ref.current = cloneSkeleton(sk1);
            }
            if (sk2 && !freezeAnchor2Ref.current) {
              freezeAnchor2Ref.current = cloneSkeleton(sk2);
            }

            let maxMotion = 0;
            if (sk1 && freezeAnchor1Ref.current) {
              const m1 = measureSkeletonMotion(freezeAnchor1Ref.current, sk1);
              maxMotion = Math.max(maxMotion, m1);
              if (m1 > SHARP_SPIKE_THRESHOLD) {
                triggerCaughtMoving(1);
              } else if (m1 > MOVE_FAIL_THRESHOLD) {
                moveStreak1Ref.current += 1;
                if (moveStreak1Ref.current >= 3) triggerCaughtMoving(1);
              } else {
                moveStreak1Ref.current = Math.max(0, moveStreak1Ref.current - 1);
              }
            }

            if (
              playerCountRef.current === 2 &&
              sk2 &&
              freezeAnchor2Ref.current &&
              phaseRef.current === 'FROZEN'
            ) {
              const m2 = measureSkeletonMotion(freezeAnchor2Ref.current, sk2);
              maxMotion = Math.max(maxMotion, m2);
              if (m2 > SHARP_SPIKE_THRESHOLD) {
                triggerCaughtMoving(2);
              } else if (m2 > MOVE_FAIL_THRESHOLD) {
                moveStreak2Ref.current += 1;
                if (moveStreak2Ref.current >= 3) triggerCaughtMoving(2);
              } else {
                moveStreak2Ref.current = Math.max(0, moveStreak2Ref.current - 1);
              }
            }

            // Fallback keyboard movement check
            if (!sk1 && fallbackStateRef.current.movedInFreeze) {
              triggerCaughtMoving(1);
            }

            if (now - lastUiSyncMs > 70 && phaseRef.current === 'FROZEN') {
              lastUiSyncMs = now;
              const pct = Math.max(
                0,
                Math.min(100, Math.round((1 - maxMotion / MOVE_FAIL_THRESHOLD) * 100)),
              );
              setStillnessPct(pct);
              setFreezeProgressPct(Math.round(strictFrac * 100));
            }
          } else if (now - lastUiSyncMs > 70) {
            lastUiSyncMs = now;
            setFreezeProgressPct(0);
          }

          if (phaseRef.current === 'FROZEN' && now >= subPhaseEndMsRef.current) {
            enterDancingSubPhase(now, true);
          }
        } else if (curPhase === 'CAUGHT_MOVING') {
          if (now >= caughtUntilMsRef.current) {
            finishRound(lostByMovingRef.current ?? 1);
          }
        }

        const snapKey = `${score1Ref.current}:${score2Ref.current}:${rem}:${phaseRef.current}`;
        if (snapKey !== lastSnapKey) {
          lastSnapKey = snapKey;
          onGameStateRef.current?.({
            game: 'moko-dance',
            status: 'PLAYING',
            jumps: score1Ref.current,
            jumpsP2: score2Ref.current,
            remainingSec: rem,
            durationSec: ROUND_SEC,
            playerCount: playerCountRef.current,
          });
        }
      }

      // Render 3D Moko Stage & Real-Time Skeleton Pose Mirroring
      const p1Input: DancerInputState = {
        skeleton: sk1,
        fallbackMoveX: fallbackStateRef.current.moveX,
        fallbackArmsUp: fallbackStateRef.current.armsUp,
        fallbackCrouch: fallbackStateRef.current.crouch,
        isFrozenPhase: curPhase === 'FROZEN' || curPhase === 'CAUGHT_MOVING',
        isDancingActive: curPhase === 'DANCING',
      };
      const p2Input: DancerInputState | undefined =
        playerCountRef.current === 2
          ? {
              skeleton: sk2 ?? sk1,
              fallbackMoveX: -fallbackStateRef.current.moveX * 0.8,
              fallbackArmsUp: fallbackStateRef.current.armsUp,
              fallbackCrouch: fallbackStateRef.current.crouch,
              isFrozenPhase: curPhase === 'FROZEN' || curPhase === 'CAUGHT_MOVING',
              isDancingActive: curPhase === 'DANCING',
            }
          : undefined;

      worldRef.current?.render({
        p1: p1Input,
        p2: p2Input,
        beatPulse: beatStepRef.current,
        freezeIntensity: curPhase === 'FROZEN' ? 1 : 0,
        caughtFlash: curPhase === 'CAUGHT_MOVING' ? 1 : 0,
        nowMs: now,
        dtSec,
      });

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [
    enterDancingSubPhase,
    enterFrozenSubPhase,
    finishRound,
    triggerCaughtMoving,
  ]);

  const isPlayingOverlayHidden =
    phase === 'DANCING' || phase === 'FROZEN' || phase === 'CAUGHT_MOVING';

  return (
    <div
      className={`relative w-full overflow-hidden select-none bg-[#1E1B4B] ${
        fullscreenLayout ? 'h-full' : 'h-[620px] rounded-3xl border-4 border-[#FACC15]'
      }`}
    >
      {/* 3D WebGL Moko Dance Stage */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950 text-white p-6 text-center z-40">
          <div>
            <p className="font-display font-extrabold text-xl mb-2">
              No se pudo iniciar la pista 3D de Moko Dance
            </p>
            <p className="text-sm text-slate-300 mb-4">
              Recarga la página o verifica que tu navegador soporte WebGL.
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
      )}

      {/* Top HUD */}
      <div
        className={`relative z-20 p-3 sm:p-4 flex items-center justify-between gap-2 flex-wrap pointer-events-none ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="flex items-center gap-2 bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] border-[3px] border-white rounded-2xl px-3.5 py-1.5 shadow-[0_4px_0_#002280]">
            <BlueHudHead className="w-8 h-8" />
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-sky-200 leading-none">
                PUNTOS
              </div>
              <div className="font-cartoon font-extrabold text-white text-xl tabular-nums leading-tight">
                {scoreP1}
              </div>
            </div>
          </div>

          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-gradient-to-b from-[#FF4B33] to-[#C81E1E] border-[3px] border-white rounded-2xl px-3.5 py-1.5 shadow-[0_4px_0_#7F1D1D]">
              <RedHudHead className="w-8 h-8" />
              <div>
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-rose-200 leading-none">
                  ROJO J2
                </div>
                <div className="font-cartoon font-extrabold text-white text-xl tabular-nums leading-tight">
                  {scoreP2}
                </div>
              </div>
            </div>
          )}

          {freezeClears > 0 && (
            <div className="bg-[#FACC15] text-[#0F172A] font-cartoon font-extrabold text-xs sm:text-sm px-3 py-1.5 rounded-2xl border-2 border-white shadow-[0_3px_0_#B45309]">
              🧊 {freezeClears} Estatuas
            </div>
          )}
        </div>

        {/* Center Live Status Banner */}
        {isPlayingOverlayHidden && (
          <div
            className={`px-5 py-2 rounded-2xl border-[3px] border-white font-cartoon font-extrabold text-base sm:text-xl shadow-xl transition-transform duration-150 ${
              phase === 'CAUGHT_MOVING'
                ? 'bg-[#EF4444] text-white scale-110'
                : phase === 'FROZEN'
                  ? 'bg-[#0284C7] text-white scale-105'
                  : 'bg-[#7C3AED] text-white'
            }`}
          >
            {statusBanner}
          </div>
        )}

        <div className="flex items-center gap-2">
          <div
            className={`px-3 py-1.5 rounded-2xl border-2 border-white font-bold text-xs shadow ${
              cameraActive
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-amber-300'
            }`}
          >
            {cameraActive ? '📷 Cuerpo 1:1 activo' : '⌨️ Teclado activo'}
          </div>
          <div className="bg-[#0F172A] border-[3px] border-white rounded-2xl px-4 py-1.5 text-white font-mono tabular-nums font-extrabold text-lg shadow-lg">
            ⏱ {remainingSec}s
          </div>
        </div>
      </div>

      {/* Giant Freeze / Statue Indicator Overlay when music stops */}
      {(phase === 'FROZEN' || phase === 'CAUGHT_MOVING') && (
        <div className="pointer-events-none absolute inset-x-0 top-20 z-20 flex flex-col items-center gap-2 px-4">
          <div
            className={`inline-flex items-center gap-2.5 px-6 py-3 rounded-3xl border-4 border-white shadow-2xl ${
              phase === 'CAUGHT_MOVING'
                ? 'bg-[#DC2626] text-white animate-bounce'
                : 'bg-[#0369A1] text-white'
            }`}
          >
            {phase === 'CAUGHT_MOVING' ? (
              <VolumeX className="w-7 h-7" />
            ) : (
              <Snowflake className="w-7 h-7 animate-spin" />
            )}
            <span className="font-cartoon text-2xl sm:text-4xl font-extrabold tracking-wide">
              {phase === 'CAUGHT_MOVING' ? '¡TE MOVISTE!' : '¡QUIETO! ¡ESTATUA!'}
            </span>
          </div>

          {phase === 'FROZEN' && (
            <div className="w-64 sm:w-80 bg-slate-950/90 border-2 border-sky-300 rounded-2xl p-2.5 shadow-xl space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-extrabold text-sky-200">
                <span>QUIETUD</span>
                <span className="tabular-nums">{stillnessPct}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    stillnessPct > 65
                      ? 'bg-emerald-400'
                      : stillnessPct > 35
                        ? 'bg-amber-400'
                        : 'bg-red-500'
                  }`}
                  style={{ width: `${stillnessPct}%` }}
                />
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-300 transition-all duration-75"
                  style={{ width: `${freezeProgressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Music Groove Footer Bar while dancing */}
      {!fullscreenLayout && phase === 'DANCING' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-4">
          <div className="inline-flex items-center gap-2 bg-slate-950/85 border-2 border-fuchsia-400 rounded-full px-4 py-1.5 text-xs font-extrabold text-fuchsia-200 shadow-lg">
            <Volume2 className="w-4 h-4 text-fuchsia-400 animate-pulse" />
            <span>Mueve brazos, cadera o salta: ¡Moko te imita en tiempo real!</span>
          </div>
        </div>
      )}

      <GameCountdownOverlay seconds={countdownSec} />

      {/* READY / FINISHED Modal (Solid cards, zero backdrop-blur over WebGL) */}
      {(phase === 'READY' || (phase === 'FINISHED' && !onGameStateChange)) && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center space-y-5 shadow-[0_12px_0_#002B80]">
            <div className="inline-flex items-center gap-2 bg-[#1166FF] text-white font-cartoon font-extrabold text-sm px-4 py-1.5 rounded-full border-2 border-white shadow">
              <Music className="w-4 h-4" />
              {phase === 'READY' ? 'MOKO DANCE 3D' : lostByMoving ? '¡ESTATUA ROTA!' : '¡FIN DEL BAILE!'}
            </div>

            {phase === 'READY' ? (
              <>
                <h2 className="font-cartoon text-3xl font-extrabold text-slate-900">
                  ¡Baila y Quédate Quieto!
                </h2>
                <p className="text-sm text-slate-700 leading-relaxed font-medium">
                  Nuestro Moko 3D imita cada postura de tu cuerpo al instante.{' '}
                  <strong>Baila mientras suene la música</strong> y{' '}
                  <strong>quédate completamente quieto</strong> en cuanto pare: ¡si te mueves pierdes!
                </p>

                {bestScore > 0 && (
                  <div className="text-xs font-extrabold text-amber-700 bg-amber-100 border border-amber-300 rounded-xl py-1.5 px-3 inline-block">
                    ★ Tu récord: {bestScore} pts
                  </div>
                )}

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(1)}
                    className={`px-4 py-2 rounded-2xl text-xs font-extrabold border-2 cursor-pointer ${
                      playerCount === 1
                        ? 'bg-[#1166FF] text-white border-[#0033AA]'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    1 Jugador (Solo)
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(2)}
                    className={`px-4 py-2 rounded-2xl text-xs font-extrabold border-2 inline-flex items-center gap-1 cursor-pointer ${
                      playerCount === 2
                        ? 'bg-[#F03A17] text-white border-[#991B1B]'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />2 Jugadores
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-center gap-3">
                  {lostByMoving ? (
                    <Snowflake className="w-10 h-10 text-sky-500" />
                  ) : (
                    <Trophy className="w-10 h-10 text-amber-500" />
                  )}
                  <span className="font-cartoon text-3xl font-extrabold text-slate-900">
                    {lostByMoving
                      ? playerCount === 2
                        ? `¡Gana ${lostByMoving === 1 ? 'Rojo (J2)' : 'Azul (J1)'}!`
                        : '¡Te moviste al parar!'
                      : playerCount === 1
                        ? '¡Campeón del Baile!'
                        : scoreP1 >= scoreP2
                          ? '¡Estrella Azul!'
                          : '¡Estrella Roja!'}
                  </span>
                </div>

                {playerCount === 1 ? (
                  <div className="bg-blue-50 border-2 border-blue-300 rounded-2xl p-3 text-center">
                    <div className="text-xs font-extrabold text-blue-700">
                      Puntuación final ({freezeClears} estatuas superadas)
                    </div>
                    <div className="font-cartoon text-4xl font-extrabold text-slate-900 tabular-nums">
                      {scoreP1}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="bg-blue-50 border-2 border-blue-300 rounded-2xl p-3">
                      <div className="text-xs font-extrabold text-blue-700">Azul (J1)</div>
                      <div className="font-cartoon text-3xl font-extrabold text-slate-900 tabular-nums">
                        {scoreP1}
                      </div>
                    </div>
                    <div className="bg-red-50 border-2 border-red-300 rounded-2xl p-3">
                      <div className="text-xs font-extrabold text-red-700">Rojo (J2)</div>
                      <div className="font-cartoon text-3xl font-extrabold text-slate-900 tabular-nums">
                        {scoreP2}
                      </div>
                    </div>
                  </div>
                )}

                {unlockedBadge && (
                  <div className="bg-amber-100 border-2 border-amber-400 rounded-2xl px-3 py-2 text-xs font-extrabold text-amber-900">
                    🏅 ¡Nuevo logro desbloqueado: {unlockedBadge}!
                  </div>
                )}
              </>
            )}

            <button
              type="button"
              onClick={startGame}
              className="w-full h-12 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white font-cartoon font-extrabold text-lg border-2 border-[#FACC15] shadow-[0_4px_0_#002280] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              {phase === 'READY' ? '¡A BAILAR!' : 'BAILAR OTRA VEZ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
