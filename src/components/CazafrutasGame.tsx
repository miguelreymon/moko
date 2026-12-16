import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Play, RotateCcw, Sparkles, Trophy, User, Users } from 'lucide-react';
import {
  BlueSpikyCharacter,
  CartoonCloud,
  CartoonStar,
  CartoonTree,
  CornerFoliage,
  FairytaleCastle,
  MeadowGround,
  PlayerScoreSticker,
  RedCloudCharacter,
  SkyBackdrop,
  StopwatchCountdownBar,
  TakeoffStreaks,
  type CharacterAnimPose,
  type SmokeParticle,
} from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, LanePosition, TelemetryPacket } from '../types/game';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface CazafrutasGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  onSwitchTo3D?: () => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'FINISHED';
type FruitKind = 'apple' | 'banana' | 'orange' | 'golden' | 'pinecone';

interface FallingFruit {
  id: number;
  kind: FruitKind;
  lane: 0 | 1 | 2;
  x: number;
  y: number;
  vy: number;
  rotDeg: number;
  vRot: number;
  highBonus: boolean;
}

interface FloatingWord {
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
}

interface PlayerRuntime {
  id: 1 | 2;
  isCpu: boolean;
  lane: 0 | 1 | 2;
  x: number;
  yOffset: number;
  vy: number;
  airborne: boolean;
  squashTimer: number;
  streakTimer: number;
  laughTimer: number;
  tiltDeg: number;
  score: number;
  combo: number;
  lastJumpSeq: number | null;
  lastLane: LanePosition;
  cpuTimer: number;
}

const DURATION_OPTIONS = [30, 45, 60];
const LANE_X: readonly [number, number, number] = [285, 600, 915];
const GROUND_Y = 518;
const SMOKE_POOL_SIZE = 24;

function laneToIdx(lane: LanePosition): 0 | 1 | 2 {
  if (lane === 'MOVE_LEFT') return 0;
  if (lane === 'MOVE_RIGHT') return 2;
  return 1;
}

const WovenBasketSvg = memo(function WovenBasketSvg({ highlight = false }: { highlight?: boolean }) {
  return (
    <g>
      <path
        d="M -42 -12 L 42 -12 L 31 20 C 29 25 24 27 18 27 L -18 27 C -24 27 -29 25 -31 20 Z"
        fill="#D97706"
        stroke="#FFFFFF"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <line x1="-22" y1="-10" x2="-16" y2="25" stroke="#92400E" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="0" y1="-10" x2="0" y2="25" stroke="#92400E" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="22" y1="-10" x2="16" y2="25" stroke="#92400E" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="-34" y1="6" x2="34" y2="6" stroke="#B45309" strokeWidth="3.5" />
      <rect
        x="-46"
        y="-20"
        width="92"
        height="12"
        rx="6"
        fill={highlight ? '#FDE047' : '#F59E0B'}
        stroke="#FFFFFF"
        strokeWidth="3.5"
      />
    </g>
  );
});

