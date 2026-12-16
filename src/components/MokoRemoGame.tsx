import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Pause, Play, RotateCcw, Star, Trophy, User, Users, Waves } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import {
  drawPaperBackdrop,
  drawPaperCanoeAndMoko,
  drawPaperLogObstacle,
  drawPaperRiverAndBanks,
  drawPaperStarBuoy,
  drawPaperTurboCurrent,
  drawSplashParticles,
  type RiverSplashParticle,
} from '../games/mokoRemo/canoeCanvasArt';
import type { GameStateSnapshot, MiniSkeletonPoint, TelemetryPacket } from '../types/game';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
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
type RiverItemKind = 'star' | 'turbo' | 'log';

interface RiverItem {
  id: number;
  kind: RiverItemKind;
  xNorm: number; // 0..1.15 horizontal across canvas
  playerSlot: 1 | 2;
  subLane: 0 | 1 | 2; // 3 lanes per river stream
  active: boolean;
}

interface CanoePlayerRuntime {
  score: number;
  subLane: number; // smoothed 0..2
  targetLane: 0 | 1 | 2;
  speed: number; // px/s forward boost
  paddlePhase: number;
  paddleSide: -1 | 1;
  boostTimer: number;
  bonkTimer: number;
  lastStrokeSide: 'L' | 'R' | null;
  lastStrokeAt: number;
  prevLeftY: number | null;
  prevRightY: number | null;
  lastActionTick: number;
}

