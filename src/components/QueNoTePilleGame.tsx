import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Trophy, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, LanePosition, TelemetryPacket } from '../types/game';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { getPerformanceTier } from '../utils/deviceProfile';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface QueNoTePilleGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'FINISHED';
type HazardKind = 'boulder' | 'log' | 'coin';

interface TrackObstacle {
  id: number;
  kind: HazardKind;
  lane: 0 | 1 | 2;
  progress: number; // 0 (horizon) -> 1 (player plane)
  speed: number;
  spin: number;
  resolved: boolean;
}

interface RunnerState {
  id: 1 | 2;
  isCpu: boolean;
  lane: 0 | 1 | 2;
  x: number;
  jumpOffset: number;
  vy: number;
  score: number;
  hearts: number;
  invulnTimer: number;
  lastJumpSeq: number | null;
  lastLane: LanePosition;
  cpuTimer: number;
}

const ROUND_SEC = 45;
const LANE_RATIOS = [0.26, 0.5, 0.74];

function laneToIdx(lane: LanePosition): 0 | 1 | 2 {
  if (lane === 'MOVE_LEFT') return 0;
  if (lane === 'MOVE_RIGHT') return 2;
  return 1;
}

export function QueNoTePilleGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: QueNoTePilleGameProps) {
  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [heartsP1, setHeartsP1] = useState(3);
  const [heartsP2, setHeartsP2] = useState(3);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<Phase>('READY');
  const telP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const telP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);
  externalPausedRef.current = externalPaused;

  const obstaclesRef = useRef<TrackObstacle[]>([]);
  const nextIdRef = useRef(1);
  const spawnTimerRef = useRef(0.5);
  const startTimeRef = useRef(0);
  const shakeTimerRef = useRef(0);
  const recordedFinishRef = useRef(false);

  const runnersRef = useRef<[RunnerState, RunnerState]>([
    {
      id: 1,
      isCpu: false,
      lane: 1,
      x: 0.5,
      jumpOffset: 0,
      vy: 0,
      score: 0,
      hearts: 3,
      invulnTimer: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0,
    },
    {
      id: 2,
      isCpu: false,
      lane: 2,
      x: 0.74,
      jumpOffset: 0,
      vy: 0,
      score: 0,
      hearts: 3,
      invulnTimer: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0.35,
    },
  ]);

  useEffect(() => {
    telP1Ref.current = telemetryP1;
  }, [telemetryP1]);
  useEffect(() => {
    telP2Ref.current = telemetryP2;
  }, [telemetryP2]);
  useEffect(() => {
    playerCountRef.current = playerCount;
    runnersRef.current[1].isCpu = false;
  }, [playerCount]);
  useEffect(() => {
    onGameStateRef.current = onGameStateChange;
  }, [onGameStateChange]);

  const triggerJump = useCallback((slot: 1 | 2) => {
    if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
    const r = runnersRef.current[slot - 1];
    if (r.jumpOffset <= 4) {
      r.vy = 580;
      if (slot === 1) soundFx.playFunnyJumpP1();
      else soundFx.playFunnyJumpP2();
    }
  }, []);

  const moveLane = useCallback((slot: 1 | 2, delta: -1 | 1) => {
    if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
    const r = runnersRef.current[slot - 1];
    r.lane = Math.max(0, Math.min(2, r.lane + delta)) as 0 | 1 | 2;
  }, []);

  const applyTelemetryImmediate = useCallback(
    (packet: TelemetryPacket) => {
      if (packet.playerSlot === 2) {
        telP2Ref.current = packet;
        const r2 = runnersRef.current[1];
        if (phaseRef.current === 'PLAYING' && !r2.isCpu && r2.hearts > 0) {
          if (packet.activeActions.includes('MOVE_LEFT')) r2.lane = 0;
          else if (packet.activeActions.includes('MOVE_RIGHT')) r2.lane = 2;
          if (typeof packet.jumpSeq === 'number' && packet.jumpSeq !== r2.lastJumpSeq) {
            r2.lastJumpSeq = packet.jumpSeq;
            triggerJump(2);
          } else if (packet.activeActions.includes('JUMP') && r2.jumpOffset <= 2 && r2.vy === 0) {
            triggerJump(2);
          }
        }
        return;
      }

      telP1Ref.current = packet;
      const r1 = runnersRef.current[0];
      if (phaseRef.current === 'PLAYING' && r1.hearts > 0) {
        if (packet.lane !== r1.lastLane) {
          r1.lane = laneToIdx(packet.lane);
          r1.lastLane = packet.lane;
        }
        if (typeof packet.jumpSeq === 'number' && packet.jumpSeq !== r1.lastJumpSeq) {
          r1.lastJumpSeq = packet.jumpSeq;
          triggerJump(1);
        } else if (packet.activeActions.includes('JUMP') && r1.jumpOffset <= 2 && r1.vy === 0) {
          triggerJump(1);
        }

        const r2 = runnersRef.current[1];
        if (!r2.isCpu && r2.hearts > 0 && !telP2Ref.current && packet.p2) {
          if (packet.p2.activeActions.includes('MOVE_LEFT')) r2.lane = 0;
          else if (packet.p2.activeActions.includes('MOVE_RIGHT')) r2.lane = 2;
          if (typeof packet.p2.jumpSeq === 'number' && packet.p2.jumpSeq !== r2.lastJumpSeq) {
            r2.lastJumpSeq = packet.p2.jumpSeq;
            triggerJump(2);
          } else if (
            packet.p2.activeActions.includes('JUMP') &&
            r2.jumpOffset <= 2 &&
            r2.vy === 0
          ) {
            triggerJump(2);
          }
        }
      }
    },
    [triggerJump],
  );

  useEffect(() => {
    const t1 = liveTelemetryBus.getLatest(1);
    const t2 = liveTelemetryBus.getLatest(2);
    if (t1) applyTelemetryImmediate(t1);
    if (t2) applyTelemetryImmediate(t2);
    return liveTelemetryBus.subscribeTelemetry(applyTelemetryImmediate);
  }, [applyTelemetryImmediate]);

  const startGameImmediate = useCallback(() => {
    obstaclesRef.current = [];
    spawnTimerRef.current = 0.4;
    startTimeRef.current = performance.now();
    shakeTimerRef.current = 0;
    recordedFinishRef.current = false;
    setUnlockedBadge(null);

    runnersRef.current[0] = {
      id: 1,
      isCpu: false,
      lane: 1,
      x: LANE_RATIOS[1],
      jumpOffset: 0,
      vy: 0,
      score: 0,
      hearts: 3,
      invulnTimer: 0,
      lastJumpSeq: telP1Ref.current?.jumpSeq ?? null,
      lastLane: telP1Ref.current?.lane ?? 'CENTER',
      cpuTimer: 0,
    };
    runnersRef.current[1] = {
      id: 2,
      isCpu: false,
      lane: 2,
      x: LANE_RATIOS[2],
      jumpOffset: 0,
      vy: 0,
      score: 0,
      hearts: 3,
      invulnTimer: 0,
      lastJumpSeq: telP2Ref.current?.jumpSeq ?? null,
      lastLane: telP2Ref.current?.lane ?? 'CENTER',
      cpuTimer: 0.35,
    };

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    setScoreP1(0);
    setScoreP2(0);
    setHeartsP1(3);
    setHeartsP2(3);
    setRemainingSec(ROUND_SEC);
    soundFx.playCountdownTick();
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

  useEffect(() => {
    onGameStateRef.current?.({
      game: 'dont-get-caught',
      status: isCountingDown ? 'COUNTDOWN' : phase,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: scoreP2,
      remainingSec,
      durationSec: ROUND_SEC,
      playerCount,
    });
  }, [phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSec, playerCount]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'PLAYING') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          startGame();
        }
        return;
      }
      if (e.code === 'KeyA') moveLane(1, -1);
      else if (e.code === 'KeyD') moveLane(1, 1);
      else if (e.code === 'KeyW' || e.code === 'Space') {
        e.preventDefault();
        triggerJump(1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (playerCountRef.current === 2) moveLane(2, -1);
        else moveLane(1, -1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (playerCountRef.current === 2) moveLane(2, 1);
        else moveLane(1, 1);
      } else if (e.code === 'ArrowUp' || e.code === 'Enter') {
        e.preventDefault();
        if (playerCountRef.current === 2) triggerJump(2);
        else triggerJump(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moveLane, startGame, triggerJump]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;
    let surviveScoreAccum = 0;
    let runTime = 0;
    let cachedSkyH = -1;
    let cachedSkyGrad: CanvasGradient | null = null;
    let lastHudRem = ROUND_SEC;
    let lastHudS1 = 0;
    let lastHudS2 = 0;
    let lastHudH1 = 3;
    let lastHudH2 = 3;
    const _tier = getPerformanceTier();
    const maxDpr = _tier === 'tv-low' ? 1 : 1.5;
    let cachedCanvas: HTMLCanvasElement | null = null;
    let cachedCtx: CanvasRenderingContext2D | null = null;

    const tick = (now: number) => {
      const frameMs = now - lastTime;
      const dt = Math.min(0.05, frameMs / 1000);
      lastTime = now;
      runTime += dt;

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
        const w = Math.max(320, Math.round(rect.width));
        const h = Math.max(240, Math.round(rect.height));
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }

        if (cachedCanvas !== canvas) {
          cachedCanvas = canvas;
          cachedCtx = canvas.getContext('2d', { alpha: false });
        }
        const ctx = cachedCtx;
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          if (shakeTimerRef.current > 0) {
            shakeTimerRef.current = Math.max(0, shakeTimerRef.current - dt);
            ctx.translate((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 10);
          }

          if (phaseRef.current === 'PLAYING' && externalPausedRef.current) {
            startTimeRef.current += frameMs;
          }

          if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
            const elapsedSec = (now - startTimeRef.current) / 1000;
            const rem = Math.max(0, Math.ceil(ROUND_SEC - elapsedSec));
            const allHumansOut =
              playerCountRef.current === 1
                ? runnersRef.current[0].hearts <= 0
                : runnersRef.current[0].hearts <= 0 && runnersRef.current[1].hearts <= 0;

            if (rem <= 0 || allHumansOut) {
              phaseRef.current = 'FINISHED';
              setPhase('FINISHED');
              setRemainingSec(rem);
              soundFx.playRoundFinish();
              if (!recordedFinishRef.current) {
                recordedFinishRef.current = true;
                const bestHuman = Math.max(
                  runnersRef.current[0].score,
                  playerCountRef.current === 2 ? runnersRef.current[1].score : 0,
                );
                const res = recordMokoGameResult({
                  game: 'dont-get-caught',
                  score: bestHuman,
                  playerCount: playerCountRef.current,
                });
                if (res.newlyUnlocked.length > 0) {
                  setUnlockedBadge(res.newlyUnlocked[0].title);
                  soundFx.playAchievementUnlock();
                }
              }
            } else {
              // Survival points every second
              surviveScoreAccum += dt;
              if (surviveScoreAccum >= 1) {
                surviveScoreAccum -= 1;
                for (const r of runnersRef.current) {
                  if (playerCountRef.current === 1 && r.id === 2) continue;
                  if (r.hearts > 0) r.score += 1;
                }
              }

              // Sync P1
              const t1 = telP1Ref.current;
              const r1 = runnersRef.current[0];
              if (t1 && r1.hearts > 0) {
                if (t1.lane !== r1.lastLane) {
                  r1.lane = laneToIdx(t1.lane);
                  r1.lastLane = t1.lane;
                }
                if (typeof t1.jumpSeq === 'number' && t1.jumpSeq !== r1.lastJumpSeq) {
                  r1.lastJumpSeq = t1.jumpSeq;
                  triggerJump(1);
                } else if (t1.activeActions.includes('JUMP') && r1.jumpOffset <= 2 && r1.vy === 0) {
                  triggerJump(1);
                }
              }

              // Sync P2
              const r2 = runnersRef.current[1];
              if (playerCountRef.current === 2 && r2.hearts > 0) {
                const t2 = telP2Ref.current ?? (telP1Ref.current?.p2
                  ? ({
                      ...telP1Ref.current,
                      calibrated: telP1Ref.current.p2.calibrated,
                      activeActions: telP1Ref.current.p2.activeActions,
                      primaryAction: telP1Ref.current.p2.primaryAction,
                      jumpSeq: telP1Ref.current.p2.jumpSeq,
                    } as TelemetryPacket)
                  : null);
                if (t2) {
                  if (t2.activeActions.includes('MOVE_LEFT')) r2.lane = 0;
                  else if (t2.activeActions.includes('MOVE_RIGHT')) r2.lane = 2;
                  if (typeof t2.jumpSeq === 'number' && t2.jumpSeq !== r2.lastJumpSeq) {
                    r2.lastJumpSeq = t2.jumpSeq;
                    triggerJump(2);
                  } else if (t2.activeActions.includes('JUMP') && r2.jumpOffset <= 2 && r2.vy === 0) {
                    triggerJump(2);
                  }
                }
              }

              // Spawn boulders, logs, coins
              spawnTimerRef.current -= dt;
              if (spawnTimerRef.current <= 0) {
                spawnTimerRef.current = Math.max(0.58, 1.05 - elapsedSec * 0.008);
                const lane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
                const rnd = Math.random();
                const kind: HazardKind =
                  rnd < 0.24 ? 'coin' : rnd < 0.56 ? 'log' : 'boulder';
                obstaclesRef.current.push({
                  id: nextIdRef.current++,
                  kind,
                  lane,
                  progress: 0,
                  speed: 0.48 + Math.min(0.24, elapsedSec * 0.004),
                  spin: 0,
                  resolved: false,
                });
              }

              for (const r of runnersRef.current) {
                if (playerCountRef.current === 1 && r.id === 2) continue;
                r.x += (LANE_RATIOS[r.lane] - r.x) * Math.min(1, dt * 13);
                if (r.jumpOffset > 0 || r.vy !== 0) {
                  r.jumpOffset += r.vy * dt;
                  r.vy -= 1500 * dt;
                  if (r.jumpOffset <= 0) {
                    r.jumpOffset = 0;
                    r.vy = 0;
                  }
                }
                r.invulnTimer = Math.max(0, r.invulnTimer - dt);
              }

              const keptObs: TrackObstacle[] = [];
              for (const obs of obstaclesRef.current) {
                obs.progress += obs.speed * dt;
                obs.spin += dt * 7;
                if (!obs.resolved && obs.progress >= 0.85 && obs.progress <= 0.98) {
                  for (const r of runnersRef.current) {
                    if (playerCountRef.current === 1 && r.id === 2) continue;
                    if (r.hearts <= 0) continue;
                    if (r.lane === obs.lane) {
                      if (obs.kind === 'coin') {
                        obs.resolved = true;
                        r.score += 3;
                        soundFx.playCoinCollect();
                      } else if (obs.kind === 'log' && r.jumpOffset > 34) {
                        obs.resolved = true;
                        r.score += 2;
                      } else if (r.invulnTimer <= 0) {
                        obs.resolved = true;
                        r.hearts = Math.max(0, r.hearts - 1);
                        r.invulnTimer = 1.4;
                        shakeTimerRef.current = 0.28;
                        soundFx.playObstacleBonk();
                      }
                    }
                  }
                }
                if (!obs.resolved && obs.progress > 0.99 && obs.kind !== 'coin') {
                  obs.resolved = true;
                }
                if (obs.progress < 1.15) keptObs.push(obs);
              }
              obstaclesRef.current = keptObs;

              hudSyncAccum += dt;
              if (hudSyncAccum >= 0.08) {
                hudSyncAccum = 0;
                const s1 = runnersRef.current[0].score;
                const s2 = runnersRef.current[1].score;
                const h1 = runnersRef.current[0].hearts;
                const h2 = runnersRef.current[1].hearts;
                if (
                  rem !== lastHudRem ||
                  s1 !== lastHudS1 ||
                  s2 !== lastHudS2 ||
                  h1 !== lastHudH1 ||
                  h2 !== lastHudH2
                ) {
                  if (rem !== lastHudRem) setRemainingSec(rem);
                  if (s1 !== lastHudS1) setScoreP1(s1);
                  if (s2 !== lastHudS2) setScoreP2(s2);
                  if (h1 !== lastHudH1) setHeartsP1(h1);
                  if (h2 !== lastHudH2) setHeartsP2(h2);
                  lastHudRem = rem;
                  lastHudS1 = s1;
                  lastHudS2 = s2;
                  lastHudH1 = h1;
                  lastHudH2 = h2;
                  onGameStateRef.current?.({
                    game: 'dont-get-caught',
                    status: 'PLAYING',
                    jumps: s1,
                    jumpsP2: s2,
                    remainingSec: rem,
                    durationSec: ROUND_SEC,
                    playerCount: playerCountRef.current,
                  });
                }
              }
            }
          }

          // --- DRAW SCENE ---
          if (!cachedSkyGrad || cachedSkyH !== h) {
            cachedSkyH = h;
            cachedSkyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.48);
            cachedSkyGrad.addColorStop(0, '#0284C7');
            cachedSkyGrad.addColorStop(1, '#BAE6FD');
          }
          ctx.fillStyle = cachedSkyGrad;
          ctx.fillRect(0, 0, w, h);

          // Perspective grass & stone road
          const horizonY = h * 0.32;
          ctx.fillStyle = '#4ADE80';
          ctx.fillRect(0, horizonY, w, h - horizonY);

          ctx.fillStyle = '#A8A29E';
          ctx.beginPath();
          ctx.moveTo(w * 0.36, horizonY);
          ctx.lineTo(w * 0.64, horizonY);
          ctx.lineTo(w * 0.92, h);
          ctx.lineTo(w * 0.08, h);
          ctx.closePath();
          ctx.fill();

          // Road edge lines + animated dash strips
          ctx.strokeStyle = '#78716C';
          ctx.lineWidth = 8;
          ctx.beginPath();
          ctx.moveTo(w * 0.36, horizonY);
          ctx.lineTo(w * 0.08, h);
          ctx.moveTo(w * 0.64, horizonY);
          ctx.lineTo(w * 0.92, h);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          ctx.lineWidth = 3;
          for (const split of [0.453, 0.547]) {
            ctx.beginPath();
            ctx.moveTo(w * split, horizonY);
            ctx.lineTo(w * (split < 0.5 ? 0.36 : 0.64), h);
            ctx.stroke();
          }

          // Draw Obstacles (horizon -> foreground)
          for (const obs of obstaclesRef.current) {
            const p = obs.progress;
            const laneFactor = obs.lane === 0 ? -1 : obs.lane === 2 ? 1 : 0;
            const topHalfW = w * 0.09;
            const botHalfW = w * 0.24;
            const cx = w * 0.5 + laneFactor * (topHalfW + (botHalfW - topHalfW) * p);
            const cy = horizonY + (h - 70 - horizonY) * p;
            const scale = 0.25 + p * 0.95;

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(scale, scale);

            if (obs.kind === 'boulder') {
              // Giant rolling rock!
              ctx.fillStyle = 'rgba(0,0,0,0.28)';
              ctx.beginPath();
              ctx.ellipse(0, 32, 46, 13, 0, 0, Math.PI * 2);
              ctx.fill();

              ctx.rotate(obs.spin);
              ctx.fillStyle = '#57534E';
              ctx.beginPath();
              ctx.arc(0, 0, 44, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#78716C';
              ctx.beginPath();
              ctx.arc(-14, -14, 18, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#44403C';
              ctx.beginPath();
              ctx.arc(14, 12, 12, 0, Math.PI * 2);
              ctx.fill();
            } else if (obs.kind === 'log') {
              ctx.fillStyle = '#92400E';
              ctx.beginPath();
              ctx.roundRect(-48, -14, 96, 28, 12);
              ctx.fill();
              ctx.fillStyle = '#FDE047';
              ctx.font = 'bold 13px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText('¡SALTA!', 0, -22);
            } else {
              ctx.fillStyle = '#FACC15';
              ctx.beginPath();
              ctx.arc(0, -10, 22, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#CA8A04';
              ctx.font = 'bold 18px Outfit, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('★', 0, -10);
            }
            ctx.restore();
          }

          // Draw Runners (Red Cloud P1, Blue Spiky P2)
          const groundY = h - 76;
          const activeRunners =
            playerCountRef.current === 2 ? runnersRef.current : [runnersRef.current[0]];
          for (const r of activeRunners) {
            if (r.hearts <= 0) continue;
            if (r.invulnTimer > 0 && Math.floor(runTime * 16) % 2 === 0) continue;

            const rx = r.x * w;
            const ry = groundY - r.jumpOffset;
            const bob = r.jumpOffset > 2 ? 0 : Math.abs(Math.sin(runTime * 11 + r.id)) * 7;

            ctx.save();
            ctx.translate(rx, ry - bob);

            ctx.fillStyle = 'rgba(0,0,0,0.24)';
            ctx.beginPath();
            ctx.ellipse(0, r.jumpOffset + bob + 10, 30, 8, 0, 0, Math.PI * 2);
            ctx.fill();

            if (r.id === 1) {
              ctx.fillStyle = '#FF3B24';
              for (const [lx, ly, lr] of [
                [-18, -24, 14],
                [18, -24, 14],
                [-12, -44, 15],
                [12, -44, 15],
                [0, -48, 16],
                [0, -28, 24],
              ]) {
                ctx.beginPath();
                ctx.arc(lx, ly, lr, 0, Math.PI * 2);
                ctx.fill();
              }
            } else {
              ctx.fillStyle = '#0055FF';
              ctx.beginPath();
              ctx.arc(0, -32, 26, 0, Math.PI * 2);
              ctx.fill();
              for (let a = -2.2; a <= 0.8; a += 0.6) {
                ctx.beginPath();
                ctx.moveTo(Math.cos(a - 0.24) * 20, -32 + Math.sin(a - 0.24) * 20);
                ctx.lineTo(Math.cos(a) * 39, -32 + Math.sin(a) * 39);
                ctx.lineTo(Math.cos(a + 0.24) * 20, -32 + Math.sin(a + 0.24) * 20);
                ctx.closePath();
                ctx.fill();
              }
            }

            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.ellipse(-8, -34, 7, 8.5, 0, 0, Math.PI * 2);
            ctx.ellipse(8, -34, 7, 8.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.arc(-7, -34, 4, 0, Math.PI * 2);
            ctx.arc(9, -34, 4, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [triggerJump]);

  return (
    <div
      className={`relative w-full overflow-hidden select-none bg-sky-300 ${
        fullscreenLayout ? 'h-full' : 'h-[620px] rounded-3xl border border-slate-700'
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      <div
        className={`pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 flex-wrap ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-red-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
            <RedHudHead className="w-7 h-7" />
            <span className="font-display font-extrabold text-white text-xl tabular-nums">
              {scoreP1}
            </span>
            <span className="text-xs">{'❤️'.repeat(heartsP1)}</span>
          </div>
          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-blue-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
              <BlueHudHead className="w-7 h-7" />
              <span className="font-display font-extrabold text-white text-xl tabular-nums">
                {scoreP2}
              </span>
              <span className="text-xs">{'❤️'.repeat(heartsP2)}</span>
            </div>
          )}
        </div>

        <div className="bg-slate-950/90 border-2 border-white/80 rounded-2xl px-4 py-1.5 text-white font-mono tabular-nums font-extrabold text-lg shadow-lg">
          🪨 {remainingSec}s
        </div>
      </div>

      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="absolute bottom-14 left-4 z-20 flex items-center gap-2">
          <button
            type="button"
            onClick={() => moveLane(1, -1)}
            className="h-10 px-3 rounded-xl bg-slate-950/80 hover:bg-slate-900 border border-white/40 text-white text-xs font-bold cursor-pointer"
          >
            ⬅ Izq
          </button>
          <button
            type="button"
            onClick={() => triggerJump(1)}
            className="h-10 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer"
          >
            ¡SALTA!
          </button>
          <button
            type="button"
            onClick={() => moveLane(1, 1)}
            className="h-10 px-3 rounded-xl bg-slate-950/80 hover:bg-slate-900 border border-white/40 text-white text-xs font-bold cursor-pointer"
          >
            Der ➡
          </button>
        </div>
      )}

      <GameCountdownOverlay seconds={countdownSec} />

      {(phase === 'READY' || (phase === 'FINISHED' && !onGameStateChange)) && !isCountingDown && (
        <div className="absolute inset-0 z-30 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-orange-400 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-5 shadow-2xl">
            <div className="inline-flex items-center gap-2 bg-red-600 text-white font-display font-extrabold text-sm px-4 py-1 rounded-full">
              {phase === 'READY' ? '🪨 ¡QUE NO TE PILLE!' : '🏆 ¡CARRERA TERMINADA!'}
            </div>

            {phase === 'READY' ? (
              <>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  ¡Esquiva la roca gigante!
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Apártate a <strong>Izquierda, Centro o Derecha</strong> cuando veas venir la
                  gran roca, <strong>salta</strong> los troncos del camino y recoge las estrellas.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(1)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border-2 cursor-pointer ${
                      playerCount === 1
                        ? 'bg-red-600 text-white border-red-700'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    1 Jugador (Solo)
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(2)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border-2 inline-flex items-center gap-1 cursor-pointer ${
                      playerCount === 2
                        ? 'bg-blue-600 text-white border-blue-700'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />2 Jugadores
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-center gap-3">
                  <Trophy className="w-10 h-10 text-amber-500" />
                  <span className="font-display text-3xl font-extrabold text-slate-900">
                    {playerCount === 1
                      ? heartsP1 > 0
                        ? '¡Escapaste de la roca!'
                        : '¡Fin de la carrera!'
                      : scoreP1 >= scoreP2
                        ? '¡Gana Rojo!'
                        : '¡Gana Azul!'}
                  </span>
                </div>
                {playerCount === 1 ? (
                  <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-3 text-center">
                    <div className="text-xs font-bold text-red-600">Rojo (J1)</div>
                    <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                      {scoreP1}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-3">
                      <div className="text-xs font-bold text-red-600">Rojo (J1)</div>
                      <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                        {scoreP1}
                      </div>
                    </div>
                    <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-3">
                      <div className="text-xs font-bold text-blue-600">Azul (J2)</div>
                      <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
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
              className="w-full h-12 rounded-2xl bg-gradient-to-b from-orange-400 to-red-600 hover:brightness-105 text-white font-display font-extrabold text-lg shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              {phase === 'READY' ? '¡A CORRER!' : 'JUGAR OTRA VEZ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
