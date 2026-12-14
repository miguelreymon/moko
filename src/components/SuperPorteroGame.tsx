import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Trophy, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, LanePosition, TelemetryPacket } from '../types/game';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { getPerformanceTier } from '../utils/tvPerformance';

interface SuperPorteroGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'FINISHED';

interface IncomingBall {
  id: number;
  targetLane: 0 | 1 | 2;
  isHigh: boolean;
  isGolden: boolean;
  progress: number; // 0 (penalty spot) -> 1 (goal line)
  speed: number;
  curve: number;
  resolved: boolean;
}

interface KeeperState {
  id: 1 | 2;
  isCpu: boolean;
  lane: 0 | 1 | 2;
  x: number;
  jumpOffset: number;
  vy: number;
  saves: number;
  conceded: number;
  diveTimer: number;
  lastJumpSeq: number | null;
  lastLane: LanePosition;
  cpuTimer: number;
}

interface GoalPopup {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

const ROUND_SEC = 45;
const LANE_RATIOS = [0.27, 0.5, 0.73];

function laneToIdx(lane: LanePosition): 0 | 1 | 2 {
  if (lane === 'MOVE_LEFT') return 0;
  if (lane === 'MOVE_RIGHT') return 2;
  return 1;
}

export function SuperPorteroGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  fullscreenLayout = false,
}: SuperPorteroGameProps) {
  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [savesP1, setSavesP1] = useState(0);
  const [savesP2, setSavesP2] = useState(0);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<Phase>('READY');
  const telP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const telP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);

  const ballsRef = useRef<IncomingBall[]>([]);
  const popupsRef = useRef<GoalPopup[]>([]);
  const nextIdRef = useRef(1);
  const spawnTimerRef = useRef(0.6);
  const startTimeRef = useRef(0);
  const recordedFinishRef = useRef(false);

  const keepersRef = useRef<[KeeperState, KeeperState]>([
    {
      id: 1,
      isCpu: false,
      lane: 1,
      x: 0.5,
      jumpOffset: 0,
      vy: 0,
      saves: 0,
      conceded: 0,
      diveTimer: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0,
    },
    {
      id: 2,
      isCpu: true,
      lane: 0,
      x: 0.27,
      jumpOffset: 0,
      vy: 0,
      saves: 0,
      conceded: 0,
      diveTimer: 0,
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
    keepersRef.current[1].isCpu = playerCount === 1;
  }, [playerCount]);
  useEffect(() => {
    onGameStateRef.current = onGameStateChange;
  }, [onGameStateChange]);

  const triggerJump = useCallback((slot: 1 | 2) => {
    if (phaseRef.current !== 'PLAYING') return;
    const k = keepersRef.current[slot - 1];
    if (k.jumpOffset <= 4) {
      k.vy = 560;
      k.diveTimer = 0.35;
      soundFx.playJumpBoing();
    }
  }, []);

  const moveLane = useCallback((slot: 1 | 2, delta: -1 | 1) => {
    if (phaseRef.current !== 'PLAYING') return;
    const k = keepersRef.current[slot - 1];
    k.lane = Math.max(0, Math.min(2, k.lane + delta)) as 0 | 1 | 2;
    k.diveTimer = 0.22;
  }, []);

  const applyTelemetryImmediate = useCallback(
    (packet: TelemetryPacket) => {
      if (packet.playerSlot === 2) {
        telP2Ref.current = packet;
        const k2 = keepersRef.current[1];
        if (phaseRef.current === 'PLAYING' && !k2.isCpu) {
          if (packet.activeActions.includes('MOVE_LEFT')) k2.lane = 0;
          else if (packet.activeActions.includes('MOVE_RIGHT')) k2.lane = 2;
          if (typeof packet.jumpSeq === 'number' && packet.jumpSeq !== k2.lastJumpSeq) {
            k2.lastJumpSeq = packet.jumpSeq;
            triggerJump(2);
          } else if (
            (packet.activeActions.includes('JUMP') || packet.activeActions.includes('HANDS_UP')) &&
            k2.jumpOffset <= 2 &&
            k2.vy === 0
          ) {
            triggerJump(2);
          }
        }
        return;
      }

      telP1Ref.current = packet;
      const k1 = keepersRef.current[0];
      if (phaseRef.current === 'PLAYING') {
        if (packet.lane !== k1.lastLane) {
          k1.lane = laneToIdx(packet.lane);
          k1.lastLane = packet.lane;
        }
        if (typeof packet.jumpSeq === 'number' && packet.jumpSeq !== k1.lastJumpSeq) {
          k1.lastJumpSeq = packet.jumpSeq;
          triggerJump(1);
        } else if (
          (packet.activeActions.includes('JUMP') || packet.activeActions.includes('HANDS_UP')) &&
          k1.jumpOffset <= 2 &&
          k1.vy === 0
        ) {
          triggerJump(1);
        }

        const k2 = keepersRef.current[1];
        if (!k2.isCpu && !telP2Ref.current && packet.p2) {
          if (packet.p2.activeActions.includes('MOVE_LEFT')) k2.lane = 0;
          else if (packet.p2.activeActions.includes('MOVE_RIGHT')) k2.lane = 2;
          if (typeof packet.p2.jumpSeq === 'number' && packet.p2.jumpSeq !== k2.lastJumpSeq) {
            k2.lastJumpSeq = packet.p2.jumpSeq;
            triggerJump(2);
          } else if (
            (packet.p2.activeActions.includes('JUMP') ||
              packet.p2.activeActions.includes('HANDS_UP')) &&
            k2.jumpOffset <= 2 &&
            k2.vy === 0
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

  const startGame = useCallback(() => {
    ballsRef.current = [];
    popupsRef.current = [];
    spawnTimerRef.current = 0.45;
    startTimeRef.current = performance.now();
    recordedFinishRef.current = false;
    setUnlockedBadge(null);

    keepersRef.current[0] = {
      id: 1,
      isCpu: false,
      lane: 1,
      x: LANE_RATIOS[1],
      jumpOffset: 0,
      vy: 0,
      saves: 0,
      conceded: 0,
      diveTimer: 0,
      lastJumpSeq: telP1Ref.current?.jumpSeq ?? null,
      lastLane: telP1Ref.current?.lane ?? 'CENTER',
      cpuTimer: 0,
    };
    keepersRef.current[1] = {
      id: 2,
      isCpu: playerCountRef.current === 1,
      lane: 0,
      x: LANE_RATIOS[0],
      jumpOffset: 0,
      vy: 0,
      saves: 0,
      conceded: 0,
      diveTimer: 0,
      lastJumpSeq: telP2Ref.current?.jumpSeq ?? null,
      lastLane: telP2Ref.current?.lane ?? 'CENTER',
      cpuTimer: 0.4,
    };

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    setSavesP1(0);
    setSavesP2(0);
    setRemainingSec(ROUND_SEC);
    soundFx.playCountdownTick();
  }, []);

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
    let cachedSkyH = -1;
    let cachedSkyGrad: CanvasGradient | null = null;
    let lastHudRem = ROUND_SEC;
    let lastHudP1 = 0;
    let lastHudP2 = 0;
    const tier = getPerformanceTier();
    const maxDpr = tier === 'tv-low' ? 1 : 1.5;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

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

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          if (phaseRef.current === 'PLAYING') {
            const elapsedSec = (now - startTimeRef.current) / 1000;
            const rem = Math.max(0, Math.ceil(ROUND_SEC - elapsedSec));
            if (rem <= 0) {
              phaseRef.current = 'FINISHED';
              setPhase('FINISHED');
              setRemainingSec(0);
              soundFx.playRoundFinish();
              if (!recordedFinishRef.current) {
                recordedFinishRef.current = true;
                const bestHuman = Math.max(
                  keepersRef.current[0].saves,
                  playerCountRef.current === 2 ? keepersRef.current[1].saves : 0,
                );
                const res = recordMokoGameResult({
                  game: 'super-goalkeeper',
                  score: bestHuman,
                  playerCount: playerCountRef.current,
                });
                if (res.newlyUnlocked.length > 0) {
                  setUnlockedBadge(res.newlyUnlocked[0].title);
                  soundFx.playAchievementUnlock();
                }
              }
            } else {
              // Sync P1
              const t1 = telP1Ref.current;
              const k1 = keepersRef.current[0];
              if (t1) {
                if (t1.lane !== k1.lastLane) {
                  k1.lane = laneToIdx(t1.lane);
                  k1.lastLane = t1.lane;
                }
                if (typeof t1.jumpSeq === 'number' && t1.jumpSeq !== k1.lastJumpSeq) {
                  k1.lastJumpSeq = t1.jumpSeq;
                  triggerJump(1);
                } else if (
                  (t1.activeActions.includes('JUMP') || t1.activeActions.includes('HANDS_UP')) &&
                  k1.jumpOffset <= 2 &&
                  k1.vy === 0
                ) {
                  triggerJump(1);
                }
              }

              // Sync P2 or CPU
              const k2 = keepersRef.current[1];
              if (!k2.isCpu) {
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
                  if (t2.activeActions.includes('MOVE_LEFT')) k2.lane = 0;
                  else if (t2.activeActions.includes('MOVE_RIGHT')) k2.lane = 2;
                  if (typeof t2.jumpSeq === 'number' && t2.jumpSeq !== k2.lastJumpSeq) {
                    k2.lastJumpSeq = t2.jumpSeq;
                    triggerJump(2);
                  } else if (
                    (t2.activeActions.includes('JUMP') || t2.activeActions.includes('HANDS_UP')) &&
                    k2.jumpOffset <= 2 &&
                    k2.vy === 0
                  ) {
                    triggerJump(2);
                  }
                }
              } else {
                k2.cpuTimer -= dt;
                if (k2.cpuTimer <= 0) {
                  k2.cpuTimer = 0.35 + Math.random() * 0.35;
                  const closest = ballsRef.current.find((b) => !b.resolved && b.progress > 0.3);
                  if (closest && Math.random() < 0.72) {
                    k2.lane = closest.targetLane;
                    if (closest.isHigh && closest.progress > 0.65 && k2.jumpOffset <= 2) {
                      k2.vy = 540;
                    }
                  } else {
                    k2.lane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
                  }
                }
              }

              // Spawn shots
              spawnTimerRef.current -= dt;
              if (spawnTimerRef.current <= 0) {
                spawnTimerRef.current = Math.max(0.75, 1.35 - elapsedSec * 0.01);
                const targetLane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
                ballsRef.current.push({
                  id: nextIdRef.current++,
                  targetLane,
                  isHigh: Math.random() < 0.32,
                  isGolden: Math.random() < 0.18,
                  progress: 0,
                  speed: 0.62 + Math.min(0.28, elapsedSec * 0.005),
                  curve: (Math.random() - 0.5) * 40,
                  resolved: false,
                });
              }

              for (const k of keepersRef.current) {
                k.x += (LANE_RATIOS[k.lane] - k.x) * Math.min(1, dt * 13);
                if (k.jumpOffset > 0 || k.vy !== 0) {
                  k.jumpOffset += k.vy * dt;
                  k.vy -= 1480 * dt;
                  if (k.jumpOffset <= 0) {
                    k.jumpOffset = 0;
                    k.vy = 0;
                  }
                }
                k.diveTimer = Math.max(0, k.diveTimer - dt);
              }

              const goalLineY = h - 108;
              const keptBalls: IncomingBall[] = [];
              for (const ball of ballsRef.current) {
                ball.progress += ball.speed * dt;
                if (!ball.resolved && ball.progress >= 0.88) {
                  ball.resolved = true;
                  const ballX = LANE_RATIOS[ball.targetLane] * w;
                  let savedByAny = false;

                  for (const k of keepersRef.current) {
                    if (playerCountRef.current === 1 && k.id === 2) continue;
                    const kx = k.x * w;
                    const laneMatch = Math.abs(kx - ballX) < w * 0.13;
                    const heightMatch = !ball.isHigh || k.jumpOffset > 26 || k.diveTimer > 0.08;
                    if (laneMatch && heightMatch) {
                      const pts = ball.isGolden ? 2 : 1;
                      k.saves += pts;
                      savedByAny = true;
                      soundFx.playGoalSave();
                      popupsRef.current.push({
                        id: nextIdRef.current++,
                        x: kx,
                        y: goalLineY - 96,
                        text: ball.isGolden ? '¡PARADÓN +2!' : '¡PARADA!',
                        color: ball.isGolden ? '#FACC15' : '#22C55E',
                        life: 0.9,
                      });
                    }
                  }

                  // CPU save simulation if 1P
                  if (playerCountRef.current === 1) {
                    const cpu = keepersRef.current[1];
                    const kx = cpu.x * w;
                    if (Math.abs(kx - ballX) < w * 0.13 && (!ball.isHigh || cpu.jumpOffset > 20)) {
                      cpu.saves += ball.isGolden ? 2 : 1;
                    }
                  }

                  if (!savedByAny) {
                    soundFx.playObstacleBonk();
                    popupsRef.current.push({
                      id: nextIdRef.current++,
                      x: ballX,
                      y: goalLineY - 70,
                      text: '¡GOL!',
                      color: '#F87171',
                      life: 0.75,
                    });
                  }
                }
                if (ball.progress < 1.15) keptBalls.push(ball);
              }
              ballsRef.current = keptBalls;

              popupsRef.current = popupsRef.current
                .map((pop) => ({ ...pop, y: pop.y - 40 * dt, life: pop.life - dt }))
                .filter((pop) => pop.life > 0);

              hudSyncAccum += dt;
              if (hudSyncAccum >= 0.08) {
                hudSyncAccum = 0;
                const s1 = keepersRef.current[0].saves;
                const s2 = keepersRef.current[1].saves;
                if (rem !== lastHudRem || s1 !== lastHudP1 || s2 !== lastHudP2) {
                  if (rem !== lastHudRem) setRemainingSec(rem);
                  if (s1 !== lastHudP1) setSavesP1(s1);
                  if (s2 !== lastHudP2) setSavesP2(s2);
                  lastHudRem = rem;
                  lastHudP1 = s1;
                  lastHudP2 = s2;
                  onGameStateRef.current?.({
                    game: 'super-goalkeeper',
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

          // --- DRAW STADIUM & GOAL ---
          if (!cachedSkyGrad || cachedSkyH !== h) {
            cachedSkyH = h;
            cachedSkyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.56);
            cachedSkyGrad.addColorStop(0, '#0EA5E9');
            cachedSkyGrad.addColorStop(1, '#BAE6FD');
          }
          ctx.fillStyle = cachedSkyGrad;
          ctx.fillRect(0, 0, w, h);

          // Stadium stands
          ctx.fillStyle = '#1E293B';
          ctx.fillRect(0, h * 0.34, w, h * 0.14);
          for (let i = 0; i < 40; i++) {
            ctx.fillStyle = i % 3 === 0 ? '#FACC15' : i % 3 === 1 ? '#38BDF8' : '#FB7185';
            ctx.beginPath();
            ctx.arc((w / 39) * i, h * 0.39 + (i % 2) * 8, 7, 0, Math.PI * 2);
            ctx.fill();
          }

          // Pitch turf stripes
          const pitchTop = h * 0.45;
          ctx.fillStyle = '#16A34A';
          ctx.fillRect(0, pitchTop, w, h - pitchTop);
          ctx.fillStyle = '#22C55E';
          ctx.fillRect(0, pitchTop + 34, w, 46);
          ctx.fillRect(0, pitchTop + 125, w, 58);

          // Goal frame in foreground/midground
          const goalLeft = w * 0.16;
          const goalRight = w * 0.84;
          const goalTop = h * 0.38;
          const goalBottom = h - 78;

          // Net lines
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(goalLeft, goalTop, goalRight - goalLeft, goalBottom - goalTop);
          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          ctx.lineWidth = 1.5;
          for (let gx = goalLeft + 24; gx < goalRight; gx += 28) {
            ctx.beginPath();
            ctx.moveTo(gx, goalTop);
            ctx.lineTo(gx, goalBottom);
            ctx.stroke();
          }
          for (let gy = goalTop + 24; gy < goalBottom; gy += 28) {
            ctx.beginPath();
            ctx.moveTo(goalLeft, gy);
            ctx.lineTo(goalRight, gy);
            ctx.stroke();
          }

          // White goalposts
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 12;
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(goalLeft, goalBottom);
          ctx.lineTo(goalLeft, goalTop);
          ctx.lineTo(goalRight, goalTop);
          ctx.lineTo(goalRight, goalBottom);
          ctx.stroke();

          // Draw Keepers (Blue Spiky P1, Red Cloud P2/CPU)
          const activeKeepers =
            playerCountRef.current === 2 ? keepersRef.current : [keepersRef.current[0]];
          for (const k of activeKeepers) {
            const kx = k.x * w;
            const ky = goalBottom - 10 - k.jumpOffset;
            ctx.save();
            ctx.translate(kx, ky);

            // Shadow
            ctx.fillStyle = 'rgba(0,0,0,0.25)';
            ctx.beginPath();
            ctx.ellipse(0, k.jumpOffset + 10, 32, 8, 0, 0, Math.PI * 2);
            ctx.fill();

            if (k.id === 1) {
              ctx.fillStyle = '#0055FF';
              ctx.beginPath();
              ctx.arc(0, -34, 30, 0, Math.PI * 2);
              ctx.fill();
              for (let a = -2.3; a <= 0.8; a += 0.58) {
                ctx.beginPath();
                ctx.moveTo(Math.cos(a - 0.25) * 24, -34 + Math.sin(a - 0.25) * 24);
                ctx.lineTo(Math.cos(a) * 44, -34 + Math.sin(a) * 44);
                ctx.lineTo(Math.cos(a + 0.25) * 24, -34 + Math.sin(a + 0.25) * 24);
                ctx.closePath();
                ctx.fill();
              }
            } else {
              ctx.fillStyle = '#FF3B24';
              for (const [lx, ly, lr] of [
                [-20, -26, 15],
                [20, -26, 15],
                [-14, -46, 16],
                [14, -46, 16],
                [0, -52, 18],
                [0, -30, 26],
              ]) {
                ctx.beginPath();
                ctx.arc(lx, ly, lr, 0, Math.PI * 2);
                ctx.fill();
              }
            }

            // Keeper gloves stretched wide!
            ctx.fillStyle = '#FDE047';
            ctx.beginPath();
            ctx.arc(-40, -38, 11, 0, Math.PI * 2);
            ctx.arc(40, -38, 11, 0, Math.PI * 2);
            ctx.fill();

            // Eyes
            ctx.fillStyle = '#FFFFFF';
            ctx.beginPath();
            ctx.ellipse(-9, -36, 7.5, 9, 0, 0, Math.PI * 2);
            ctx.ellipse(9, -36, 7.5, 9, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#0F172A';
            ctx.beginPath();
            ctx.arc(-8, -36, 4.2, 0, Math.PI * 2);
            ctx.arc(10, -36, 4.2, 0, Math.PI * 2);
            ctx.fill();

            ctx.restore();
          }

          // Draw incoming soccer balls (horizon -> foreground goal)
          for (const ball of ballsRef.current) {
            const p = Math.min(1.1, ball.progress);
            const startX = w * 0.5;
            const startY = h * 0.52;
            const targetX = LANE_RATIOS[ball.targetLane] * w;
            const targetY = ball.isHigh ? goalTop + 52 : goalBottom - 36;
            const bx = startX + (targetX - startX) * p + Math.sin(p * Math.PI) * ball.curve;
            const arcLift = Math.sin(p * Math.PI) * (ball.isHigh ? 75 : 35);
            const by = startY + (targetY - startY) * p - arcLift;
            const radius = 10 + p * 22;

            ctx.save();
            ctx.translate(bx, by);
            if (ball.isGolden) {
              ctx.fillStyle = 'rgba(250, 204, 21, 0.38)';
              ctx.beginPath();
              ctx.arc(0, 0, radius * 1.42, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = ball.isGolden ? '#FDE047' : '#FFFFFF';
            ctx.beginPath();
            ctx.arc(0, 0, radius, 0, Math.PI * 2);
            ctx.fill();

            // Classic soccer pentagon patches
            ctx.fillStyle = ball.isGolden ? '#CA8A04' : '#0F172A';
            ctx.beginPath();
            ctx.arc(0, 0, radius * 0.34, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(-radius * 0.52, -radius * 0.36, radius * 0.22, 0, Math.PI * 2);
            ctx.arc(radius * 0.52, -radius * 0.32, radius * 0.22, 0, Math.PI * 2);
            ctx.arc(0, radius * 0.58, radius * 0.22, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          for (const pop of popupsRef.current) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, pop.life * 1.3);
            ctx.font = '800 24px Outfit, sans-serif';
            ctx.textAlign = 'center';
            ctx.strokeStyle = '#0F172A';
            ctx.lineWidth = 4;
            ctx.strokeText(pop.text, pop.x, pop.y);
            ctx.fillStyle = pop.color;
            ctx.fillText(pop.text, pop.x, pop.y);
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
      className={`relative w-full overflow-hidden select-none bg-sky-400 ${
        fullscreenLayout ? 'h-full' : 'h-[620px] rounded-3xl border border-slate-700'
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-blue-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
            <BlueHudHead className="w-7 h-7" />
            <span className="font-display font-extrabold text-white text-xl tabular-nums">
              {savesP1}
            </span>
          </div>
          <div className="flex items-center gap-2 bg-red-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
            <RedHudHead className="w-7 h-7" />
            <span className="font-display font-extrabold text-white text-xl tabular-nums">
              {savesP2}
            </span>
          </div>
        </div>

        <div className="bg-slate-950/90 border-2 border-white/80 rounded-2xl px-4 py-1.5 text-white font-mono tabular-nums font-extrabold text-lg shadow-lg">
          ⚽ {remainingSec}s
        </div>
      </div>

      {phase === 'PLAYING' && (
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
            ¡PARADÓN!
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

      {phase !== 'PLAYING' && (
        <div className="absolute inset-0 z-30 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-sky-400 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-5 shadow-2xl">
            <div className="inline-flex items-center gap-2 bg-blue-600 text-white font-display font-extrabold text-sm px-4 py-1 rounded-full">
              {phase === 'READY' ? '⚽ SÚPER PORTERO' : '🏆 ¡PITIDO FINAL!'}
            </div>

            {phase === 'READY' ? (
              <>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  ¡Para todos los balones!
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Colócate en <strong>Izquierda, Centro o Derecha</strong> para cubrir la portería y{' '}
                  <strong>salta o levanta las manos</strong> para detener los tiros altos y balones
                  dorados.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(1)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border-2 cursor-pointer ${
                      playerCount === 1
                        ? 'bg-blue-600 text-white border-blue-700'
                        : 'bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    1 Jugador (+CPU)
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(2)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border-2 inline-flex items-center gap-1 cursor-pointer ${
                      playerCount === 2
                        ? 'bg-red-500 text-white border-red-600'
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
                    {savesP1 >= savesP2 ? '¡Gana Azul!' : '¡Gana Rojo!'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-3">
                    <div className="text-xs font-bold text-blue-600">Azul (J1)</div>
                    <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                      {savesP1}
                    </div>
                  </div>
                  <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-3">
                    <div className="text-xs font-bold text-red-600">
                      {playerCount === 1 ? 'Rojo (CPU)' : 'Rojo (J2)'}
                    </div>
                    <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                      {savesP2}
                    </div>
                  </div>
                </div>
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
              className="w-full h-12 rounded-2xl bg-gradient-to-b from-blue-500 to-blue-700 hover:brightness-105 text-white font-display font-extrabold text-lg shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              {phase === 'READY' ? '¡A DEFENDER LA PORTERÍA!' : 'JUGAR OTRA VEZ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
