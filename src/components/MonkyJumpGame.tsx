import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, Sparkles, Trophy, User, Users } from 'lucide-react';
import {
  getMonkeyProfile,
  MONKEY_ROSTER,
  MonkeyCharacter,
  MonkeyHeadIcon,
  MonkyBackdrop,
  MonkyGround,
  MonkyplayBrandMark,
  MonkyScoreSticker,
  MonkyStopwatchBar,
  MonkyTakeoffStreaks,
  type MonkeyAnimPose,
  type MonkeyVariantId,
  type MonkyBackdropRefs,
  type MonkySmokeParticle,
} from '../assets/monkyJump';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface MonkyJumpGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange?: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type RoundStatus = 'READY' | 'PLAYING' | 'FINISHED';

interface FloatingWord {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
}

interface MonkeyPhys {
  y: number;
  vy: number;
  airborne: boolean;
  squashTimer: number;
  streakTimer: number;
  laughTimer: number;
  padTimer: number;
  tiltSign: number;
}

const BEST_SOLO_KEY = 'saltaplay_monky_jump_best_v1';
const DURATION_OPTIONS = [20, 30, 45, 60];
const MONKEY_WORDS = ['¡UU-AA!', '¡HAZ EL MONO!', '¡BOING!', '¡JIJI!', '¡SUPER MONO!', '¡YUJUU!'];
const SMOKE_POOL_SIZE = 24;
const SMOKE_COLOR_MAP: Record<MonkySmokeParticle['tint'], string> = {
  yellow: '#FEF08A',
  lilac: '#E9D5FF',
  mint: '#D1FAE5',
  coral: '#FECACA',
};