const FallingFruitSvg = memo(function FallingFruitSvg({
  item,
  setRef,
}: {
  item: FallingFruit;
  setRef: (el: SVGGElement | null) => void;
}) {
  return (
    <g ref={setRef} transform={`translate(${item.x}, ${item.y}) rotate(${item.rotDeg})`}>
      {item.kind === 'apple' && (
        <g>
          <circle cx="0" cy="2" r="24" fill="#EF4444" stroke="#FFFFFF" strokeWidth="4" />
          <ellipse cx="-8" cy="-6" rx="7" ry="4.5" transform="rotate(-25 -8 -6)" fill="#FCA5A5" />
          <rect x="-2.5" y="-29" width="5" height="10" rx="2" fill="#78350F" />
          <ellipse cx="9" cy="-24" rx="10" ry="5" transform="rotate(-22 9 -24)" fill="#22C55E" stroke="#FFFFFF" strokeWidth="2" />
        </g>
      )}
      {item.kind === 'orange' && (
        <g>
          <circle cx="0" cy="2" r="24" fill="#F97316" stroke="#FFFFFF" strokeWidth="4" />
          <ellipse cx="-8" cy="-6" rx="6.5" ry="4" transform="rotate(-20 -8 -6)" fill="#FED7AA" />
          <circle cx="0" cy="-21" r="4" fill="#15803D" />
          <ellipse cx="9" cy="-24" rx="9" ry="4.5" transform="rotate(-18 9 -24)" fill="#22C55E" stroke="#FFFFFF" strokeWidth="2" />
        </g>
      )}
      {item.kind === 'banana' && (
        <g>
          <path
            d="M -24 10 Q -4 26 24 -12 Q 8 6 -16 -2 Z"
            fill="#FACC15"
            stroke="#FFFFFF"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="-12" r="3.5" fill="#78350F" />
          <circle cx="-24" cy="10" r="3.5" fill="#78350F" />
        </g>
      )}
      {item.kind === 'golden' && (
        <g>
          <circle cx="0" cy="0" r="34" fill="#FEF08A" opacity="0.45" />
          <path
            d="M 0 -28 L 8 -9 L 28 -8 L 12 6 L 17 26 L 0 15 L -17 26 L -12 6 L -28 -8 L -8 -9 Z"
            fill="#FACC15"
            stroke="#FFFFFF"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <circle cx="-6" cy="-6" r="4" fill="#FEF9C3" />
        </g>
      )}
      {item.kind === 'pinecone' && (
        <g>
          <polygon
            points="0,-28 9,-16 24,-20 18,-5 30,4 16,12 20,26 5,20 0,30 -5,20 -20,26 -16,12 -30,4 -18,-5 -24,-20 -9,-16"
            fill="#334155"
            stroke="#FFFFFF"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <circle cx="-7" cy="-3" r="4" fill="#EF4444" />
          <circle cx="7" cy="-3" r="4" fill="#EF4444" />
          <path d="M -8 10 Q 0 5 8 10" fill="none" stroke="#EF4444" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}
    </g>
  );
});

export function CazafrutasGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  onSwitchTo3D,
  externalPaused = false,
  fullscreenLayout = false,
}: CazafrutasGameProps) {
  const [phase, setPhase] = useState<Phase>('READY');
  const [durationSec, setDurationSec] = useState<number>(45);
  const [remainingSecCeil, setRemainingSecCeil] = useState<number>(45);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [comboP1, setComboP1] = useState(0);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);
  const [words, setWords] = useState<FloatingWord[]>([]);
  const [activeFruits, setActiveFruits] = useState<FallingFruit[]>([]);
  const [blink, setBlink] = useState(false);
  const [p1Flags, setP1Flags] = useState({ airborne: false, laughing: false });
  const [p2Flags, setP2Flags] = useState({ airborne: false, laughing: false });

  const phaseRef = useRef<Phase>('READY');
  const durationSecRef = useRef<number>(45);
  const telP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const telP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const externalPausedRef = useRef(externalPaused);
  externalPausedRef.current = externalPaused;

  const itemsRef = useRef<FallingFruit[]>([]);
  const fruitElemMapRef = useRef<Map<number, SVGGElement>>(new Map());
  const smokeRef = useRef<SmokeParticle[]>([]);
  const nextIdRef = useRef(1);
  const wordIdRef = useRef(1);
  const spawnTimerRef = useRef(0.35);
  const startTimeRef = useRef(0);
  const recordedFinishRef = useRef(false);

  const lastHudSnapshotRef = useRef({
    remCeil: 45,
    s1: 0,
    s2: 0,
    c1: 0,
  });
  const p1FlagsRef = useRef({ airborne: false, laughing: false });
  const p2FlagsRef = useRef({ airborne: false, laughing: false });
  const blinkRef = useRef(false);

  // Imperative SVG DOM refs
  const cloud1Ref = useRef<SVGGElement | null>(null);
  const cloud2Ref = useRef<SVGGElement | null>(null);
  const cloud3Ref = useRef<SVGGElement | null>(null);
  const star1Ref = useRef<SVGGElement | null>(null);
  const star2Ref = useRef<SVGGElement | null>(null);
  const star3Ref = useRef<SVGGElement | null>(null);
  const streak1GroupRef = useRef<SVGGElement | null>(null);
  const streak2GroupRef = useRef<SVGGElement | null>(null);
  const p1GroupRef = useRef<SVGGElement | null>(null);
  const p1BasketRef = useRef<SVGGElement | null>(null);
  const p2GroupRef = useRef<SVGGElement | null>(null);
  const p2BasketRef = useRef<SVGGElement | null>(null);
  const p1LabelRef = useRef<SVGGElement | null>(null);
  const p2LabelRef = useRef<SVGGElement | null>(null);
  const smokeGroupRefs = useRef<(SVGGElement | null)[]>([]);
  const smokeCircleMainRefs = useRef<(SVGCircleElement | null)[]>([]);
  const smokeCircleLeftRefs = useRef<(SVGCircleElement | null)[]>([]);
  const smokeCircleRightRefs = useRef<(SVGCircleElement | null)[]>([]);

  const playersRef = useRef<[PlayerRuntime, PlayerRuntime]>([
    {
      id: 1,
      isCpu: false,
      lane: 1,
      x: LANE_X[1],
      yOffset: 0,
      vy: 0,
      airborne: false,
      squashTimer: 0,
      streakTimer: 0,
      laughTimer: 0,
      tiltDeg: 0,
      score: 0,
      combo: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0,
    },
    {
      id: 2,
      isCpu: false,
      lane: 2,
      x: LANE_X[2],
      yOffset: 0,
      vy: 0,
      airborne: false,
      squashTimer: 0,
      streakTimer: 0,
      laughTimer: 0,
      tiltDeg: 0,
      score: 0,
      combo: 0,
      lastJumpSeq: null,
      lastLane: 'CENTER',
      cpuTimer: 0.4,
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
    playersRef.current[1].isCpu = false;
  }, [playerCount]);
  useEffect(() => {
    onGameStateRef.current = onGameStateChange;
  }, [onGameStateChange]);

  const spawnSmokeBurst = useCallback(
    (x: number, y: number, tint: 'blue' | 'red' | 'white', count: number) => {
      const next: SmokeParticle[] = [];
      for (let i = 0; i < count; i++) {
        const angle = Math.PI + (Math.random() - 0.5) * Math.PI * 0.9;
        const speed = 75 + Math.random() * 145;
        next.push({
          id: nextIdRef.current++,
          x: x + (Math.random() - 0.5) * 34,
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(angle) * speed * (Math.random() > 0.5 ? 1 : -1),
          vy: -Math.abs(Math.sin(angle) * speed) - 25,
          radius: 10 + Math.random() * 12,
          life: 1,
          tint: i % 2 === 0 ? 'white' : tint,
        });
      }
      smokeRef.current = [...smokeRef.current.slice(-26), ...next];
    },
    [],
  );

  const spawnWord = useCallback((text: string, x: number, y: number, color: string) => {
    const id = wordIdRef.current++;
    setWords((prev) => [...prev.slice(-5), { id, text, x, y, color }]);
    window.setTimeout(() => {
      setWords((prev) => prev.filter((w) => w.id !== id));
    }, 750);
  }, []);

  const triggerJump = useCallback(
    (slot: 1 | 2) => {
      if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
      const p = playersRef.current[slot - 1];
      if (!p.airborne && p.yOffset <= 4) {
        p.vy = 760;
        p.airborne = true;
        p.squashTimer = 0.12;
        p.streakTimer = 0.26;
        p.laughTimer = 0.4;
        spawnSmokeBurst(p.x, 534, slot === 1 ? 'blue' : 'red', 5);
        if (slot === 1) soundFx.playFunnyJumpP1();
        else soundFx.playFunnyJumpP2();
      }
    },
    [spawnSmokeBurst],
  );

  const moveLane = useCallback((slot: 1 | 2, delta: -1 | 1) => {
    if (phaseRef.current !== 'PLAYING' || externalPausedRef.current) return;
    const p = playersRef.current[slot - 1];
    p.lane = Math.max(0, Math.min(2, p.lane + delta)) as 0 | 1 | 2;
  }, []);

  const applyTelemetryImmediate = useCallback(
    (packet: TelemetryPacket) => {
      if (packet.playerSlot === 2) {
        telP2Ref.current = packet;
        const p2 = playersRef.current[1];
        if (phaseRef.current === 'PLAYING' && !p2.isCpu) {
          if (packet.activeActions.includes('MOVE_LEFT')) p2.lane = 0;
          else if (packet.activeActions.includes('MOVE_RIGHT')) p2.lane = 2;
          if (typeof packet.jumpSeq === 'number' && packet.jumpSeq !== p2.lastJumpSeq) {
            p2.lastJumpSeq = packet.jumpSeq;
            triggerJump(2);
          } else if (packet.activeActions.includes('JUMP') && !p2.airborne) {
            triggerJump(2);
          }
        }
        return;
      }

      telP1Ref.current = packet;
      const p1 = playersRef.current[0];
      if (phaseRef.current === 'PLAYING') {
        if (packet.lane !== p1.lastLane) {
          p1.lane = laneToIdx(packet.lane);
          p1.lastLane = packet.lane;
        }
        if (typeof packet.jumpSeq === 'number' && packet.jumpSeq !== p1.lastJumpSeq) {
          p1.lastJumpSeq = packet.jumpSeq;
          triggerJump(1);
        } else if (packet.activeActions.includes('JUMP') && !p1.airborne) {
          triggerJump(1);
        }

        const p2 = playersRef.current[1];
        if (!p2.isCpu && !telP2Ref.current && packet.p2) {
          if (packet.p2.activeActions.includes('MOVE_LEFT')) p2.lane = 0;
          else if (packet.p2.activeActions.includes('MOVE_RIGHT')) p2.lane = 2;
          if (typeof packet.p2.jumpSeq === 'number' && packet.p2.jumpSeq !== p2.lastJumpSeq) {
            p2.lastJumpSeq = packet.p2.jumpSeq;
            triggerJump(2);
          } else if (packet.p2.activeActions.includes('JUMP') && !p2.airborne) {
            triggerJump(2);
          }
        }
      }
    },
    [triggerJump],
  );

  // Instant zero-React telemetry subscription
  useEffect(() => {
    const t1 = liveTelemetryBus.getLatest(1);
    const t2 = liveTelemetryBus.getLatest(2);
    if (t1) applyTelemetryImmediate(t1);
    if (t2) applyTelemetryImmediate(t2);
    return liveTelemetryBus.subscribeTelemetry(applyTelemetryImmediate);
  }, [applyTelemetryImmediate]);

  const startGameImmediate = useCallback(
    (customSecs?: number) => {
      const secs = customSecs ?? durationSecRef.current;
      durationSecRef.current = secs;
      setDurationSec(secs);

      itemsRef.current = [];
      setActiveFruits([]);
      smokeRef.current = [];
      setWords([]);
      spawnTimerRef.current = 0.25;
      startTimeRef.current = performance.now();
      recordedFinishRef.current = false;
      setUnlockedBadge(null);

      playersRef.current[0] = {
        id: 1,
        isCpu: false,
        lane: 1,
        x: LANE_X[1],
        yOffset: 0,
        vy: 0,
        airborne: false,
        squashTimer: 0,
        streakTimer: 0,
        laughTimer: 0,
        tiltDeg: 0,
        score: 0,
        combo: 0,
        lastJumpSeq: telP1Ref.current?.jumpSeq ?? null,
        lastLane: telP1Ref.current?.lane ?? 'CENTER',
        cpuTimer: 0,
      };
      playersRef.current[1] = {
        id: 2,
        isCpu: false,
        lane: 2,
        x: LANE_X[2],
        yOffset: 0,
        vy: 0,
        airborne: false,
        squashTimer: 0,
        streakTimer: 0,
        laughTimer: 0,
        tiltDeg: 0,
        score: 0,
        combo: 0,
        lastJumpSeq: telP2Ref.current?.jumpSeq ?? null,
        lastLane: telP2Ref.current?.lane ?? 'CENTER',
        cpuTimer: 0.4,
      };

      lastHudSnapshotRef.current = { remCeil: secs, s1: 0, s2: 0, c1: 0 };
      phaseRef.current = 'PLAYING';
      setPhase('PLAYING');
      setScoreP1(0);
      setScoreP2(0);
      setComboP1(0);
      setRemainingSecCeil(secs);
      soundFx.playCountdownTick();
    },
    [],
  );

  const pendingCustomSecsRef = useRef<number | undefined>(undefined);
  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: () => {
      const customSecs = pendingCustomSecsRef.current;
      pendingCustomSecsRef.current = undefined;
      startGameImmediate(customSecs);
    },
    externalPaused,
  });

  const startGame = useCallback(
    (customSecs?: number) => {
      if (isCountingDown) return;
      pendingCustomSecsRef.current = customSecs;
      beginCountdown();
    },
    [beginCountdown, isCountingDown],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if ((phaseRef.current === 'READY' || phaseRef.current === 'FINISHED') && !isCountingDown) {
        startGame();
      }
    },
  });

  useEffect(() => {
    onGameStateRef.current?.({
      game: 'fruit-catcher',
      status: isCountingDown ? 'COUNTDOWN' : phase,
      countdownSec: countdownSec ?? undefined,
      jumps: scoreP1,
      jumpsP2: scoreP2,
      remainingSec: remainingSecCeil,
      durationSec,
      playerCount,
    });
  }, [phase, isCountingDown, countdownSec, scoreP1, scoreP2, remainingSecCeil, durationSec, playerCount]);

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

  // Main 60fps loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let hudSyncAccum = 0;

    const tick = (now: number) => {
      const frameMs = now - lastTime;
      const dt = Math.min(0.05, Math.max(0.001, frameMs / 1000));
      lastTime = now;
      const timeSec = now / 1000;
      const nextBlink = timeSec % 3.6 > 3.46;
      if (nextBlink !== blinkRef.current) {
        blinkRef.current = nextBlink;
        setBlink(nextBlink);
      }

      // Drifting clouds & floating stars via direct SVG transforms
      const c1X = ((180 + timeSec * 12) % 1360) - 80;
      const c2X = ((660 + timeSec * 8) % 1360) - 80;
      const c3X = ((1100 + timeSec * 15) % 1360) - 80;
      cloud1Ref.current?.setAttribute('transform', `translate(${c1X.toFixed(1)}, 185) scale(1.05)`);
      cloud2Ref.current?.setAttribute('transform', `translate(${c2X.toFixed(1)}, 165) scale(0.95)`);
      cloud3Ref.current?.setAttribute('transform', `translate(${c3X.toFixed(1)}, 235) scale(1.1)`);

      star1Ref.current?.setAttribute(
        'transform',
        `translate(205, ${(380 + Math.sin(timeSec * 2.5) * 10).toFixed(1)}) rotate(${(Math.sin(timeSec * 1.8) * 12).toFixed(1)}) scale(0.9)`,
      );
      star2Ref.current?.setAttribute(
        'transform',
        `translate(565, ${(185 + Math.cos(timeSec * 2.2) * 10).toFixed(1)}) rotate(${(Math.cos(timeSec * 1.5) * 14).toFixed(1)}) scale(1.0)`,
      );
      star3Ref.current?.setAttribute(
        'transform',
        `translate(1040, ${(210 + Math.sin(timeSec * 2.8 + 1) * 10).toFixed(1)}) rotate(${(Math.sin(timeSec * 2) * 12).toFixed(1)}) scale(0.9)`,
      );

      if (phaseRef.current === 'PLAYING' && externalPausedRef.current) {
        startTimeRef.current += frameMs;
      }

      if (phaseRef.current === 'PLAYING' && !externalPausedRef.current) {
        const elapsedMs = now - startTimeRef.current;
        const totalMs = durationSecRef.current * 1000;
        const remMs = Math.max(0, totalMs - elapsedMs);

        if (remMs <= 0) {
          phaseRef.current = 'FINISHED';
          setPhase('FINISHED');
          setRemainingSecCeil(0);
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
          const elapsedSec = elapsedMs / 1000;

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
            } else if (t1.activeActions.includes('JUMP') && !p1.airborne) {
              triggerJump(1);
            }
          }

          const p2 = playersRef.current[1];
          if (playerCountRef.current === 2) {
            const t2 =
              telP2Ref.current ??
              (telP1Ref.current?.p2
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
              } else if (t2.activeActions.includes('JUMP') && !p2.airborne) {
                triggerJump(2);
              }
            }
          }

          // Spawn falling fruits (only reconciles React list on spawn/despawn)
          let fruitsMutated = false;
          spawnTimerRef.current -= dt;
          if (spawnTimerRef.current <= 0) {
            spawnTimerRef.current = Math.max(0.36, 0.72 - elapsedSec * 0.005);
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
              x: LANE_X[lane],
              y: 95,
              vy: 210 + Math.min(130, elapsedSec * 2.4) + Math.random() * 65,
              rotDeg: Math.random() * 30 - 15,
              vRot: (Math.random() - 0.5) * 85,
              highBonus,
            });
            fruitsMutated = true;
          }

          // Update falling items & collisions + direct SVG element transforms
          const keptItems: FallingFruit[] = [];
          for (const item of itemsRef.current) {
            item.y += item.vy * dt;
            item.rotDeg += item.vRot * dt;
            item.x = LANE_X[item.lane];

            let caught = false;
            for (const p of playersRef.current) {
              if (playerCountRef.current === 1 && p.id === 2) continue;
              const basketY = GROUND_Y - p.yOffset - 24;
              const dx = Math.abs(item.x - p.x);
              const dy = Math.abs(item.y - basketY);
              if (dx < 82 && dy < 66) {
                caught = true;
                if (item.kind === 'pinecone') {
                  p.score = Math.max(0, p.score - 2);
                  p.combo = 0;
                  soundFx.playObstacleBonk();
                  spawnWord('-2 ¡Pincha!', p.x, basketY - 95, '#EF4444');
                } else {
                  const pts = item.kind === 'golden' ? 4 : item.kind === 'banana' ? 2 : 1;
                  p.combo += 1;
                  const bonus = p.combo >= 5 ? 1 : 0;
                  p.score += pts + bonus;
                  p.laughTimer = 0.45;
                  p.squashTimer = 0.12;
                  spawnSmokeBurst(p.x, basketY - 12, p.id === 1 ? 'blue' : 'red', 4);
                  if (item.kind === 'golden') soundFx.playCoinCollect();
                  else soundFx.playFruitPop();
                  spawnWord(
                    item.kind === 'golden' ? `+${pts + bonus} ¡DORADA!` : `+${pts + bonus}`,
                    p.x,
                    basketY - 95,
                    item.kind === 'golden' ? '#FDE047' : '#FFFFFF',
                  );
                }
                break;
              }
            }

            if (!caught && item.y < 548) {
              keptItems.push(item);
              const el = fruitElemMapRef.current.get(item.id);
              if (el) {
                el.setAttribute(
                  'transform',
                  `translate(${item.x.toFixed(1)}, ${item.y.toFixed(1)}) rotate(${item.rotDeg.toFixed(1)})`,
                );
              }
            } else {
              fruitsMutated = true;
            }
          }
          itemsRef.current = keptItems;
          if (fruitsMutated) {
            setActiveFruits([...keptItems]);
          }

          hudSyncAccum += dt;
          if (hudSyncAccum >= 0.08) {
            hudSyncAccum = 0;
            const remCeil = Math.ceil(remMs / 1000);
            const s1 = playersRef.current[0].score;
            const s2 = playersRef.current[1].score;
            const c1 = playersRef.current[0].combo;
            const prev = lastHudSnapshotRef.current;
            if (remCeil !== prev.remCeil || s1 !== prev.s1 || s2 !== prev.s2 || c1 !== prev.c1) {
              if (remCeil !== prev.remCeil) setRemainingSecCeil(remCeil);
              if (s1 !== prev.s1) setScoreP1(s1);
              if (s2 !== prev.s2) setScoreP2(s2);
              if (c1 !== prev.c1) setComboP1(c1);
              lastHudSnapshotRef.current = { remCeil, s1, s2, c1 };
              onGameStateRef.current?.({
                game: 'fruit-catcher',
                status: 'PLAYING',
                jumps: s1,
                jumpsP2: s2,
                remainingSec: remCeil,
                durationSec: durationSecRef.current,
                playerCount: playerCountRef.current,
              });
            }
          }
        }
      }

      // Step player motion & squash/stretch imperatively via SVG refs
      for (const p of playersRef.current) {
        if (playerCountRef.current === 1 && p.id === 2) continue;
        const targetX = LANE_X[p.lane];
        const dx = targetX - p.x;
        p.x += dx * Math.min(1, dt * 13);
        p.tiltDeg = Math.max(-14, Math.min(14, dx * 0.06));

        if (p.airborne || p.yOffset > 0 || p.vy !== 0) {
          p.yOffset += p.vy * dt;
          p.vy -= 2100 * dt;
          if (p.yOffset <= 0) {
            p.yOffset = 0;
            p.vy = 0;
            if (p.airborne) {
              p.airborne = false;
              p.squashTimer = 0.14;
            }
          }
        }

        p.squashTimer = Math.max(0, p.squashTimer - dt);
        p.streakTimer = Math.max(0, p.streakTimer - dt);
        p.laughTimer = Math.max(0, p.laughTimer - dt);
      }

      const p1 = playersRef.current[0];
      const p2 = playersRef.current[1];

      const applyPlayerDom = (
        p: PlayerRuntime,
        phaseOffset: number,
        charGroup: SVGGElement | null,
        basketGroup: SVGGElement | null,
        labelGroup: SVGGElement | null,
        streakGroup: SVGGElement | null,
        flagsRef: React.MutableRefObject<{ airborne: boolean; laughing: boolean }>,
        setFlags: React.Dispatch<React.SetStateAction<{ airborne: boolean; laughing: boolean }>>,
      ) => {
        const idleBob = !p.airborne ? Math.sin(timeSec * 3.5 + phaseOffset) * 3 : 0;
        const yOff = Math.max(0, p.yOffset + idleBob);
        let scaleX = 1;
        let scaleY = 1;
        if (p.squashTimer > 0) {
          if (p.airborne) {
            scaleX = 0.9;
            scaleY = 1.14;
          } else {
            scaleX = 1.12;
            scaleY = 0.88;
          }
        }
        charGroup?.setAttribute(
          'transform',
          `translate(${p.x.toFixed(1)}, ${(GROUND_Y - yOff).toFixed(1)}) rotate(${p.tiltDeg.toFixed(1)}) scale(${scaleX}, ${scaleY})`,
        );
        basketGroup?.setAttribute(
          'transform',
          `translate(${p.x.toFixed(1)}, ${(GROUND_Y - yOff - 18).toFixed(1)}) rotate(${p.tiltDeg.toFixed(1)})`,
        );
        labelGroup?.setAttribute('transform', `translate(${p.x.toFixed(1)}, 0)`);
        const streakVal = p.streakTimer / 0.26;
        if (streakGroup) {
          if (streakVal > 0.05) {
            streakGroup.style.display = 'inline';
            streakGroup.setAttribute(
              'transform',
              `translate(${p.x.toFixed(1)}, 536)`,
            );
            streakGroup.setAttribute('opacity', streakVal.toFixed(2));
          } else {
            streakGroup.style.display = 'none';
          }
        }
        const laughing = p.laughTimer > 0;
        if (flagsRef.current.airborne !== p.airborne || flagsRef.current.laughing !== laughing) {
          flagsRef.current = { airborne: p.airborne, laughing };
          setFlags(flagsRef.current);
        }
      };

      applyPlayerDom(
        p1,
        0,
        p1GroupRef.current,
        p1BasketRef.current,
        p1LabelRef.current,
        streak1GroupRef.current,
        p1FlagsRef,
        setP1Flags,
      );
      if (playerCountRef.current === 2) {
        applyPlayerDom(
          p2,
          1.3,
          p2GroupRef.current,
          p2BasketRef.current,
          p2LabelRef.current,
          streak2GroupRef.current,
          p2FlagsRef,
          setP2Flags,
        );
      }

      // Step smoke puffs imperatively
      if (smokeRef.current.length > 0) {
        const nextSmoke: SmokeParticle[] = [];
        for (const s of smokeRef.current) {
          const life = s.life - dt * 2.2;
          if (life > 0) {
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            s.vy += 160 * dt;
            s.life = life;
            nextSmoke.push(s);
          }
        }
        smokeRef.current = nextSmoke;
      }

      const activeSmoke = smokeRef.current;
      for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
        const g = smokeGroupRefs.current[i];
        if (!g) continue;
        const s = activeSmoke[i];
        if (!s) {
          if (g.style.display !== 'none') g.style.display = 'none';
          continue;
        }
        if (g.style.display === 'none') g.style.display = 'inline';
        const scale = 0.65 + (1 - s.life) * 0.75;
        g.setAttribute(
          'transform',
          `translate(${s.x.toFixed(1)}, ${s.y.toFixed(1)}) scale(${scale.toFixed(2)})`,
        );
        g.setAttribute('opacity', Math.max(0, Math.min(1, s.life * 1.15)).toFixed(2));
        const fill = s.tint === 'blue' ? '#DBEAFE' : s.tint === 'red' ? '#FFE4E6' : '#FFFFFF';
        const stroke = s.tint === 'blue' ? '#93C5FD' : s.tint === 'red' ? '#FDA4AF' : '#E2E8F0';
        const c1 = smokeCircleMainRefs.current[i];
        const c2 = smokeCircleLeftRefs.current[i];
        const c3 = smokeCircleRightRefs.current[i];
        if (c1) {
          c1.setAttribute('r', s.radius.toFixed(1));
          c1.setAttribute('fill', fill);
          c1.setAttribute('stroke', stroke);
        }
        if (c2) {
          c2.setAttribute('cx', (-s.radius * 0.55).toFixed(1));
          c2.setAttribute('cy', (s.radius * 0.2).toFixed(1));
          c2.setAttribute('r', (s.radius * 0.65).toFixed(1));
          c2.setAttribute('fill', fill);
        }
        if (c3) {
          c3.setAttribute('cx', (s.radius * 0.55).toFixed(1));
          c3.setAttribute('cy', (s.radius * 0.2).toFixed(1));
          c3.setAttribute('r', (s.radius * 0.6).toFixed(1));
          c3.setAttribute('fill', fill);
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [spawnSmokeBurst, spawnWord, triggerJump]);

  const progressPct = Math.max(
    0,
    Math.min(100, (remainingSecCeil / Math.max(1, durationSec)) * 100),
  );

  const pose1Discrete = useMemo<CharacterAnimPose>(
    () => ({
      yOffset: 0,
      scaleX: 1,
      scaleY: 1,
      tiltDeg: 0,
      airborne: p1Flags.airborne,
      laughing: p1Flags.laughing,
      blink,
    }),
    [p1Flags.airborne, p1Flags.laughing, blink],
  );

  const pose2Discrete = useMemo<CharacterAnimPose>(
    () => ({
      yOffset: 0,
      scaleX: 1,
      scaleY: 1,
      tiltDeg: 0,
      airborne: p2Flags.airborne,
      laughing: p2Flags.laughing,
      blink,
    }),
    [p2Flags.airborne, p2Flags.laughing, blink],
  );

  const winnerTitle =
    playerCount === 1
      ? '¡Buena cosecha!'
      : scoreP1 > scoreP2
        ? '¡Ganó Chispa Azul!'
        : scoreP2 > scoreP1
          ? '¡Ganó Nube Roja!'
          : '¡Empate de frutas!';

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden select-none bg-[#0073FF]'
          : 'relative w-full aspect-video min-h-[390px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/80 shadow-2xl select-none bg-[#0073FF]'
      }
    >
      {/* Animated Layered Cartoon SVG World matching Concurso de Saltos 2D */}
      <svg
        viewBox="0 0 1200 675"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full block"
        aria-hidden="true"
      >
        <SkyBackdrop />

        <g ref={cloud1Ref} transform="translate(180, 185) scale(1.05)">
          <CartoonCloud x={0} y={0} scale={1} />
        </g>
        <g ref={cloud2Ref} transform="translate(660, 165) scale(0.95)">
          <CartoonCloud x={0} y={0} scale={1} />
        </g>
        <g ref={cloud3Ref} transform="translate(1100, 235) scale(1.1)">
          <CartoonCloud x={0} y={0} scale={1} />
        </g>

        <FairytaleCastle />
        <CartoonTree />
        <MeadowGround playerCount={2} />

        {/* Lane landing pads for Left / Center / Right */}
        {LANE_X.map((lx) => (
          <g key={lx} transform={`translate(${lx}, 548)`}>
            <ellipse cx="0" cy="0" rx="76" ry="12" fill="#FFFFFF" opacity="0.28" />
            <ellipse cx="0" cy="0" rx="58" ry="8" fill="#4D7C0F" opacity="0.32" />
          </g>
        ))}

        {/* Floating Golden Stars */}
        <g ref={star1Ref} transform="translate(205, 380) scale(0.9)">
          <CartoonStar x={0} y={0} scale={1} rotation={0} />
        </g>
        <g ref={star2Ref} transform="translate(565, 185) scale(1.0)">
          <CartoonStar x={0} y={0} scale={1} rotation={0} />
        </g>
        <g ref={star3Ref} transform="translate(1040, 210) scale(0.9)">
          <CartoonStar x={0} y={0} scale={1} rotation={0} />
        </g>

        {/* Falling Cartoon Fruits */}
        {activeFruits.map((item) => (
          <FallingFruitSvg
            key={item.id}
            item={item}
            setRef={(el) => {
              if (el) fruitElemMapRef.current.set(item.id, el);
              else fruitElemMapRef.current.delete(item.id);
            }}
          />
        ))}

        {/* Takeoff Streaks */}
        <g ref={streak1GroupRef} style={{ display: 'none' }}>
          <TakeoffStreaks x={0} y={0} intensity={1} />
        </g>
        {playerCount === 2 && (
          <g ref={streak2GroupRef} style={{ display: 'none' }}>
            <TakeoffStreaks x={0} y={0} intensity={1} />
          </g>
        )}

        {/* Pre-allocated Smoke Pool */}
        <g id="asset-smoke-puffs" pointerEvents="none">
          {Array.from({ length: SMOKE_POOL_SIZE }, (_, idx) => (
            <g
              key={idx}
              ref={(el) => {
                smokeGroupRefs.current[idx] = el;
              }}
              style={{ display: 'none' }}
            >
              <circle
                ref={(el) => {
                  smokeCircleMainRefs.current[idx] = el;
                }}
                cx="0"
                cy="0"
                r="14"
                fill="#FFFFFF"
                stroke="#E2E8F0"
                strokeWidth="2.5"
              />
              <circle
                ref={(el) => {
                  smokeCircleLeftRefs.current[idx] = el;
                }}
                cx="-8"
                cy="3"
                r="9"
                fill="#FFFFFF"
              />
              <circle
                ref={(el) => {
                  smokeCircleRightRefs.current[idx] = el;
                }}
                cx="8"
                cy="3"
                r="8"
                fill="#FFFFFF"
              />
            </g>
          ))}
        </g>

        {/* Player 1: Blue Spiky + Woven Basket */}
        <g ref={p1GroupRef} transform={`translate(${LANE_X[1]}, ${GROUND_Y})`}>
          <BlueSpikyCharacter x={0} baseY={0} pose={pose1Discrete} />
        </g>
        <g ref={p1BasketRef} transform={`translate(${LANE_X[1]}, ${GROUND_Y - 18})`}>
          <WovenBasketSvg highlight={p1Flags.laughing} />
        </g>

        {/* Player 2: Red Cloud + Woven Basket */}
        {playerCount === 2 && (
          <>
            <g ref={p2GroupRef} transform={`translate(${LANE_X[2]}, ${GROUND_Y})`}>
              <RedCloudCharacter x={0} baseY={0} pose={pose2Discrete} />
            </g>
            <g ref={p2BasketRef} transform={`translate(${LANE_X[2]}, ${GROUND_Y - 18})`}>
              <WovenBasketSvg highlight={p2Flags.laughing} />
            </g>
          </>
        )}

        {/* Subtle Player Labels on Grass */}
        <g fontFamily="Outfit, system-ui, sans-serif" fontWeight="900" fontSize="16" textAnchor="middle">
          <g ref={p1LabelRef} transform={`translate(${LANE_X[1]}, 0)`}>
            <rect x="-28" y="562" width="56" height="22" rx="11" fill="#0055FF" stroke="#FFFFFF" strokeWidth="2.5" />
            <text x="0" y="578" fill="#FFFFFF">TÚ</text>
          </g>
          {playerCount === 2 && (
            <g ref={p2LabelRef} transform={`translate(${LANE_X[2]}, 0)`}>
              <rect x="-28" y="562" width="56" height="22" rx="11" fill="#F03A17" stroke="#FFFFFF" strokeWidth="2.5" />
              <text x="0" y="578" fill="#FFFFFF">J2</text>
            </g>
          )}
        </g>

        <CornerFoliage />
      </svg>

      {/* Floating Comic Words */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {words.map((w) => (
          <div
            key={w.id}
            style={{
              left: `${(w.x / 1200) * 100}%`,
              top: `${(w.y / 675) * 100}%`,
              color: w.color,
              WebkitTextStroke: '2px #0f172a',
              textShadow: '0 3px 0 #0f172a',
            }}
            className="animate-pop-in -translate-x-1/2 absolute font-display text-2xl sm:text-4xl font-extrabold whitespace-nowrap"
          >
            {w.text}
          </div>
        ))}
      </div>

      {/* Top HUD Matching Concurso de Saltos 2D */}
      <div
        className={`relative z-10 p-3 sm:p-5 flex items-start justify-between gap-2 sm:gap-4 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <div className="flex flex-col items-start gap-2">
          <PlayerScoreSticker player={1} jumps={scoreP1} label="FRUTAS" />
          {comboP1 >= 3 && (
            <div className="bg-amber-400 text-slate-950 font-display font-extrabold text-xs px-3 py-1 rounded-full border-2 border-white shadow">
              RACHA x{comboP1}
            </div>
          )}
        </div>

        <div className="pt-1">
          <StopwatchCountdownBar
            remainingSec={remainingSecCeil}
            durationSec={durationSec}
            progressPct={progressPct}
          />
        </div>

        {playerCount === 2 && (
          <PlayerScoreSticker
            player={2}
            jumps={scoreP2}
            label="FRUTAS"
          />
        )}
      </div>

      <GameCountdownOverlay seconds={countdownSec} />

      {/* Ready Modal */}
      {phase === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/35">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-3xl p-5 sm:p-7 max-w-md w-full text-center shadow-[0_10px_0_#002B80] space-y-4">
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <span className="text-xs font-extrabold text-[#0055FF]">
                Cazafrutas 2D · Estilo Concurso de Saltos
              </span>
              {onSwitchTo3D && (
                <button
                  type="button"
                  onClick={onSwitchTo3D}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-300 hover:bg-amber-200 border-2 border-[#0044CC] text-[11px] font-extrabold text-slate-950 cursor-pointer"
                >
                  <Box className="w-3.5 h-3.5" />
                  Ir a versión 3D
                </button>
              )}
            </div>

            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 mt-0.5">
              ¡Atrapa las frutas con tu cesta!
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Muévete a <strong>Izquierda / Centro / Derecha</strong> para recoger manzanas,
              plátanos y naranjas. <strong>Salta</strong> para cazar estrellas doradas (+4) y
              esquiva las piñas oscuras.
            </p>

            {/* 1 or 2 Players Selector */}
            <div>
              <div className="text-xs font-bold text-slate-500 mb-2">¿Cuántos juegan?</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onPlayerCountChange(1)}
                  className={`h-12 rounded-2xl border-3 font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    playerCount === 1
                      ? 'bg-[#0055FF] text-white border-[#002B80] shadow-[0_3px_0_#002B80]'
                      : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <User className="w-4 h-4" />1 Persona (Solo)
                </button>
                <button
                  type="button"
                  onClick={() => onPlayerCountChange(2)}
                  className={`h-12 rounded-2xl border-3 font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    playerCount === 2
                      ? 'bg-[#F03A17] text-white border-[#991B1B] shadow-[0_3px_0_#991B1B]'
                      : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <Users className="w-4 h-4" />2 Personas
                </button>
              </div>
            </div>

            {/* Duration Picker */}
            <div className="grid grid-cols-3 gap-2">
              {DURATION_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    durationSecRef.current = sec;
                    setDurationSec(sec);
                    lastHudSnapshotRef.current.remCeil = sec;
                    setRemainingSecCeil(sec);
                  }}
                  className={`h-10 rounded-xl border-2 border-[#0044CC] font-mono tabular-nums text-sm font-extrabold transition-colors cursor-pointer ${
                    durationSec === sec
                      ? 'bg-amber-400 text-slate-900'
                      : 'bg-white hover:bg-amber-50 text-slate-700'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => startGame()}
              className="w-full h-14 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:translate-y-0.5 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] font-display text-lg font-extrabold text-slate-950 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-slate-950" />
              ¡Empezar Cazafrutas 2D!
            </button>
          </div>
        </div>
      )}

      {/* Finished Modal */}
      {phase === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/50">
          <div className="animate-pop-in bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-3xl p-6 sm:p-7 max-w-md w-full text-center shadow-[0_10px_0_#002B80] space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-amber-300 border-3 border-slate-900 mx-auto flex items-center justify-center text-slate-900">
              <Trophy className="w-8 h-8" />
            </div>

            <div>
              {unlockedBadge && (
                <div className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  ¡Nuevo logro: {unlockedBadge}!
                </div>
              )}
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                {winnerTitle}
              </h2>
            </div>

            {playerCount === 1 ? (
              <div className="rounded-2xl bg-blue-50 border-2 border-[#0055FF] p-3">
                <div className="text-xs font-extrabold text-[#0055FF]">CHISPA AZUL</div>
                <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#0055FF]">
                  {scoreP1}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-blue-50 border-2 border-[#0055FF] p-3">
                  <div className="text-xs font-extrabold text-[#0055FF]">CHISPA AZUL</div>
                  <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#0055FF]">
                    {scoreP1}
                  </div>
                </div>
                <div className="rounded-2xl bg-rose-50 border-2 border-[#F03A17] p-3">
                  <div className="text-xs font-extrabold text-[#F03A17]">NUBE ROJA</div>
                  <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#F03A17]">
                    {scoreP2}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onPlayerCountChange(1)}
                className={`h-10 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white border-[#002B80]'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}
              >
                1 Persona (Solo)
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange(2)}
                className={`h-10 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#F03A17] text-white border-[#991B1B]'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}
              >
                2 Personas
              </button>
            </div>

            <button
              type="button"
              onClick={() => startGame()}
              className="w-full h-14 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:translate-y-0.5 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] font-display text-lg font-extrabold text-slate-950 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              ¡Jugar otra vez!
            </button>

            {onSwitchTo3D && (
              <button
                type="button"
                onClick={onSwitchTo3D}
                className="w-full h-11 rounded-2xl bg-amber-300 hover:bg-amber-200 border-2 border-[#0044CC] font-display text-sm font-extrabold text-slate-950 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Box className="w-4 h-4" />
                Probar Cazafrutas 3D
              </button>
            )}
          </div>
        </div>
      )}

      {/* Discreet on-screen lane/jump buttons for mouse/touch testing */}
      {!fullscreenLayout && phase === 'PLAYING' && (
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2">
          <button
            type="button"
            onClick={() => moveLane(1, -1)}
            className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-[#0044CC] border-2 border-[#0044CC] text-xs font-extrabold shadow-[0_2px_0_#002B80] cursor-pointer"
          >
            ⬅ Izq
          </button>
          <button
            type="button"
            onClick={() => triggerJump(1)}
            className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 border-2 border-[#0044CC] text-xs font-extrabold shadow-[0_2px_0_#002B80] cursor-pointer"
          >
            ¡SALTA! (Espacio)
          </button>
          <button
            type="button"
            onClick={() => moveLane(1, 1)}
            className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-[#0044CC] border-2 border-[#0044CC] text-xs font-extrabold shadow-[0_2px_0_#002B80] cursor-pointer"
          >
            Der ➡
          </button>
        </div>
      )}
    </div>
  );
}