const ROUND_SEC = 45;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createInitialCanoe(): CanoePlayerRuntime {
  return {
    score: 0,
    subLane: 1,
    targetLane: 1,
    speed: 220,
    paddlePhase: 0,
    paddleSide: 1,
    boostTimer: 0,
    bonkTimer: 0,
    lastStrokeSide: null,
    lastStrokeAt: 0,
    prevLeftY: null,
    prevRightY: null,
    lastActionTick: 0,
  };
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [distanceM, setDistanceM] = useState(0);
  const [bestScore, setBestScore] = useState(
    () => loadMokoProgress().records['moko-remo']?.bestScore ?? 0,
  );
  const [banner, setBanner] = useState<{
    text: string;
    tone: 'gold' | 'cyan' | 'red' | 'green';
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

  const p1Ref = useRef<CanoePlayerRuntime>(createInitialCanoe());
  const p2Ref = useRef<CanoePlayerRuntime>(createInitialCanoe());
  const itemsRef = useRef<RiverItem[]>([]);
  const particlesRef = useRef<RiverSplashParticle[]>([]);
  const nextItemIdRef = useRef(1);
  const spawnTimerRef = useRef(0.5);
  const scrollDistRef = useRef(0);
  const remainingRef = useRef(ROUND_SEC);
  const cpuThinkRef = useRef(0);
  const recordedFinishRef = useRef(false);
  const bannerTimerRef = useRef<number | null>(null);

  const showBanner = useCallback(
    (text: string, tone: 'gold' | 'cyan' | 'red' | 'green', ms = 850) => {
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
      const total =
        p1Ref.current.score + (playerCountRef.current === 2 ? p2Ref.current.score : 0);
      const res = recordMokoGameResult({
        game: 'moko-remo',
        score: total,
        playerCount: playerCountRef.current,
      });
      setBestScore(res.progress.records['moko-remo']?.bestScore ?? total);
      soundFx.playRoundFinish();
      onGameStateRef.current?.({
        game: 'moko-remo',
        status: 'FINISHED',
        jumps: p1Ref.current.score,
        jumpsP2: playerCountRef.current === 2 ? p2Ref.current.score : undefined,
        remainingSec: 0,
        durationSec: ROUND_SEC,
        playerCount: playerCountRef.current,
      });
    }
  }, []);

  const triggerPaddleStroke = useCallback(
    (slot: 1 | 2, side: 'L' | 'R') => {
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      const runtime = slot === 1 ? p1Ref.current : p2Ref.current;
      const now = performance.now();
      const alternated = runtime.lastStrokeSide !== side;
      runtime.lastStrokeSide = side;
      runtime.paddleSide = side === 'L' ? -1 : 1;
      runtime.paddlePhase = Math.PI * 0.9;
      runtime.lastStrokeAt = now;
      runtime.speed = Math.min(540, runtime.speed + (alternated ? 95 : 42));

      if (alternated) {
        runtime.score += 1;
        if (slot === 1) setScoreP1(runtime.score);
        else setScoreP2(runtime.score);
        soundFx.playUpcoming();
      }

      // Check 2-player sync bonus!
      if (
        playerCountRef.current === 2 &&
        Math.abs(p1Ref.current.lastStrokeAt - p2Ref.current.lastStrokeAt) < 260 &&
        p1Ref.current.lastStrokeAt > 0 &&
        p2Ref.current.lastStrokeAt > 0
      ) {
        p1Ref.current.boostTimer = Math.max(p1Ref.current.boostTimer, 1.1);
        p2Ref.current.boostTimer = Math.max(p2Ref.current.boostTimer, 1.1);
      }
    },
    [],
  );

  const shiftLane = useCallback((slot: 1 | 2, delta: -1 | 1) => {
    if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
    const runtime = slot === 1 ? p1Ref.current : p2Ref.current;
    runtime.targetLane = clamp(runtime.targetLane + delta, 0, 2) as 0 | 1 | 2;
  }, []);

  const startGameImmediate = useCallback(() => {
    p1Ref.current = createInitialCanoe();
    p2Ref.current = createInitialCanoe();
    itemsRef.current = [];
    particlesRef.current = [];
    nextItemIdRef.current = 1;
    spawnTimerRef.current = 0.45;
    scrollDistRef.current = 0;
    remainingRef.current = ROUND_SEC;
    cpuThinkRef.current = 0;
    recordedFinishRef.current = false;

    setScoreP1(0);
    setScoreP2(0);
    setDistanceM(0);
    setRemainingSec(ROUND_SEC);
    setBanner(null);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    soundFx.playCountdownTick();

    onGameStateRef.current?.({
      game: 'moko-remo',
      status: 'PLAYING',
      jumps: 0,
      jumpsP2: playerCountRef.current === 2 ? 0 : undefined,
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
      jumps: p1Ref.current.score,
      jumpsP2: playerCount === 2 ? p2Ref.current.score : undefined,
      remainingSec: Math.max(0, Math.ceil(remainingRef.current)),
      durationSec: ROUND_SEC,
      playerCount,
    });
  }, [playerCount, isCountingDown, countdownSec, phase]);

  // Keyboard & TV Remote Controls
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
      if (e.code === 'KeyA') {
        e.preventDefault();
        triggerPaddleStroke(1, 'L');
      } else if (e.code === 'KeyD') {
        e.preventDefault();
        triggerPaddleStroke(1, 'R');
      } else if (e.code === 'KeyW') {
        e.preventDefault();
        shiftLane(1, -1);
      } else if (e.code === 'KeyS') {
        e.preventDefault();
        shiftLane(1, 1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        triggerPaddleStroke(isDual ? 2 : 1, 'L');
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        triggerPaddleStroke(isDual ? 2 : 1, 'R');
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        shiftLane(isDual ? 2 : 1, -1);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        shiftLane(isDual ? 2 : 1, 1);
      } else if (e.code === 'Space') {
        e.preventDefault();
        triggerPaddleStroke(1, p1Ref.current.lastStrokeSide === 'L' ? 'R' : 'L');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shiftLane, startGame, togglePause, triggerPaddleStroke]);

  // Main Paper-Craft 2D Render & Physics Loop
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

    const spawnSplashes = (x: number, y: number, color: string, count: number) => {
      const arr = particlesRef.current;
      for (let i = 0; i < count; i++) {
        if (arr.length > 80) arr.shift();
        arr.push({
          x,
          y,
          vx: (Math.random() - 0.65) * 160,
          vy: (Math.random() - 0.5) * 150,
          r: 4 + Math.random() * 6,
          color,
          life: 0.45 + Math.random() * 0.25,
          maxLife: 0.65,
        });
      }
    };

    const readMotionForPlayer = (slot: 1 | 2, now: number) => {
      const runtime = slot === 1 ? p1Ref.current : p2Ref.current;
      const skel = slot === 1 ? skelP1Ref.current : skelP2Ref.current;
      const pkt = telP1Ref.current;
      const activeActions =
        slot === 1
          ? pkt?.activeActions ?? []
          : telP2Ref.current?.activeActions ?? pkt?.p2?.activeActions ?? [];
      const lane =
        slot === 1
          ? pkt?.lane
          : telP2Ref.current?.lane ?? pkt?.p2?.lane;

      // 1. Skeleton wrist rowing detection (indices 5=leftWrist, 6=rightWrist)
      if (skel && now - skel.at < 450 && skel.pts.length >= 7) {
        const lw = skel.pts[5];
        const rw = skel.pts[6];
        if (lw && lw.v > 0.25) {
          if (runtime.prevLeftY !== null && lw.y - runtime.prevLeftY > 0.038 && now - runtime.lastActionTick > 190) {
            runtime.lastActionTick = now;
            triggerPaddleStroke(slot, 'L');
          }
          runtime.prevLeftY = lw.y;
        }
        if (rw && rw.v > 0.25) {
          if (runtime.prevRightY !== null && rw.y - runtime.prevRightY > 0.038 && now - runtime.lastActionTick > 190) {
            runtime.lastActionTick = now;
            triggerPaddleStroke(slot, 'R');
          }
          runtime.prevRightY = rw.y;
        }
      }

      // 2. Lane steering via body lean
      if (lane === 'MOVE_LEFT') runtime.targetLane = 0;
      else if (lane === 'CENTER') runtime.targetLane = 1;
      else if (lane === 'MOVE_RIGHT') runtime.targetLane = 2;

      // 3. Fallback action rowing (HANDS_UP / PUNCH / RUN_IN_PLACE)
      if (
        (activeActions.includes('HANDS_UP') ||
          activeActions.includes('PUNCH') ||
          activeActions.includes('RUN_IN_PLACE')) &&
        now - runtime.lastActionTick > 260
      ) {
        runtime.lastActionTick = now;
        triggerPaddleStroke(slot, runtime.lastStrokeSide === 'L' ? 'R' : 'L');
      }
    };

    let rafId = 0;
    let prevMs = performance.now();
    let uiSyncAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevMs) / 1000));
      prevMs = now;
      const timeSec = now / 1000;

      const riverTopY = canvasH * 0.36;
      const riverBottomY = canvasH * 0.92;
      const isDual = playerCountRef.current === 2;

      const laneToY = (slot: 1 | 2, laneVal: number) => {
        const bandTop = isDual ? (slot === 1 ? riverTopY + 14 : (riverTopY + riverBottomY) * 0.5 + 10) : riverTopY + 24;
        const bandBot = isDual ? (slot === 1 ? (riverTopY + riverBottomY) * 0.5 - 10 : riverBottomY - 14) : riverBottomY - 24;
        return bandTop + ((laneVal + 0.5) / 3) * (bandBot - bandTop);
      };

      const isRunning = phaseRef.current === 'PLAYING' && !externalPausedRef.current;

      if (isRunning) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        if (remainingRef.current <= 0) {
          setRemainingSec(0);
          finishGame();
        } else {
          readMotionForPlayer(1, now);
          if (isDual) {
            readMotionForPlayer(2, now);
          } else {
            // Friendly CPU rival canoe in 1P
            const p2 = p2Ref.current;
            cpuThinkRef.current -= dt;
            if (cpuThinkRef.current <= 0) {
              cpuThinkRef.current = 0.48 + Math.random() * 0.35;
              p2.paddleSide = p2.paddleSide === -1 ? 1 : -1;
              p2.paddlePhase = Math.PI * 0.85;
              p2.speed = 235 + Math.random() * 55;
              const upcoming = itemsRef.current.find((it) => it.active && it.playerSlot === 1 && it.xNorm > 0.25 && it.xNorm < 0.72);
              if (upcoming && upcoming.kind === 'star') {
                p2.targetLane = upcoming.subLane;
              } else if (Math.random() < 0.4) {
                p2.targetLane = clamp(p2.targetLane + (Math.random() < 0.5 ? -1 : 1), 0, 2) as 0 | 1 | 2;
              }
            }
          }

          const updateCanoe = (c: CanoePlayerRuntime) => {
            c.subLane += (c.targetLane - c.subLane) * Math.min(1, dt * 11);
            const floorSpeed = c.boostTimer > 0 ? 370 : 195;
            c.speed = Math.max(floorSpeed, c.speed - dt * 110);
            c.boostTimer = Math.max(0, c.boostTimer - dt);
            c.bonkTimer = Math.max(0, c.bonkTimer - dt);
            c.paddlePhase = Math.max(0, c.paddlePhase - dt * 5.2);
          };

          updateCanoe(p1Ref.current);
          updateCanoe(p2Ref.current);

          const avgSpeed = isDual
            ? (p1Ref.current.speed + p2Ref.current.speed) * 0.5
            : p1Ref.current.speed;
          scrollDistRef.current += avgSpeed * dt;

          // Spawn Stars, Turbos & Floating Logs
          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0) {
            spawnTimerRef.current = 0.78 + Math.random() * 0.42;
            const roll = Math.random();
            const kind: RiverItemKind = roll < 0.52 ? 'star' : roll < 0.72 ? 'turbo' : 'log';
            const lane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
            itemsRef.current.push({
              id: nextItemIdRef.current++,
              kind,
              xNorm: 1.08,
              playerSlot: 1,
              subLane: lane,
              active: true,
            });
            if (isDual) {
              itemsRef.current.push({
                id: nextItemIdRef.current++,
                kind,
                xNorm: 1.08,
                playerSlot: 2,
                subLane: lane,
                active: true,
              });
            }
          }

          // Advance & collide items
          const p1ScreenX = canvasW * 0.24;
          const p2ScreenX = isDual ? canvasW * 0.24 : canvasW * 0.21;
          const items = itemsRef.current;

          for (let i = items.length - 1; i >= 0; i--) {
            const it = items[i];
            if (!it.active) {
              items.splice(i, 1);
              continue;
            }
            const refSpeed = it.playerSlot === 2 && isDual ? p2Ref.current.speed : p1Ref.current.speed;
            it.xNorm -= (refSpeed * dt) / Math.max(640, canvasW);

            const targetCanoe = it.playerSlot === 2 && isDual ? p2Ref.current : p1Ref.current;
            const canoeX = it.playerSlot === 2 && isDual ? p2ScreenX : p1ScreenX;
            const ix = it.xNorm * canvasW;
            const iy = laneToY(it.playerSlot, it.subLane);
            const cy = laneToY(it.playerSlot, targetCanoe.subLane);

            if (Math.abs(ix - canoeX) < 54 && Math.abs(iy - cy) < 34) {
              it.active = false;
              if (it.kind === 'star') {
                targetCanoe.score += 5;
                if (it.playerSlot === 2 && isDual) setScoreP2(targetCanoe.score);
                else setScoreP1(targetCanoe.score);
                soundFx.playHit();
                spawnSplashes(ix, iy, '#FDE047', 12);
                showBanner('¡ESTRELLA! +5', 'gold', 650);
              } else if (it.kind === 'turbo') {
                targetCanoe.boostTimer = 2.1;
                targetCanoe.speed = 500;
                targetCanoe.score += 3;
                if (it.playerSlot === 2 && isDual) setScoreP2(targetCanoe.score);
                else setScoreP1(targetCanoe.score);
                soundFx.playJumpBoing();
                spawnSplashes(ix, iy, '#A7F3D0', 14);
                showBanner('¡CORRIENTE TURBO! +3', 'cyan', 700);
              } else {
                targetCanoe.bonkTimer = 0.6;
                targetCanoe.speed = 130;
                soundFx.playPausePrompt();
                spawnSplashes(ix, iy, '#FDBA74', 10);
                showBanner('¡TRONCO! Esquiva con ↑ ↓', 'red', 750);
              }
            } else if (it.xNorm < -0.15) {
              it.active = false;
            }
          }
        }
      }

      // Particles update
      const parts = particlesRef.current;
      for (let i = parts.length - 1; i >= 0; i--) {
        const pt = parts[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) parts.splice(i, 1);
      }

      // Draw Scene (Paper Craft Layers)
      ctx.clearRect(0, 0, canvasW, canvasH);
      drawPaperBackdrop(ctx, canvasW, canvasH, scrollDistRef.current, timeSec);
      drawPaperRiverAndBanks(
        ctx,
        canvasW,
        canvasH,
        scrollDistRef.current,
        timeSec,
        riverTopY,
        riverBottomY,
        isDual,
      );

      // Draw River Items
      const itemScale = Math.max(0.75, Math.min(1.15, canvasW / 1280));
      for (const it of itemsRef.current) {
        if (!it.active) continue;
        const ix = it.xNorm * canvasW;
        const iy = laneToY(it.playerSlot, it.subLane);
        if (it.kind === 'star') {
          drawPaperStarBuoy(ctx, ix, iy, 22 * itemScale, timeSec);
        } else if (it.kind === 'turbo') {
          drawPaperTurboCurrent(ctx, ix, iy, 88 * itemScale, 36 * itemScale, timeSec);
        } else {
          drawPaperLogObstacle(ctx, ix, iy, 22 * itemScale, timeSec);
        }
      }

      // Draw Canoes
      const canoeScale = Math.max(0.72, Math.min(1.18, canvasW / 1180));
      const p1Y = laneToY(1, p1Ref.current.subLane);
      const p1Tilt = clamp((p1Ref.current.targetLane - p1Ref.current.subLane) * 0.16, -0.25, 0.25);

      if (isDual) {
        const p2Y = laneToY(2, p2Ref.current.subLane);
        const p2Tilt = clamp((p2Ref.current.targetLane - p2Ref.current.subLane) * 0.16, -0.25, 0.25);
        drawPaperCanoeAndMoko(ctx, {
          x: canvasW * 0.24,
          y: p2Y,
          scale: canoeScale * 0.92,
          tilt: p2Tilt,
          paddleAngle: Math.sin(p2Ref.current.paddlePhase) * 0.72,
          paddleSide: p2Ref.current.paddleSide,
          isPlayerTwo: true,
          boostTimer: p2Ref.current.boostTimer,
          bonkTimer: p2Ref.current.bonkTimer,
          time: timeSec,
        });
      } else {
        // Rival CPU canoe slightly ahead/behind for fun visual race
        const rivalOffset = Math.sin(timeSec * 0.7) * 55;
        drawPaperCanoeAndMoko(ctx, {
          x: canvasW * 0.21 + rivalOffset,
          y: laneToY(1, p2Ref.current.subLane) - 34,
          scale: canoeScale * 0.82,
          tilt: 0,
          paddleAngle: Math.sin(p2Ref.current.paddlePhase) * 0.72,
          paddleSide: p2Ref.current.paddleSide,
          isPlayerTwo: true,
          boostTimer: 0,
          bonkTimer: 0,
          time: timeSec,
        });
      }

      drawPaperCanoeAndMoko(ctx, {
        x: canvasW * 0.24,
        y: p1Y,
        scale: canoeScale * (isDual ? 0.92 : 1),
        tilt: p1Tilt,
        paddleAngle: Math.sin(p1Ref.current.paddlePhase) * 0.72,
        paddleSide: p1Ref.current.paddleSide,
        isPlayerTwo: false,
        boostTimer: p1Ref.current.boostTimer,
        bonkTimer: p1Ref.current.bonkTimer,
        time: timeSec,
      });

      drawSplashParticles(ctx, particlesRef.current);

      uiSyncAccum += dt;
      if (isRunning && uiSyncAccum >= 0.2) {
        uiSyncAccum = 0;
        const secLeft = Math.max(0, Math.ceil(remainingRef.current));
        setRemainingSec(secLeft);
        setDistanceM(Math.round(scrollDistRef.current / 18));
        onGameStateRef.current?.({
          game: 'moko-remo',
          status: 'PLAYING',
          jumps: p1Ref.current.score,
          jumpsP2: isDual ? p2Ref.current.score : undefined,
          remainingSec: secLeft,
          durationSec: ROUND_SEC,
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
  }, [finishGame, showBanner, triggerPaddleStroke]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const slot: 1 | 2 = playerCount === 2 && ny > 0.62 ? 2 : 1;
    triggerPaddleStroke(slot, nx < 0.5 ? 'L' : 'R');

    // Also allow tapping upper/lower part of lane to steer
    if (playerCount === 1) {
      if (ny < 0.5) p1Ref.current.targetLane = 0;
      else if (ny < 0.72) p1Ref.current.targetLane = 1;
      else p1Ref.current.targetLane = 2;
    }
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handleCanvasPointerDown}
      className={
        fullscreenLayout
          ? 'relative w-full h-full bg-[#7DD3FC] overflow-hidden select-none touch-none'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-[#FFFDF5] bg-[#7DD3FC] shadow-2xl select-none touch-none'
      }
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top Arcade HUD */}
      <div
        className={`pointer-events-none absolute top-2.5 inset-x-3 sm:top-4 sm:inset-x-6 z-20 flex items-start justify-between gap-2 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="bg-[#0044CC] border-[3px] border-[#FFFDF5] rounded-2xl px-3 py-1.5 shadow-[0_4px_0_#002280] flex items-center gap-2 text-white">
            <BlueHudHead className="w-7 h-7" />
            <div>
              <div className="text-[10px] font-extrabold text-sky-200 leading-none">J1 AZUL</div>
              <div className="font-mono tabular-nums text-xl font-black text-[#FDE047] leading-tight">
                {scoreP1}
              </div>
            </div>
          </div>

          {playerCount === 2 && (
            <div className="bg-[#DC2626] border-[3px] border-[#FFFDF5] rounded-2xl px-3 py-1.5 shadow-[0_4px_0_#7F1D1D] flex items-center gap-2 text-white">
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

        {/* Center Logo & Distance */}
        <div className="hidden sm:flex items-center gap-2 bg-[#FFFDF5] border-[3px] border-[#0EA5E9] rounded-2xl px-4 py-1.5 shadow-[0_4px_0_#0369A1] text-[#0369A1]">
          <Waves className="w-5 h-5 text-[#0EA5E9]" />
          <span className="font-cartoon text-lg font-black">MOKO REMO</span>
          <span className="font-mono tabular-nums text-xs font-extrabold text-slate-500">
            {distanceM} m
          </span>
        </div>

        {/* Timer + Pause */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="bg-[#FFFDF5] border-[3px] border-[#0044CC] rounded-2xl px-3 py-1.5 shadow-[0_4px_0_#002280] text-[#0033AA] font-mono tabular-nums text-lg font-black">
            {remainingSec}s
          </div>
          {(phase === 'PLAYING' || phase === 'PAUSED') && (
            <button
              type="button"
              onClick={togglePause}
              aria-label={phase === 'PAUSED' ? 'Reanudar' : 'Pausar'}
              className="w-10 h-10 rounded-2xl bg-[#FACC15] border-[3px] border-[#FFFDF5] shadow-[0_4px_0_#B45309] text-slate-950 flex items-center justify-center cursor-pointer"
            >
              {phase === 'PAUSED' ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
            </button>
          )}
        </div>
      </div>

      {/* Live Action Callout Banner */}
      {banner && phase === 'PLAYING' && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-20">
          <div
            className={`px-4 py-1.5 rounded-2xl border-[3px] border-white font-cartoon font-bold text-sm sm:text-base shadow-lg ${
              banner.tone === 'gold'
                ? 'bg-[#FACC15] text-slate-950'
                : banner.tone === 'cyan'
                  ? 'bg-[#06B6D4] text-white'
                  : banner.tone === 'red'
                    ? 'bg-[#EF4444] text-white'
                    : 'bg-[#22C55E] text-white'
            }`}
          >
            {banner.text}
          </div>
        </div>
      )}

      {/* Touch / TV Lane & Paddle Quick Buttons during PLAYING */}
      {phase === 'PLAYING' && !externalPaused && (
        <div className="absolute bottom-3 inset-x-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                shiftLane(1, -1);
              }}
              aria-label="Subir carril"
              className="h-11 w-11 rounded-2xl bg-[#0044CC]/90 border-2 border-white text-white flex items-center justify-center shadow cursor-pointer"
            >
              <ArrowUp className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                shiftLane(1, 1);
              }}
              aria-label="Bajar carril"
              className="h-11 w-11 rounded-2xl bg-[#0044CC]/90 border-2 border-white text-white flex items-center justify-center shadow cursor-pointer"
            >
              <ArrowDown className="w-5 h-5" />
            </button>
          </div>

          <div className="hidden md:block bg-slate-950/70 text-white text-xs font-bold px-3 py-1.5 rounded-xl">
            Alterna brazos (o ← →) para remar · Inclínate (o ↑ ↓) para esquivar troncos
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerPaddleStroke(1, 'L');
              }}
              className="h-11 px-3 rounded-2xl bg-[#FACC15] border-2 border-white text-slate-950 font-cartoon font-bold text-xs shadow cursor-pointer"
            >
              Remo Izq
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerPaddleStroke(1, 'R');
              }}
              className="h-11 px-3 rounded-2xl bg-[#FACC15] border-2 border-white text-slate-950 font-cartoon font-bold text-xs shadow cursor-pointer"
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

      {/* READY Start Modal */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-[#061529]/70 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[5px] border-[#0EA5E9] rounded-[32px] p-6 sm:p-8 max-w-md w-full text-center shadow-[0_12px_0_#0369A1] space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-[#0EA5E9] border-[3px] border-white shadow-[0_5px_0_#0369A1] flex items-center justify-center text-white">
              <Waves className="w-9 h-9" />
            </div>
            <h2 className="font-cartoon text-3xl font-black text-[#0369A1]">
              ¡Moko Remo! (Paper Craft)
            </h2>
            <p className="text-sm text-slate-600 font-semibold leading-relaxed">
              Rema alternando los brazos para acelerar la canoa, recoge estrellas doradas y esquiva los troncos inclinándote.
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
              className="w-full h-14 rounded-2xl bg-gradient-to-b from-[#4ADE80] to-[#16A34A] hover:brightness-105 text-white font-cartoon font-black text-xl border-[3px] border-white shadow-[0_6px_0_#15803D] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Play className="w-6 h-6 fill-white" />
              ¡A REMAR!
            </button>
          </div>
        </div>
      )}

      {/* PAUSED Overlay */}
      {phase === 'PAUSED' && !externalPaused && (
        <div className="absolute inset-0 z-30 bg-[#061529]/75 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[4px] border-[#0EA5E9] rounded-3xl p-6 max-w-sm w-full text-center space-y-4">
            <h3 className="font-cartoon text-2xl font-black text-[#0369A1]">Juego en Pausa</h3>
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

      {/* Standalone FINISHED Modal (when not controlled by TvScreenMode) */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-30 bg-[#061529]/75 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[5px] border-[#0EA5E9] rounded-[32px] p-6 max-w-md w-full text-center shadow-[0_12px_0_#0369A1] space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FACC15] flex items-center justify-center">
              <Trophy className="w-8 h-8 text-amber-900" />
            </div>
            <h2 className="font-cartoon text-3xl font-black text-[#0369A1]">¡Meta Alcanzada!</h2>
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
