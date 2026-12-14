import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Trophy, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, LanePosition, TelemetryPacket } from '../types/game';
import { recordMokoGameResult } from '../utils/mokoProgress';

interface CazafrutasGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'FINISHED';
type FruitKind = 'apple' | 'banana' | 'orange' | 'golden' | 'pinecone';

interface FallingItem {
  id: number;
  kind: FruitKind;
  lane: 0 | 1 | 2;
  x: number;
  y: number;
  vy: number;
  rot: number;
  vRot: number;
  highBonus: boolean;
}

interface FloatingPopup {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

interface PlayerState {
  id: 1 | 2;
  isCpu: boolean;
  lane: 0 | 1 | 2;
  x: number;
  jumpOffset: number;
  vy: number;
  score: number;
  combo: number;
  lastJumpSeq: number | null;
  lastLane: LanePosition;
  cpuTimer: number;
  catchFlash: number;
}

const ROUND_SEC = 45;
const LANE_RATIOS = [0.22, 0.5, 0.78];

function laneToIdx(lane: LanePosition): 0 | 1 | 2 {
  if (lane === 'MOVE_LEFT') return 0;
  if (lane === 'MOVE_RIGHT') return 2;
  return 1;
}

export function CazafrutasGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  fullscreenLayout = false,
}: CazafrutasGameProps) {
  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [comboP1, setComboP1] = useState(0);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<Phase>('READY');
  const telP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const telP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);

  const itemsRef = useRef<FallingItem[]>([]);
  const popupsRef = useRef<FloatingPopup[]>([]);
  const nextIdRef = useRef(1);
  const spawnTimerRef = useRef(0.35);
  const startTimeRef = useRef(0);
  const recordedFinishRef = useRef(false);

  const playersRef = useRef<[PlayerState, PlayerState]>([
    {
      id: 1,
      isCpu: false,
      lane: 1,
      x: 0.5,
      jumpOffset: 0,
      vy: 0,
      score: 0,
      combo: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0,
      catchFlash: 0,
    },
    {
      id: 2,
      isCpu: true,
      lane: 2,
      x: 0.78,
      jumpOffset: 0,
      vy: 0,
      score: 0,
      combo: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0.4,
      catchFlash: 0,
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
    playersRef.current[1].isCpu = playerCount === 1;
  }, [playerCount]);
  useEffect(() => {
    onGameStateRef.current = onGameStateChange;
  }, [onGameStateChange]);

  const triggerJump = useCallback((slot: 1 | 2) => {
    if (phaseRef.current !== 'PLAYING') return;
    const p = playersRef.current[slot - 1];
    if (p.jumpOffset <= 4) {
      p.vy = 540;
      if (slot === 1) soundFx.playFunnyJumpP1();
      else soundFx.playFunnyJumpP2();
    }
  }, []);

  const moveLane = useCallback((slot: 1 | 2, delta: -1 | 1) => {
    if (phaseRef.current !== 'PLAYING') return;
    const p = playersRef.current[slot - 1];
    p.lane = Math.max(0, Math.min(2, p.lane + delta)) as 0 | 1 | 2;
  }, []);

  const startGame = useCallback(() => {
    itemsRef.current = [];
    popupsRef.current = [];
    spawnTimerRef.current = 0.25;
    startTimeRef.current = performance.now();
    recordedFinishRef.current = false;
    setUnlockedBadge(null);

    playersRef.current[0] = {
      id: 1,
      isCpu: false,
      lane: 1,
      x: LANE_RATIOS[1],
      jumpOffset: 0,
      vy: 0,
      score: 0,
      combo: 0,
      lastJumpSeq: telP1Ref.current?.jumpSeq ?? null,
      lastLane: telP1Ref.current?.lane ?? 'CENTER',
      cpuTimer: 0,
      catchFlash: 0,
    };
    playersRef.current[1] = {
      id: 2,
      isCpu: playerCountRef.current === 1,
      lane: 2,
      x: LANE_RATIOS[2],
      jumpOffset: 0,
      vy: 0,
      score: 0,
      combo: 0,
      lastJumpSeq: telP2Ref.current?.jumpSeq ?? null,
      lastLane: telP2Ref.current?.lane ?? 'CENTER',
      cpuTimer: 0.4,
      catchFlash: 0,
    };

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    setScoreP1(0);
    setScoreP2(0);
    setComboP1(0);
    setRemainingSec(ROUND_SEC);
    soundFx.playCountdownTick();
  }, []);

  // Keyboard fallback controls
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

  // Main animation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

          // Update game simulation if PLAYING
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
                  playersRef.current[0].score,
                  playerCountRef.current === 2 ? playersRef.current[1].score : 0,
                );
                const res = recordMokoGameResult({
                  game: 'fruit-catcher',
                  score: bestHuman,
                  playerCount: playerCountRef.current,
                });
                if (res.newlyUnlocked.length > 0) {
                  setUnlockedBadge(res.newlyUnlocked[0].title);
                  soundFx.playAchievementUnlock();
                }
              }
            } else {
              // Sync P1 & P2 telemetry
              const t1 = telP1Ref.current;
              const p1 = playersRef.current[0];
              if (t1) {
                if (t1.lane !== p1.lastLane) {
                  p1.lane = laneToIdx(t1.lane);
                  p1.lastLane = t1.lane;
                }
                if (typeof t1.jumpSeq === 'number' && t1.jumpSeq !== p1.lastJumpSeq) {
                  p1.lastJumpSeq = t1.jumpSeq;
                  triggerJump(1);
                } else if (t1.activeActions.includes('JUMP') && p1.jumpOffset <= 2 && p1.vy === 0) {
                  triggerJump(1);
                }
              }

              const p2 = playersRef.current[1];
              if (!p2.isCpu) {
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
                  if (t2.activeActions.includes('MOVE_LEFT')) p2.lane = 0;
                  else if (t2.activeActions.includes('MOVE_RIGHT')) p2.lane = 2;
                  if (typeof t2.jumpSeq === 'number' && t2.jumpSeq !== p2.lastJumpSeq) {
                    p2.lastJumpSeq = t2.jumpSeq;
                    triggerJump(2);
                  } else if (t2.activeActions.includes('JUMP') && p2.jumpOffset <= 2 && p2.vy === 0) {
                    triggerJump(2);
                  }
                }
              } else {
                p2.cpuTimer -= dt;
                if (p2.cpuTimer <= 0) {
                  p2.cpuTimer = 0.28 + Math.random() * 0.28;
                  const goodItems = itemsRef.current.filter((it) => it.kind !== 'pinecone');
                  if (goodItems.length > 0) {
                    const lowest = goodItems.reduce((a, b) => (a.y > b.y ? a : b));
                    p2.lane = lowest.lane;
                    if (lowest.highBonus && lowest.y > h * 0.56 && p2.jumpOffset <= 2) {
                      p2.vy = 520;
                    }
                  }
                }
              }

              // Spawn falling fruits
              spawnTimerRef.current -= dt;
              if (spawnTimerRef.current <= 0) {
                spawnTimerRef.current = Math.max(0.36, 0.72 - elapsedSec * 0.006);
                const lane = Math.floor(Math.random() * 3) as 0 | 1 | 2;
                const r = Math.random();
                let kind: FruitKind = 'apple';
                let highBonus = false;
                if (r < 0.14) {
                  kind = 'pinecone';
                } else if (r < 0.3) {
                  kind = 'golden';
                  highBonus = true;
                } else if (r < 0.55) {
                  kind = 'banana';
                } else if (r < 0.78) {
                  kind = 'orange';
                }
                itemsRef.current.push({
                  id: nextIdRef.current++,
                  kind,
                  lane,
                  x: LANE_RATIOS[lane] * w,
                  y: 78,
                  vy: 190 + Math.min(130, elapsedSec * 2.5) + Math.random() * 60,
                  rot: Math.random() * Math.PI * 2,
                  vRot: (Math.random() - 0.5) * 2.6,
                  highBonus,
                });
              }

              // Update players
              for (const p of playersRef.current) {
                const targetX = LANE_RATIOS[p.lane];
                p.x += (targetX - p.x) * Math.min(1, dt * 12);
                if (p.jumpOffset > 0 || p.vy !== 0) {
                  p.jumpOffset += p.vy * dt;
                  p.vy -= 1450 * dt;
                  if (p.jumpOffset <= 0) {
                    p.jumpOffset = 0;
                    p.vy = 0;
                  }
                }
                p.catchFlash = Math.max(0, p.catchFlash - dt);
              }

              // Update falling items & collisions
              const groundY = h - 78;
              const keptItems: FallingItem[] = [];
              for (const item of itemsRef.current) {
                item.y += item.vy * dt;
                item.rot += item.vRot * dt;
                item.x = LANE_RATIOS[item.lane] * w;

                let caught = false;
                for (const p of playersRef.current) {
                  const px = p.x * w;
                  const py = groundY - p.jumpOffset;
                  const dx = Math.abs(item.x - px);
                  const dy = Math.abs(item.y - (py - 28));
                  if (dx < 58 && dy < 44) {
                    caught = true;
                    if (item.kind === 'pinecone') {
                      p.score = Math.max(0, p.score - 2);
                      p.combo = 0;
                      soundFx.playObstacleBonk();
                      popupsRef.current.push({
                        id: nextIdRef.current++,
                        x: px,
                        y: py - 68,
                        text: '-2 ¡Pincha!',
                        color: '#EF4444',
                        life: 0.9,
                      });
                    } else {
                      const pts = item.kind === 'golden' ? 4 : item.kind === 'banana' ? 2 : 1;
                      p.combo += 1;
                      const bonus = p.combo >= 5 ? 1 : 0;
                      p.score += pts + bonus;
                      p.catchFlash = 0.25;
                      if (item.kind === 'golden') soundFx.playCoinCollect();
                      else soundFx.playFruitPop();
                      popupsRef.current.push({
                        id: nextIdRef.current++,
                        x: px,
                        y: py - 68,
                        text: `+${pts + bonus}`,
                        color: item.kind === 'golden' ? '#FACC15' : '#22C55E',
                        life: 0.8,
                      });
                    }
                    break;
                  }
                }

                if (!caught && item.y < h - 32) {
                  keptItems.push(item);
                }
              }
              itemsRef.current = keptItems;

              // Update popups
              popupsRef.current = popupsRef.current
                .map((pop) => ({ ...pop, y: pop.y - 45 * dt, life: pop.life - dt }))
                .filter((pop) => pop.life > 0);

              hudSyncAccum += dt;
              if (hudSyncAccum >= 0.08) {
                hudSyncAccum = 0;
                setRemainingSec(rem);
                setScoreP1(playersRef.current[0].score);
                setScoreP2(playersRef.current[1].score);
                setComboP1(playersRef.current[0].combo);
                onGameStateRef.current?.({
                  game: 'fruit-catcher',
                  status: 'PLAYING',
                  jumps: playersRef.current[0].score,
                  jumpsP2: playersRef.current[1].score,
                  remainingSec: rem,
                  durationSec: ROUND_SEC,
                  playerCount: playerCountRef.current,
                });
              }
            }
          }

          // --- DRAW SCENE ---
          const sky = ctx.createLinearGradient(0, 0, 0, h);
          sky.addColorStop(0, '#38BDF8');
          sky.addColorStop(0.65, '#BAE6FD');
          sky.addColorStop(1, '#ECFCCB');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, w, h);

          // Sun
          ctx.fillStyle = '#FDE047';
          ctx.beginPath();
          ctx.arc(w * 0.86, 82, 42, 0, Math.PI * 2);
          ctx.fill();

          // Soft hills
          ctx.fillStyle = '#86EFAC';
          ctx.beginPath();
          ctx.moveTo(0, h - 105);
          ctx.quadraticCurveTo(w * 0.28, h - 190, w * 0.56, h - 110);
          ctx.quadraticCurveTo(w * 0.8, h - 165, w, h - 100);
          ctx.lineTo(w, h);
          ctx.lineTo(0, h);
          ctx.closePath();
          ctx.fill();

          // Treetop canopy along top
          const canopyColors = ['#16A34A', '#22C55E', '#4ADE80'];
          for (let i = -1; i <= 10; i++) {
            ctx.fillStyle = canopyColors[i % canopyColors.length];
            ctx.beginPath();
            ctx.arc((w / 9) * i, 26, 62, 0, Math.PI * 2);
            ctx.fill();
          }

          // Grass floor & lane markers
          ctx.fillStyle = '#65A30D';
          ctx.fillRect(0, h - 72, w, 72);
          ctx.fillStyle = '#84CC16';
          ctx.fillRect(0, h - 72, w, 16);

          for (const ratio of LANE_RATIOS) {
            ctx.fillStyle = 'rgba(255,255,255,0.28)';
            ctx.beginPath();
            ctx.ellipse(ratio * w, h - 42, 54, 14, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          // Draw falling fruits
          for (const item of itemsRef.current) {
            ctx.save();
            ctx.translate(item.x, item.y);
            ctx.rotate(item.rot * 0.25);

            if (item.kind === 'apple') {
              ctx.fillStyle = '#EF4444';
              ctx.beginPath();
              ctx.arc(0, 0, 21, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#FCA5A5';
              ctx.beginPath();
              ctx.arc(-6, -7, 6, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#16A34A';
              ctx.beginPath();
              ctx.ellipse(6, -21, 8, 4, -0.4, 0, Math.PI * 2);
              ctx.fill();
            } else if (item.kind === 'orange') {
              ctx.fillStyle = '#F97316';
              ctx.beginPath();
              ctx.arc(0, 0, 21, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#FDBA74';
              ctx.beginPath();
              ctx.arc(-7, -7, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#15803D';
              ctx.fillRect(-2, -25, 4, 7);
            } else if (item.kind === 'banana') {
              ctx.strokeStyle = '#FACC15';
              ctx.lineWidth = 13;
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.arc(0, 4, 18, Math.PI * 1.15, Math.PI * 1.9);
              ctx.stroke();
            } else if (item.kind === 'golden') {
              ctx.fillStyle = '#FDE047';
              ctx.shadowColor = '#FACC15';
              ctx.shadowBlur = 16;
              ctx.beginPath();
              ctx.arc(0, 0, 24, 0, Math.PI * 2);
              ctx.fill();
              ctx.shadowBlur = 0;
              ctx.fillStyle = '#CA8A04';
              ctx.font = 'bold 18px Outfit, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('★', 0, 1);
            } else {
              // Pinecone hazard
              ctx.fillStyle = '#475569';
              ctx.beginPath();
              ctx.arc(0, 0, 20, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = '#EF4444';
              ctx.font = 'bold 18px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('✖', 0, 1);
            }
            ctx.restore();
          }

          // Draw Mascots + Woven Basket
          for (const p of playersRef.current) {
            const px = p.x * w;
            const py = h - 72 - p.jumpOffset;
            const scale = p.catchFlash > 0 ? 1.1 : 1;

            ctx.save();
            ctx.translate(px, py);
            ctx.scale(scale, scale);

            // Shadow
            ctx.fillStyle = 'rgba(0,0,0,0.22)';
            ctx.beginPath();
            ctx.ellipse(0, p.jumpOffset + 8, 34, 9, 0, 0, Math.PI * 2);
            ctx.fill();

            // Character body (P1 = Red Cloud, P2 = Blue Spiky, matching cover art!)
            if (p.id === 1) {
              ctx.fillStyle = '#FF3B24';
              const lobes = [
                [-20, -26, 15],
                [20, -26, 15],
                [-14, -46, 16],
                [14, -46, 16],
                [0, -52, 18],
                [0, -30, 26],
              ];
              for (const [lx, ly, lr] of lobes) {
                ctx.beginPath();
                ctx.arc(lx, ly, lr, 0, Math.PI * 2);
                ctx.fill();
              }
            } else {
              ctx.fillStyle = '#0055FF';
              ctx.beginPath();
              ctx.arc(0, -34, 28, 0, Math.PI * 2);
              ctx.fill();
              for (let a = -2.2; a <= 0.8; a += 0.6) {
                ctx.beginPath();
                ctx.moveTo(Math.cos(a - 0.24) * 22, -34 + Math.sin(a - 0.24) * 22);
                ctx.lineTo(Math.cos(a) * 42, -34 + Math.sin(a) * 42);
                ctx.lineTo(Math.cos(a + 0.24) * 22, -34 + Math.sin(a + 0.24) * 22);
                ctx.closePath();
                ctx.fill();
              }
            }

            // Expressive eyes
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

            // Woven basket held in front
            ctx.fillStyle = '#D97706';
            ctx.beginPath();
            ctx.moveTo(-36, -18);
            ctx.lineTo(36, -18);
            ctx.lineTo(26, 8);
            ctx.lineTo(-26, 8);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#F59E0B';
            ctx.fillRect(-38, -22, 76, 8);

            // Tag label
            ctx.fillStyle = '#0F172A';
            ctx.font = 'bold 11px Plus Jakarta Sans, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(p.id === 1 ? 'TÚ' : p.isCpu ? 'CPU' : 'J2', 0, 24);
            ctx.restore();
          }

          // Draw Floating Popups
          for (const pop of popupsRef.current) {
            ctx.save();
            ctx.globalAlpha = Math.min(1, pop.life * 1.4);
            ctx.font = '800 22px Outfit, sans-serif';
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
      className={`relative w-full overflow-hidden select-none bg-sky-300 ${
        fullscreenLayout ? 'h-full' : 'h-[620px] rounded-3xl border border-slate-700'
      }`}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />

      {/* Top HUD */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-red-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
            <RedHudHead className="w-7 h-7" />
            <span className="font-display font-extrabold text-white text-xl tabular-nums">
              {scoreP1}
            </span>
          </div>
          <div className="flex items-center gap-2 bg-blue-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
            <BlueHudHead className="w-7 h-7" />
            <span className="font-display font-extrabold text-white text-xl tabular-nums">
              {scoreP2}
            </span>
          </div>
          {comboP1 >= 3 && (
            <div className="bg-amber-400 text-slate-950 font-display font-extrabold text-xs px-2.5 py-1 rounded-xl border-2 border-white shadow">
              RACHA x{comboP1}
            </div>
          )}
        </div>

        <div className="bg-slate-950/90 border-2 border-white/80 rounded-2xl px-4 py-1.5 text-white font-mono tabular-nums font-extrabold text-lg shadow-lg">
          🍎 {remainingSec}s
        </div>
      </div>

      {/* Discreet on-screen lane/jump buttons for mouse/touch testing */}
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

      {/* Ready / Finished Modal */}
      {phase !== 'PLAYING' && (
        <div className="absolute inset-0 z-30 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-lime-400 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-5 shadow-2xl">
            <div className="inline-flex items-center gap-2 bg-red-500 text-white font-display font-extrabold text-sm px-4 py-1 rounded-full">
              {phase === 'READY' ? '🍎 CAZAFRUTAS MOKO' : '🏆 ¡TIEMPO COMPLETADO!'}
            </div>

            {phase === 'READY' ? (
              <>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  ¡Atrapa todas las frutas con tu cesta!
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Muévete a <strong>Izquierda / Centro / Derecha</strong> frente a la cámara para
                  coger manzanas, plátanos y naranjas. ¡<strong>Salta</strong> para alcanzar las
                  frutas doradas y esquiva las piñas oscuras!
                </p>

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(1)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border-2 cursor-pointer ${
                      playerCount === 1
                        ? 'bg-red-500 text-white border-red-600'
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
                    {scoreP1 >= scoreP2 ? '¡Gana Rojo!' : '¡Gana Azul!'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-3">
                    <div className="text-xs font-bold text-red-600">Rojo (J1)</div>
                    <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                      {scoreP1}
                    </div>
                  </div>
                  <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-3">
                    <div className="text-xs font-bold text-blue-600">
                      {playerCount === 1 ? 'Azul (CPU)' : 'Azul (J2)'}
                    </div>
                    <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                      {scoreP2}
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
              className="w-full h-12 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-display font-extrabold text-lg shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              {phase === 'READY' ? '¡EMPEZAR CAZAFRUTAS!' : 'JUGAR OTRA VEZ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