function loadBestSolo(): number {
  try {
    const val = Number(localStorage.getItem(BEST_SOLO_KEY) || '0');
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function saveBestSolo(val: number): void {
  try {
    localStorage.setItem(BEST_SOLO_KEY, String(val));
  } catch {
    // Ignore storage errors
  }
}

export function MonkyJumpGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: MonkyJumpGameProps) {
  const [status, setStatus] = useState<RoundStatus>('READY');
  const [monkeyP1, setMonkeyP1] = useState<MonkeyVariantId>('rey');
  const [monkeyP2, setMonkeyP2] = useState<MonkeyVariantId>('cool');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [remainingSecCeil, setRemainingSecCeil] = useState<number>(30);
  const [jumpsP1, setJumpsP1] = useState(0);
  const [jumpsP2, setJumpsP2] = useState(0);
  const [bestSolo, setBestSolo] = useState<number>(() => loadBestSolo());
  const [isNewRecord, setIsNewRecord] = useState(false);

  const [blink, setBlink] = useState(false);
  const [words, setWords] = useState<FloatingWord[]>([]);
  const [p1Flags, setP1Flags] = useState({ airborne: false, laughing: false });
  const [p2Flags, setP2Flags] = useState({ airborne: false, laughing: false });

  const statusRef = useRef<RoundStatus>(status);
  statusRef.current = status;
  const playerCountRef = useRef(playerCount);
  playerCountRef.current = playerCount;
  const monkeyP1Ref = useRef(monkeyP1);
  monkeyP1Ref.current = monkeyP1;
  const monkeyP2Ref = useRef(monkeyP2);
  monkeyP2Ref.current = monkeyP2;
  const jumpsP1Ref = useRef(jumpsP1);
  jumpsP1Ref.current = jumpsP1;
  const jumpsP2Ref = useRef(jumpsP2);
  jumpsP2Ref.current = jumpsP2;
  const bestSoloRef = useRef(bestSolo);
  bestSoloRef.current = bestSolo;
  const remainingSecRef = useRef(30);
  const p1FlagsRef = useRef({ airborne: false, laughing: false });
  const p2FlagsRef = useRef({ airborne: false, laughing: false });
  const externalPausedRef = useRef(externalPaused);
  externalPausedRef.current = externalPaused;

  // Imperative SVG DOM refs
  const blob1Ref = useRef<SVGCircleElement | null>(null);
  const blob2Ref = useRef<SVGCircleElement | null>(null);
  const centerGlowRef = useRef<SVGEllipseElement | null>(null);
  const crownLRef = useRef<SVGGElement | null>(null);
  const crownRRef = useRef<SVGGElement | null>(null);
  const star1Ref = useRef<SVGPathElement | null>(null);
  const star2Ref = useRef<SVGPathElement | null>(null);
  const brick1Ref = useRef<SVGGElement | null>(null);
  const brick2Ref = useRef<SVGGElement | null>(null);
  const backdropAnimRefs = useMemo<MonkyBackdropRefs>(
    () => ({
      blob1: blob1Ref,
      blob2: blob2Ref,
      centerGlow: centerGlowRef,
      crownL: crownLRef,
      crownR: crownRRef,
      star1: star1Ref,
      star2: star2Ref,
      brick1: brick1Ref,
      brick2: brick2Ref,
    }),
    [],
  );
  const pad1Ref = useRef<SVGGElement | null>(null);
  const pad2Ref = useRef<SVGGElement | null>(null);
  const streak1GroupRef = useRef<SVGGElement | null>(null);
  const streak2GroupRef = useRef<SVGGElement | null>(null);
  const p1GroupRef = useRef<SVGGElement | null>(null);
  const p2GroupRef = useRef<SVGGElement | null>(null);
  const smokeGroupRefs = useRef<(SVGGElement | null)[]>([]);
  const smokeCircleMainRefs = useRef<(SVGCircleElement | null)[]>([]);
  const smokeCircleLeftRefs = useRef<(SVGCircleElement | null)[]>([]);
  const smokeCircleRightRefs = useRef<(SVGCircleElement | null)[]>([]);

  const phys1Ref = useRef<MonkeyPhys>({
    y: 0,
    vy: 0,
    airborne: false,
    squashTimer: 0,
    streakTimer: 0,
    laughTimer: 0,
    padTimer: 0,
    tiltSign: 1,
  });
  const phys2Ref = useRef<MonkeyPhys>({
    y: 0,
    vy: 0,
    airborne: false,
    squashTimer: 0,
    streakTimer: 0,
    laughTimer: 0,
    padTimer: 0,
    tiltSign: -1,
  });

  const smokeRef = useRef<MonkySmokeParticle[]>([]);
  const particleIdRef = useRef(1);
  const wordIdRef = useRef(1);
  const lastJumpMsP1Ref = useRef(0);
  const lastJumpMsP2Ref = useRef(0);
  const wasJumpingP1Ref = useRef(false);
  const wasJumpingP2Ref = useRef(false);
  const lastJumpSeqP1Ref = useRef<number | null>(null);
  const lastJumpSeqP2Ref = useRef<number | null>(null);
  const roundEndTimeRef = useRef(0);
  const lastTickSecondRef = useRef<number>(-1);

  const p1X = playerCount === 1 ? 600 : 385;
  const p2X = 815;
  const groundY = 524;

  const spawnSmokeBurst = useCallback(
    (
      x: number,
      y: number,
      tint: MonkySmokeParticle['tint'],
      count: number,
    ) => {
      const next: MonkySmokeParticle[] = [];
      for (let i = 0; i < count; i++) {
        const angle = Math.PI + (Math.random() - 0.5) * Math.PI * 0.9;
        const speed = 75 + Math.random() * 145;
        next.push({
          id: particleIdRef.current++,
          x: x + (Math.random() - 0.5) * 34,
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(angle) * speed * (Math.random() > 0.5 ? 1 : -1),
          vy: -Math.abs(Math.sin(angle) * speed) - 25,
          radius: 10 + Math.random() * 12,
          life: 1,
          tint,
        });
      }
      smokeRef.current = [...smokeRef.current.slice(-28), ...next];
    },
    [],
  );

  const spawnWord = useCallback((text: string, x: number, y: number, color: string) => {
    const id = wordIdRef.current++;
    setWords((prev) => [...prev.slice(-4), { id, text, x, y, color }]);
    window.setTimeout(() => {
      setWords((prev) => prev.filter((w) => w.id !== id));
    }, 750);
  }, []);

  const triggerJump = useCallback(
    (slot: 1 | 2) => {
      if (externalPausedRef.current) return;
      const now = performance.now();
      const lastRef = slot === 1 ? lastJumpMsP1Ref : lastJumpMsP2Ref;
      if (now - lastRef.current < 260) return;
      lastRef.current = now;

      const phys = slot === 1 ? phys1Ref.current : phys2Ref.current;
      phys.vy = 780;
      phys.airborne = true;
      phys.squashTimer = 0.12;
      phys.streakTimer = 0.28;
      phys.laughTimer = 0.48;
      phys.padTimer = 0.16;
      phys.tiltSign = phys.tiltSign * -1;

      const charX = slot === 1 ? (playerCountRef.current === 1 ? 600 : 385) : 815;
      const profile = getMonkeyProfile(
        slot === 1 ? monkeyP1Ref.current : monkeyP2Ref.current,
      );
      spawnSmokeBurst(charX, 536, profile.smokeTint, 6);

      if (slot === 1) {
        soundFx.playFunnyJumpP1();
      } else {
        soundFx.playFunnyJumpP2();
      }

      if (statusRef.current === 'PLAYING') {
        if (slot === 1) {
          const next = jumpsP1Ref.current + 1;
          jumpsP1Ref.current = next;
          setJumpsP1(next);
          if (next % 5 === 0) {
            soundFx.playMonkeyChirp();
            spawnWord(
              `+1 ${MONKEY_WORDS[next % MONKEY_WORDS.length]}`,
              charX,
              255,
              profile.badgeColor,
            );
          } else {
            spawnWord('+1', charX, 285, '#FFD21F');
          }
        } else {
          const next = jumpsP2Ref.current + 1;
          jumpsP2Ref.current = next;
          setJumpsP2(next);
          if (next % 5 === 0) {
            soundFx.playMonkeyChirp();
            spawnWord(
              `+1 ${MONKEY_WORDS[next % MONKEY_WORDS.length]}`,
              charX,
              255,
              profile.badgeColor,
            );
          } else {
            spawnWord('+1', charX, 285, '#C4A5FF');
          }
        }
      }
    },
    [spawnSmokeBurst, spawnWord],
  );

  const handleTelemetryPacket = useCallback(
    (packet: TelemetryPacket | null) => {
      if (!packet) return;

      if (packet.playerSlot === 2) {
        const seq = packet.jumpSeq;
        let seqTriggered = false;
        if (typeof seq === 'number') {
          if (lastJumpSeqP2Ref.current !== null && seq > lastJumpSeqP2Ref.current) {
            seqTriggered = true;
          }
          lastJumpSeqP2Ref.current = seq;
        }
        const isJumpingP2 = Boolean(packet.calibrated && packet.activeActions.includes('JUMP'));
        if (
          playerCountRef.current === 2 &&
          (seqTriggered || (isJumpingP2 && !wasJumpingP2Ref.current))
        ) {
          triggerJump(2);
        }
        wasJumpingP2Ref.current = isJumpingP2;
        return;
      }

      const p1Active = packet.calibrated && packet.activeActions.includes('JUMP');
      const p2Fallback = playerCountRef.current === 1 ? packet.p2 : undefined;
      const fallbackActive = Boolean(
        p2Fallback && p2Fallback.calibrated && p2Fallback.activeActions.includes('JUMP'),
      );

      const seqP1 = typeof packet.jumpSeq === 'number' ? packet.jumpSeq : 0;
      const seqFallback =
        p2Fallback && typeof p2Fallback.jumpSeq === 'number' ? p2Fallback.jumpSeq : 0;
      const hasSeq =
        typeof packet.jumpSeq === 'number' || typeof p2Fallback?.jumpSeq === 'number';
      const seq = hasSeq ? seqP1 + seqFallback : undefined;
      let seqTriggered = false;
      if (typeof seq === 'number') {
        if (lastJumpSeqP1Ref.current !== null && seq > lastJumpSeqP1Ref.current) {
          seqTriggered = true;
        }
        lastJumpSeqP1Ref.current = seq;
      }

      const isJumping = Boolean(p1Active || fallbackActive);
      if (seqTriggered || (isJumping && !wasJumpingP1Ref.current)) {
        triggerJump(1);
      }
      wasJumpingP1Ref.current = isJumping;

      if (playerCountRef.current === 2 && packet.p2) {
        const p2Source = packet.p2;
        const seq2 = p2Source.jumpSeq;
        let seq2Triggered = false;
        if (typeof seq2 === 'number') {
          if (lastJumpSeqP2Ref.current !== null && seq2 > lastJumpSeqP2Ref.current) {
            seq2Triggered = true;
          }
          lastJumpSeqP2Ref.current = seq2;
        }
        const isJumpingP2 = Boolean(
          p2Source.calibrated && p2Source.activeActions.includes('JUMP'),
        );
        if (seq2Triggered || (isJumpingP2 && !wasJumpingP2Ref.current)) {
          triggerJump(2);
        }
        wasJumpingP2Ref.current = isJumpingP2;
      }
    },
    [triggerJump],
  );

  // Instant zero-React telemetry subscription
  useEffect(() => {
    const t1 = liveTelemetryBus.getLatest(1);
    const t2 = liveTelemetryBus.getLatest(2);
    if (t1) handleTelemetryPacket(t1);
    if (t2) handleTelemetryPacket(t2);
    return liveTelemetryBus.subscribeTelemetry(handleTelemetryPacket);
  }, [handleTelemetryPacket]);

  // Fallback for direct props
  useEffect(() => {
    if (telemetryP1) handleTelemetryPacket(telemetryP1);
  }, [telemetryP1, handleTelemetryPacket]);
  useEffect(() => {
    if (telemetryP2) handleTelemetryPacket(telemetryP2);
  }, [telemetryP2, handleTelemetryPacket]);

  // Keyboard test shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.code === 'Space' || e.code === 'KeyW') {
        e.preventDefault();
        triggerJump(1);
      } else if (
        playerCountRef.current === 2 &&
        (e.code === 'ArrowUp' || e.code === 'Enter')
      ) {
        e.preventDefault();
        triggerJump(2);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerJump]);

  // Periodic cute blink
  useEffect(() => {
    const id = window.setInterval(() => {
      setBlink(true);
      window.setTimeout(() => setBlink(false), 140);
    }, 3300);
    return () => window.clearInterval(id);
  }, []);

  // 60 FPS Imperative SVG Animation, Smoke Pool & 1Hz Countdown Loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();

    const stepMonkey = (
      phys: MonkeyPhys,
      dt: number,
      xPos: number,
      tint: MonkySmokeParticle['tint'],
      idleBounce: number,
    ) => {
      if (phys.airborne || phys.y > 0) {
        phys.y += phys.vy * dt;
        phys.vy -= 1920 * dt;
        if (phys.y <= 0) {
          phys.y = 0;
          phys.vy = 0;
          phys.airborne = false;
          phys.squashTimer = 0.14;
          phys.padTimer = 0.16;
          spawnSmokeBurst(xPos, 540, tint, 5);
          soundFx.playSmokePoof();
        }
      }

      if (phys.squashTimer > 0) phys.squashTimer = Math.max(0, phys.squashTimer - dt);
      if (phys.streakTimer > 0) phys.streakTimer = Math.max(0, phys.streakTimer - dt);
      if (phys.laughTimer > 0) phys.laughTimer = Math.max(0, phys.laughTimer - dt);
      if (phys.padTimer > 0) phys.padTimer = Math.max(0, phys.padTimer - dt);

      const scaleX = phys.squashTimer > 0 ? (phys.airborne ? 0.9 : 1.15) : 1;
      const scaleY = phys.squashTimer > 0 ? (phys.airborne ? 1.12 : 0.85) : 1;

      return {
        yOffset: phys.airborne ? phys.y : idleBounce,
        scaleX,
        scaleY,
        airborne: phys.airborne,
        tiltDeg: phys.airborne ? phys.tiltSign * 6 : 0,
        laughing: phys.laughTimer > 0,
      };
    };

    const tick = (now: number) => {
      const frameMs = now - prevTime;
      const dt = Math.min(frameMs / 1000, 0.05);
      prevTime = now;
      const tSec = now / 1000;

      // Update gentle Monkyplay floating backdrop shapes imperatively
      const floatA = Math.sin(tSec * 1.4) * 8;
      const floatB = Math.cos(tSec * 1.1) * 10;
      blob1Ref.current?.setAttribute('cy', (190 + floatA).toFixed(1));
      blob2Ref.current?.setAttribute('cy', (210 - floatB).toFixed(1));
      centerGlowRef.current?.setAttribute('cy', (280 + floatB * 0.5).toFixed(1));
      crownLRef.current?.setAttribute(
        'transform',
        `translate(225, ${(190 + floatA).toFixed(1)}) rotate(-14)`,
      );
      crownRRef.current?.setAttribute(
        'transform',
        `translate(935, ${(175 - floatA).toFixed(1)}) rotate(12)`,
      );
      star1Ref.current?.setAttribute(
        'transform',
        `translate(340, ${(260 - floatB).toFixed(1)}) rotate(${(Math.sin(tSec) * 10).toFixed(1)})`,
      );
      star2Ref.current?.setAttribute(
        'transform',
        `translate(860, ${(295 + floatA).toFixed(1)}) rotate(${(Math.cos(tSec) * 12).toFixed(1)})`,
      );
      brick1Ref.current?.setAttribute(
        'transform',
        `translate(155, ${(310 + floatB * 0.7).toFixed(1)}) rotate(-18)`,
      );
      brick2Ref.current?.setAttribute(
        'transform',
        `translate(1035, ${(320 - floatA * 0.7).toFixed(1)}) rotate(15)`,
      );

      const idle1 = Math.abs(Math.sin(tSec * 3.5)) * 7;
      const idle2 = Math.abs(Math.sin(tSec * 3.5 + 1.2)) * 7;

      const tint1 = getMonkeyProfile(monkeyP1Ref.current).smokeTint;
      const tint2 = getMonkeyProfile(monkeyP2Ref.current).smokeTint;
      const curP1X = playerCountRef.current === 1 ? 600 : 385;

      const nextP1 = stepMonkey(phys1Ref.current, dt, curP1X, tint1, idle1);
      p1GroupRef.current?.setAttribute(
        'transform',
        `translate(${curP1X}, ${(groundY - nextP1.yOffset).toFixed(1)}) rotate(${nextP1.tiltDeg}) scale(${nextP1.scaleX}, ${nextP1.scaleY})`,
      );
      if (
        nextP1.airborne !== p1FlagsRef.current.airborne ||
        nextP1.laughing !== p1FlagsRef.current.laughing
      ) {
        p1FlagsRef.current = { airborne: nextP1.airborne, laughing: nextP1.laughing };
        setP1Flags(p1FlagsRef.current);
      }

      const press1 = phys1Ref.current.padTimer / 0.16;
      const sy1 = Math.max(0.75, 1 - press1 * 0.25);
      pad1Ref.current?.setAttribute(
        'transform',
        `translate(${curP1X}, 548) scale(${(1 + press1 * 0.08).toFixed(3)}, ${sy1.toFixed(3)})`,
      );

      const s1 = phys1Ref.current.streakTimer / 0.28;
      if (streak1GroupRef.current) {
        if (s1 > 0.05) {
          streak1GroupRef.current.style.display = 'inline';
          streak1GroupRef.current.setAttribute('opacity', s1.toFixed(2));
        } else {
          streak1GroupRef.current.style.display = 'none';
        }
      }

      if (playerCountRef.current === 2) {
        const nextP2 = stepMonkey(phys2Ref.current, dt, 815, tint2, idle2);
        p2GroupRef.current?.setAttribute(
          'transform',
          `translate(815, ${(groundY - nextP2.yOffset).toFixed(1)}) rotate(${nextP2.tiltDeg}) scale(${nextP2.scaleX}, ${nextP2.scaleY})`,
        );
        if (
          nextP2.airborne !== p2FlagsRef.current.airborne ||
          nextP2.laughing !== p2FlagsRef.current.laughing
        ) {
          p2FlagsRef.current = { airborne: nextP2.airborne, laughing: nextP2.laughing };
          setP2Flags(p2FlagsRef.current);
        }
        const press2 = phys2Ref.current.padTimer / 0.16;
        const sy2 = Math.max(0.75, 1 - press2 * 0.25);
        pad2Ref.current?.setAttribute(
          'transform',
          `translate(815, 548) scale(${(1 + press2 * 0.08).toFixed(3)}, ${sy2.toFixed(3)})`,
        );
        const s2 = phys2Ref.current.streakTimer / 0.28;
        if (streak2GroupRef.current) {
          if (s2 > 0.05) {
            streak2GroupRef.current.style.display = 'inline';
            streak2GroupRef.current.setAttribute('opacity', s2.toFixed(2));
          } else {
            streak2GroupRef.current.style.display = 'none';
          }
        }
      }

      if (smokeRef.current.length > 0) {
        const nextSmoke: MonkySmokeParticle[] = [];
        for (const p of smokeRef.current) {
          const life = p.life - dt * 1.9;
          if (life > 0) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.95;
            p.vy *= 0.95;
            p.life = life;
            nextSmoke.push(p);
          }
        }
        smokeRef.current = nextSmoke;
      }

      const activeSmoke = smokeRef.current;
      for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
        const g = smokeGroupRefs.current[i];
        if (!g) continue;
        const p = activeSmoke[i];
        if (!p) {
          if (g.style.display !== 'none') g.style.display = 'none';
          continue;
        }
        if (g.style.display === 'none') g.style.display = 'inline';
        const scale = 0.65 + (1 - p.life) * 0.72;
        const fill = SMOKE_COLOR_MAP[p.tint] ?? '#FFFFFF';
        g.setAttribute(
          'transform',
          `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) scale(${scale.toFixed(2)})`,
        );
        g.setAttribute('opacity', Math.max(0, Math.min(1, p.life * 1.15)).toFixed(2));
        const c1 = smokeCircleMainRefs.current[i];
        const c2 = smokeCircleLeftRefs.current[i];
        const c3 = smokeCircleRightRefs.current[i];
        if (c1) {
          c1.setAttribute('r', p.radius.toFixed(1));
          c1.setAttribute('fill', fill);
        }
        if (c2) {
          c2.setAttribute('cx', (-p.radius * 0.5).toFixed(1));
          c2.setAttribute('cy', (p.radius * 0.18).toFixed(1));
          c2.setAttribute('r', (p.radius * 0.62).toFixed(1));
          c2.setAttribute('fill', fill);
        }
        if (c3) {
          c3.setAttribute('cx', (p.radius * 0.5).toFixed(1));
          c3.setAttribute('cy', (p.radius * 0.18).toFixed(1));
          c3.setAttribute('r', (p.radius * 0.58).toFixed(1));
          c3.setAttribute('fill', fill);
        }
      }

      if (statusRef.current === 'PLAYING' && externalPausedRef.current) {
        roundEndTimeRef.current += frameMs;
      }

      if (statusRef.current === 'PLAYING' && !externalPausedRef.current) {
        const left = Math.max(0, roundEndTimeRef.current - Date.now());
        const secCeil = Math.ceil(left / 1000);
        if (secCeil !== remainingSecRef.current) {
          remainingSecRef.current = secCeil;
          setRemainingSecCeil(secCeil);
        }
        if (secCeil <= 5 && secCeil >= 1 && secCeil !== lastTickSecondRef.current) {
          lastTickSecondRef.current = secCeil;
          soundFx.playCountdownTick();
        }
        if (left <= 0) {
          statusRef.current = 'FINISHED';
          setStatus('FINISHED');
          soundFx.playRoundFinish();
          if (playerCountRef.current === 1 && jumpsP1Ref.current > bestSoloRef.current) {
            setBestSolo(jumpsP1Ref.current);
            saveBestSolo(jumpsP1Ref.current);
            setIsNewRecord(true);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [spawnSmokeBurst]);

  const startRoundImmediate = useCallback(
    (customSecs?: number) => {
      const secs = customSecs ?? durationSec;
      setDurationSec(secs);
      setJumpsP1(0);
      setJumpsP2(0);
      jumpsP1Ref.current = 0;
      jumpsP2Ref.current = 0;
      setIsNewRecord(false);
      lastTickSecondRef.current = -1;
      remainingSecRef.current = secs;
      setRemainingSecCeil(secs);
      roundEndTimeRef.current = Date.now() + secs * 1000;
      statusRef.current = 'PLAYING';
      setStatus('PLAYING');
    },
    [durationSec],
  );

  const pendingSecsRef = useRef<number | undefined>(undefined);
  const { countdownSec, isCountingDown, beginCountdown } = useMokoCountdown({
    onComplete: () => {
      const s = pendingSecsRef.current;
      pendingSecsRef.current = undefined;
      startRoundImmediate(s);
    },
    externalPaused,
  });

  useEffect(() => {
    onGameStateChange?.({
      game: 'monky-jump',
      status: isCountingDown ? 'COUNTDOWN' : status,
      countdownSec: countdownSec ?? undefined,
      jumps: jumpsP1,
      jumpsP2: playerCount === 2 ? jumpsP2 : undefined,
      remainingSec: remainingSecCeil,
      durationSec,
      playerCount,
    });
  }, [status, isCountingDown, countdownSec, jumpsP1, jumpsP2, playerCount, remainingSecCeil, durationSec, onGameStateChange]);

  const startRound = useCallback(
    (customSecs?: number) => {
      if (isCountingDown) return;
      pendingSecsRef.current = customSecs;
      beginCountdown();
    },
    [beginCountdown, isCountingDown],
  );

  useRemoteGameCommands({
    onStartGame: () => {
      if ((statusRef.current === 'READY' || statusRef.current === 'FINISHED') && !isCountingDown) {
        startRound();
      }
    },
  });

  const progressPct = Math.max(
    0,
    Math.min(100, (remainingSecCeil / Math.max(1, durationSec)) * 100),
  );

  const pose1Discrete = useMemo<MonkeyAnimPose>(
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

  const pose2Discrete = useMemo<MonkeyAnimPose>(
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

  const profileP1 = getMonkeyProfile(monkeyP1);
  const profileP2 = getMonkeyProfile(monkeyP2);

  const winnerTitle =
    playerCount === 1
      ? `¡${profileP1.name} lo dio todo!`
      : jumpsP1 > jumpsP2
        ? `¡Ganó ${profileP1.name}!`
        : jumpsP2 > jumpsP1
          ? `¡Ganó ${profileP2.name}!`
          : '¡Empate de monos!';

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden select-none bg-[#FFFDF6]'
          : 'relative w-full aspect-video min-h-[410px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-[#18181B] shadow-[0_10px_0_#18181B] select-none bg-[#FFFDF6]'
      }
    >
      {/* Animated Monkyplay SVG World */}
      <svg
        viewBox="0 0 1200 675"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full block"
        aria-hidden="true"
      >
        <MonkyBackdrop timeSec={0} animRefs={backdropAnimRefs} />
        <MonkyGround
          playerCount={playerCount}
          padPress1={0}
          padPress2={0}
          pad1Ref={pad1Ref}
          pad2Ref={pad2Ref}
        />

        <g ref={streak1GroupRef} style={{ display: 'none' }}>
          <MonkyTakeoffStreaks x={p1X} y={536} intensity={1} />
        </g>
        {playerCount === 2 && (
          <g ref={streak2GroupRef} style={{ display: 'none' }}>
            <MonkyTakeoffStreaks x={p2X} y={536} intensity={1} />
          </g>
        )}

        {/* Pre-allocated Monky Smoke Pool */}
        <g id="monky-smoke" pointerEvents="none">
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
                r="12"
                fill="#FEF08A"
                stroke="#18181B"
                strokeWidth="3"
              />
              <circle
                ref={(el) => {
                  smokeCircleLeftRefs.current[idx] = el;
                }}
                cx="-6"
                cy="2"
                r="7.5"
                fill="#FEF08A"
              />
              <circle
                ref={(el) => {
                  smokeCircleRightRefs.current[idx] = el;
                }}
                cx="6"
                cy="2"
                r="7"
                fill="#FEF08A"
              />
            </g>
          ))}
        </g>

        <g ref={p1GroupRef} transform={`translate(${p1X}, ${groundY})`}>
          <MonkeyCharacter variant={monkeyP1} x={0} baseY={0} pose={pose1Discrete} />
        </g>

        {playerCount === 2 && (
          <g ref={p2GroupRef} transform={`translate(${p2X}, ${groundY})`}>
            <MonkeyCharacter variant={monkeyP2} x={0} baseY={0} pose={pose2Discrete} />
          </g>
        )}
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
              WebkitTextStroke: '2.5px #18181B',
              textShadow: '0 3px 0 #18181B',
            }}
            className="animate-pop-in -translate-x-1/2 absolute font-display text-2xl sm:text-4xl font-extrabold whitespace-nowrap"
          >
            {w.text}
          </div>
        ))}
      </div>

      {/* Top HUD: P1 Sticker + Monkyplay Stopwatch + P2 Sticker/Record */}
      <div
        className={`relative z-10 p-3 sm:p-5 flex items-start justify-between gap-2 sm:gap-4 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <MonkyScoreSticker player={1} variant={monkeyP1} jumps={jumpsP1} />

        <div className="pt-0.5 flex flex-col items-center gap-1">
          <MonkyStopwatchBar
            remainingSec={remainingSecCeil}
            progressPct={progressPct}
          />
        </div>

        {playerCount === 2 ? (
          <MonkyScoreSticker player={2} variant={monkeyP2} jumps={jumpsP2} />
        ) : (
          <div className="bg-[#FFFDF6] border-4 border-[#18181B] rounded-3xl px-4 py-2 shadow-[0_6px_0_#18181B] text-center min-w-[105px]">
            <div className="font-display text-xs font-extrabold text-[#18181B]">RÉCORD</div>
            <div className="font-display font-mono tabular-nums text-3xl sm:text-4xl font-extrabold text-[#9333EA] leading-none">
              {bestSolo}
            </div>
          </div>
        )}
      </div>

      <GameCountdownOverlay seconds={countdownSec} />

      {/* Start Modal with Monkyplay Brand & Monkey Character Selector */}
      {status === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-3 sm:p-4 bg-[#18181B]/20 overflow-y-auto">
          <div className="bg-[#FFFDF6] text-[#18181B] border-4 border-[#18181B] rounded-3xl p-4 sm:p-6 max-w-xl w-full text-center shadow-[0_10px_0_#18181B] space-y-3.5 my-auto">
            <div className="flex flex-col items-center gap-1">
              <MonkyplayBrandMark compact />
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#18181B]">
                ¡HAZ EL MONO!
              </h2>
              <p className="text-xs font-semibold text-zinc-600">
                Elige tu diseño de mono favorito y salta sin parar · juega. imagina. descubre.
              </p>
            </div>

            {/* 1 or 2 Players Toggle */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onPlayerCountChange?.(1)}
                className={`h-11 rounded-2xl border-3 border-[#18181B] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#FFD21F] text-[#18181B] shadow-[0_3px_0_#18181B]'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                <User className="w-4 h-4" />1 Mono
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange?.(2)}
                className={`h-11 rounded-2xl border-3 border-[#18181B] font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  playerCount === 2
                    ? 'bg-[#C4A5FF] text-[#18181B] shadow-[0_3px_0_#18181B]'
                    : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                }`}
              >
                <Users className="w-4 h-4" />2 Monos
              </button>
            </div>

            {/* Monkey Character Picker */}
            <div className="space-y-2 text-left">
              <div className="text-xs font-extrabold text-zinc-700 text-center">
                {playerCount === 1 ? 'Elige el diseño de tu mono' : 'Diseño Jugador 1 (Izq)'}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {MONKEY_ROSTER.map((m) => {
                  const selected = monkeyP1 === m.id;
                  return (
                    <button
                      key={`p1-${m.id}`}
                      type="button"
                      onClick={() => setMonkeyP1(m.id)}
                      className={`p-1.5 rounded-2xl border-3 border-[#18181B] flex flex-col items-center gap-1 transition-all cursor-pointer ${
                        selected
                          ? 'shadow-[0_3px_0_#18181B] -translate-y-0.5'
                          : 'bg-white hover:bg-zinc-50 opacity-80'
                      }`}
                      style={selected ? { backgroundColor: m.badgeColor } : undefined}
                    >
                      <MonkeyHeadIcon variant={m.id} className="w-11 h-9" />
                      <span className="text-[10px] font-extrabold text-[#18181B] truncate w-full text-center">
                        {m.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              {playerCount === 2 && (
                <>
                  <div className="text-xs font-extrabold text-zinc-700 text-center pt-1">
                    Diseño Jugador 2 (Der)
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {MONKEY_ROSTER.map((m) => {
                      const selected = monkeyP2 === m.id;
                      return (
                        <button
                          key={`p2-${m.id}`}
                          type="button"
                          onClick={() => setMonkeyP2(m.id)}
                          className={`p-1.5 rounded-2xl border-3 border-[#18181B] flex flex-col items-center gap-1 transition-all cursor-pointer ${
                            selected
                              ? 'shadow-[0_3px_0_#18181B] -translate-y-0.5'
                              : 'bg-white hover:bg-zinc-50 opacity-80'
                          }`}
                          style={selected ? { backgroundColor: m.badgeColor } : undefined}
                        >
                          <MonkeyHeadIcon variant={m.id} className="w-11 h-9" />
                          <span className="text-[10px] font-extrabold text-[#18181B] truncate w-full text-center">
                            {m.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Duration Picker */}
            <div className="grid grid-cols-4 gap-2">
              {DURATION_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => {
                    setDurationSec(sec);
                    remainingSecRef.current = sec;
                    setRemainingSecCeil(sec);
                  }}
                  className={`h-10 rounded-xl border-3 border-[#18181B] font-mono tabular-nums text-sm font-extrabold transition-colors cursor-pointer ${
                    durationSec === sec
                      ? 'bg-[#9DE0BE] text-[#18181B]'
                      : 'bg-white hover:bg-zinc-100 text-zinc-700'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => startRound()}
              className="w-full h-13 rounded-2xl bg-[#18181B] hover:bg-zinc-800 active:translate-y-0.5 border-3 border-[#18181B] shadow-[0_4px_0_#FFD21F] font-display text-lg font-extrabold text-[#FFD21F] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-[#FFD21F]" />
              ¡Empezar concurso!
            </button>
          </div>
        </div>
      )}

      {/* Finished Celebration Modal */}
      {status === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#18181B]/30">
          <div className="animate-pop-in bg-[#FFFDF6] text-[#18181B] border-4 border-[#18181B] rounded-3xl p-6 sm:p-7 max-w-md w-full text-center shadow-[0_10px_0_#18181B] space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-[#FFD21F] border-3 border-[#18181B] mx-auto flex items-center justify-center text-[#18181B]">
              <Trophy className="w-8 h-8" />
            </div>

            <div>
              {isNewRecord && playerCount === 1 && (
                <div className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  ¡Nuevo récord Monkyplay!
                </div>
              )}
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#18181B]">
                {winnerTitle}
              </h2>
            </div>

            {playerCount === 1 ? (
              <div className="flex flex-col items-center gap-1">
                <MonkeyHeadIcon variant={monkeyP1} className="w-16 h-13" />
                <div className="font-display font-mono tabular-nums text-5xl font-extrabold text-[#18181B]">
                  {jumpsP1}
                </div>
                <p className="text-sm font-bold text-zinc-600">
                  saltos en {durationSec} segundos
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div
                  className="rounded-2xl border-3 border-[#18181B] p-3 flex flex-col items-center"
                  style={{ backgroundColor: profileP1.badgeColor }}
                >
                  <MonkeyHeadIcon variant={monkeyP1} className="w-12 h-10" />
                  <div className="text-xs font-extrabold text-[#18181B] mt-1">{profileP1.name}</div>
                  <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#18181B]">
                    {jumpsP1}
                  </div>
                </div>
                <div
                  className="rounded-2xl border-3 border-[#18181B] p-3 flex flex-col items-center"
                  style={{ backgroundColor: profileP2.badgeColor }}
                >
                  <MonkeyHeadIcon variant={monkeyP2} className="w-12 h-10" />
                  <div className="text-xs font-extrabold text-[#18181B] mt-1">{profileP2.name}</div>
                  <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#18181B]">
                    {jumpsP2}
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => startRound()}
              className="w-full h-13 rounded-2xl bg-[#FFD21F] hover:bg-amber-300 active:translate-y-0.5 border-3 border-[#18181B] shadow-[0_4px_0_#18181B] font-display text-lg font-extrabold text-[#18181B] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              ¡Jugar otra vez!
            </button>

            <button
              type="button"
              onClick={() => setStatus('READY')}
              className="w-full h-10 rounded-xl bg-white hover:bg-zinc-100 border-2 border-[#18181B] text-xs font-extrabold text-[#18181B] cursor-pointer"
            >
              Cambiar monos o jugadores
            </button>
          </div>
        </div>
      )}

      {/* Discreet test jump buttons while playing */}
      {!fullscreenLayout && status === 'PLAYING' && (
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2">
          <button
            type="button"
            onClick={() => triggerJump(1)}
            className="px-3 py-1.5 rounded-xl bg-[#FFFDF6]/95 hover:bg-white text-[#18181B] border-2 border-[#18181B] text-xs font-extrabold shadow-[0_2px_0_#18181B] cursor-pointer"
          >
            Salto {profileP1.name} (Espacio)
          </button>
          {playerCount === 2 && (
            <button
              type="button"
              onClick={() => triggerJump(2)}
              className="px-3 py-1.5 rounded-xl bg-[#C4A5FF]/95 hover:bg-[#C4A5FF] text-[#18181B] border-2 border-[#18181B] text-xs font-extrabold shadow-[0_2px_0_#18181B] cursor-pointer"
            >
              Salto {profileP2.name} (↑)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
