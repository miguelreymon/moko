import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, Sparkles, Trophy, Users, User } from 'lucide-react';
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
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface JumpContestGameProps {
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

interface PlayerPhys {
  y: number;
  vy: number;
  airborne: boolean;
  squashTimer: number;
  streakTimer: number;
  laughTimer: number;
  tiltSign: number;
}

const BEST_SOLO_KEY = 'saltaplay_jump_contest_best_v1';
const DURATION_OPTIONS = [20, 30, 45, 60];
const FUNNY_WORDS = ['¡BOING!', '¡JIJI!', '¡UPAAA!', '¡COHETE!', '¡JAJA!', '¡TURBO!'];
const SMOKE_POOL_SIZE = 24;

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

export function JumpContestGame({
  telemetryP1,
  telemetryP2,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  externalPaused = false,
  fullscreenLayout = false,
}: JumpContestGameProps) {
  const [status, setStatus] = useState<RoundStatus>('READY');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [remainingSecCeil, setRemainingSecCeil] = useState<number>(30);
  const [jumpsP1, setJumpsP1] = useState(0);
  const [jumpsP2, setJumpsP2] = useState(0);
  const [bestSolo, setBestSolo] = useState<number>(() => loadBestSolo());
  const [isNewRecord, setIsNewRecord] = useState(false);

  // Discrete expression state (only flips on airborne/laugh/blink edges)
  const [blink, setBlink] = useState(false);
  const [words, setWords] = useState<FloatingWord[]>([]);
  const [p1Flags, setP1Flags] = useState({ airborne: false, laughing: false });
  const [p2Flags, setP2Flags] = useState({ airborne: false, laughing: false });

  const statusRef = useRef<RoundStatus>(status);
  statusRef.current = status;
  const playerCountRef = useRef(playerCount);
  playerCountRef.current = playerCount;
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

  // Imperative SVG DOM refs (0 React reconciliation at 60 FPS)
  const cloud1Ref = useRef<SVGGElement | null>(null);
  const cloud2Ref = useRef<SVGGElement | null>(null);
  const cloud3Ref = useRef<SVGGElement | null>(null);
  const star1Ref = useRef<SVGGElement | null>(null);
  const star2Ref = useRef<SVGGElement | null>(null);
  const star3Ref = useRef<SVGGElement | null>(null);
  const streak1GroupRef = useRef<SVGGElement | null>(null);
  const streak2GroupRef = useRef<SVGGElement | null>(null);
  const p1GroupRef = useRef<SVGGElement | null>(null);
  const p2GroupRef = useRef<SVGGElement | null>(null);
  const smokeGroupRefs = useRef<(SVGGElement | null)[]>([]);
  const smokeCircleMainRefs = useRef<(SVGCircleElement | null)[]>([]);
  const smokeCircleLeftRefs = useRef<(SVGCircleElement | null)[]>([]);
  const smokeCircleRightRefs = useRef<(SVGCircleElement | null)[]>([]);

  const phys1Ref = useRef<PlayerPhys>({
    y: 0,
    vy: 0,
    airborne: false,
    squashTimer: 0,
    streakTimer: 0,
    laughTimer: 0,
    tiltSign: 1,
  });
  const phys2Ref = useRef<PlayerPhys>({
    y: 0,
    vy: 0,
    airborne: false,
    squashTimer: 0,
    streakTimer: 0,
    laughTimer: 0,
    tiltSign: -1,
  });

  const smokeRef = useRef<SmokeParticle[]>([]);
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
  const groundY = 516;

  const spawnSmokeBurst = useCallback(
    (x: number, y: number, tint: 'blue' | 'red' | 'white', count: number) => {
      const next: SmokeParticle[] = [];
      for (let i = 0; i < count; i++) {
        const angle = Math.PI + (Math.random() - 0.5) * Math.PI * 0.9;
        const speed = 75 + Math.random() * 145;
        next.push({
          id: particleIdRef.current++,
          x: x + (Math.random() - 0.5) * 34,
          y: y + (Math.random() - 0.5) * 10,
          vx: Math.cos(angle) * speed * (Math.random() > 0.5 ? 1 : -1),
          vy: -Math.abs(Math.sin(angle) * speed) - 25,
          radius: 11 + Math.random() * 13,
          life: 1,
          tint: i % 2 === 0 ? 'white' : tint,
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
      phys.vy = 760;
      phys.airborne = true;
      phys.squashTimer = 0.12;
      phys.streakTimer = 0.28;
      phys.laughTimer = 0.45;
      phys.tiltSign = phys.tiltSign * -1;

      const charX = slot === 1 ? (playerCountRef.current === 1 ? 600 : 385) : 815;
      spawnSmokeBurst(charX, 534, slot === 1 ? 'blue' : 'red', 6);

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
            soundFx.playGiggleMilestone();
            spawnWord(`+1 ${FUNNY_WORDS[next % FUNNY_WORDS.length]}`, charX, 270, '#93C5FD');
          } else {
            spawnWord('+1', charX, 290, '#FFFFFF');
          }
        } else {
          const next = jumpsP2Ref.current + 1;
          jumpsP2Ref.current = next;
          setJumpsP2(next);
          if (next % 5 === 0) {
            soundFx.playGiggleMilestone();
            spawnWord(`+1 ${FUNNY_WORDS[next % FUNNY_WORDS.length]}`, charX, 270, '#FDE047');
          } else {
            spawnWord('+1', charX, 290, '#FDE047');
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

      // Slot 1 (also checks split-camera p2!)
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

  // Keyboard shortcuts for testing (Space/W for P1, ArrowUp/Enter for P2)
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
    }, 3400);
    return () => window.clearInterval(id);
  }, []);

  // 60 FPS Imperative SVG Animation, Smoke Pool & 1Hz Countdown Loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();

    const stepPlayer = (
      phys: PlayerPhys,
      dt: number,
      xPos: number,
      tint: 'blue' | 'red',
      idleBounce: number,
    ) => {
      if (phys.airborne || phys.y > 0) {
        phys.y += phys.vy * dt;
        phys.vy -= 1900 * dt;
        if (phys.y <= 0) {
          phys.y = 0;
          phys.vy = 0;
          phys.airborne = false;
          phys.squashTimer = 0.14;
          spawnSmokeBurst(xPos, 538, tint, 5);
          soundFx.playSmokePoof();
        }
      }

      if (phys.squashTimer > 0) phys.squashTimer = Math.max(0, phys.squashTimer - dt);
      if (phys.streakTimer > 0) phys.streakTimer = Math.max(0, phys.streakTimer - dt);
      if (phys.laughTimer > 0) phys.laughTimer = Math.max(0, phys.laughTimer - dt);

      const scaleX = phys.squashTimer > 0 ? (phys.airborne ? 0.9 : 1.15) : 1;
      const scaleY = phys.squashTimer > 0 ? (phys.airborne ? 1.12 : 0.85) : 1;

      return {
        yOffset: phys.airborne ? phys.y : idleBounce,
        scaleX,
        scaleY,
        airborne: phys.airborne,
        tiltDeg: phys.airborne ? phys.tiltSign * 5 : 0,
        laughing: phys.laughTimer > 0,
      };
    };

    const tick = (now: number) => {
      const frameMs = now - prevTime;
      const dt = Math.min(frameMs / 1000, 0.05);
      prevTime = now;
      const tSec = now / 1000;

      // Drifting clouds & floating stars via direct SVG transforms
      const c1X = ((180 + tSec * 12) % 1360) - 80;
      const c2X = ((660 + tSec * 8) % 1360) - 80;
      const c3X = ((1100 + tSec * 15) % 1360) - 80;
      cloud1Ref.current?.setAttribute('transform', `translate(${c1X.toFixed(1)}, 195) scale(1.05)`);
      cloud2Ref.current?.setAttribute('transform', `translate(${c2X.toFixed(1)}, 175) scale(0.95)`);
      cloud3Ref.current?.setAttribute('transform', `translate(${c3X.toFixed(1)}, 245) scale(1.1)`);

      star1Ref.current?.setAttribute(
        'transform',
        `translate(210, ${(395 + Math.sin(tSec * 2.5) * 10).toFixed(1)}) rotate(${(Math.sin(tSec * 1.8) * 12).toFixed(1)}) scale(0.95)`,
      );
      star2Ref.current?.setAttribute(
        'transform',
        `translate(555, ${(195 + Math.cos(tSec * 2.2) * 10).toFixed(1)}) rotate(${(Math.cos(tSec * 1.5) * 14).toFixed(1)}) scale(1.05)`,
      );
      star3Ref.current?.setAttribute(
        'transform',
        `translate(1040, ${(220 + Math.sin(tSec * 2.8 + 1) * 10).toFixed(1)}) rotate(${(Math.sin(tSec * 2) * 12).toFixed(1)}) scale(0.95)`,
      );

      const idle1 = Math.abs(Math.sin(tSec * 3.4)) * 7;
      const idle2 = Math.abs(Math.sin(tSec * 3.4 + 1.1)) * 7;
      const curP1X = playerCountRef.current === 1 ? 600 : 385;

      const nextP1 = stepPlayer(phys1Ref.current, dt, curP1X, 'blue', idle1);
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
        const nextP2 = stepPlayer(phys2Ref.current, dt, 815, 'red', idle2);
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

      // Step smoke pool imperatively
      if (smokeRef.current.length > 0) {
        const nextSmoke: SmokeParticle[] = [];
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
        const scale = 0.65 + (1 - p.life) * 0.75;
        g.setAttribute(
          'transform',
          `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) scale(${scale.toFixed(2)})`,
        );
        g.setAttribute('opacity', Math.max(0, Math.min(1, p.life * 1.15)).toFixed(2));
        const fill = p.tint === 'blue' ? '#DBEAFE' : p.tint === 'red' ? '#FFE4E6' : '#FFFFFF';
        const stroke = p.tint === 'blue' ? '#93C5FD' : p.tint === 'red' ? '#FDA4AF' : '#E2E8F0';
        const c1 = smokeCircleMainRefs.current[i];
        const c2 = smokeCircleLeftRefs.current[i];
        const c3 = smokeCircleRightRefs.current[i];
        if (c1) {
          c1.setAttribute('r', p.radius.toFixed(1));
          c1.setAttribute('fill', fill);
          c1.setAttribute('stroke', stroke);
        }
        if (c2) {
          c2.setAttribute('cx', (-p.radius * 0.55).toFixed(1));
          c2.setAttribute('cy', (p.radius * 0.2).toFixed(1));
          c2.setAttribute('r', (p.radius * 0.65).toFixed(1));
          c2.setAttribute('fill', fill);
        }
        if (c3) {
          c3.setAttribute('cx', (p.radius * 0.55).toFixed(1));
          c3.setAttribute('cy', (p.radius * 0.2).toFixed(1));
          c3.setAttribute('r', (p.radius * 0.6).toFixed(1));
          c3.setAttribute('fill', fill);
        }
      }

      // Update countdown timer at 1Hz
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
      game: 'jump-contest',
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
      ? '¡Tiempo terminado!'
      : jumpsP1 > jumpsP2
        ? '¡Ganó Chispa Azul!'
        : jumpsP2 > jumpsP1
          ? '¡Ganó Nube Roja!'
          : '¡Empate de saltos!';

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden select-none bg-[#0073FF]'
          : 'relative w-full aspect-video min-h-[390px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-white/80 shadow-2xl select-none bg-[#0073FF]'
      }
    >
      {/* Animated Layered Cartoon SVG World */}
      <svg
        viewBox="0 0 1200 675"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full block"
        aria-hidden="true"
      >
        <SkyBackdrop />

        <g ref={cloud1Ref} transform="translate(180, 195) scale(1.05)">
          <CartoonCloud x={0} y={0} scale={1} />
        </g>
        <g ref={cloud2Ref} transform="translate(660, 175) scale(0.95)">
          <CartoonCloud x={0} y={0} scale={1} />
        </g>
        <g ref={cloud3Ref} transform="translate(1100, 245) scale(1.1)">
          <CartoonCloud x={0} y={0} scale={1} />
        </g>

        <FairytaleCastle />
        <CartoonTree />
        <MeadowGround playerCount={playerCount} />

        {/* Floating Golden Stars */}
        <g ref={star1Ref} transform="translate(210, 395) scale(0.95)">
          <CartoonStar x={0} y={0} scale={1} rotation={0} />
        </g>
        <g ref={star2Ref} transform="translate(555, 195) scale(1.05)">
          <CartoonStar x={0} y={0} scale={1} rotation={0} />
        </g>
        <g ref={star3Ref} transform="translate(1040, 220) scale(0.95)">
          <CartoonStar x={0} y={0} scale={1} rotation={0} />
        </g>

        {/* Takeoff Vertical Speed Streaks */}
        <g ref={streak1GroupRef} style={{ display: 'none' }}>
          <TakeoffStreaks x={p1X} y={536} intensity={1} />
        </g>
        {playerCount === 2 && (
          <g ref={streak2GroupRef} style={{ display: 'none' }}>
            <TakeoffStreaks x={p2X} y={536} intensity={1} />
          </g>
        )}

        {/* Pre-allocated Comic Smoke Puffs Pool */}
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

        {/* Characters */}
        <g ref={p1GroupRef} transform={`translate(${p1X}, ${groundY})`}>
          <BlueSpikyCharacter x={0} baseY={0} pose={pose1Discrete} />
        </g>

        {playerCount === 2 && (
          <g ref={p2GroupRef} transform={`translate(${p2X}, ${groundY})`}>
            <RedCloudCharacter x={0} baseY={0} pose={pose2Discrete} />
          </g>
        )}

        <CornerFoliage />
      </svg>

      {/* Floating Comic Words (+1 ¡BOING! / ¡JIJI!) */}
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

      {/* Top HUD Matching Artwork: P1 Sticker + Center Stopwatch Bar + P2 Sticker */}
      <div
        className={`relative z-10 p-3 sm:p-5 flex items-start justify-between gap-2 sm:gap-4 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        <PlayerScoreSticker player={1} jumps={jumpsP1} />

        <div className="pt-1">
          <StopwatchCountdownBar
            remainingSec={remainingSecCeil}
            durationSec={durationSec}
            progressPct={progressPct}
          />
        </div>

        {playerCount === 2 ? (
          <PlayerScoreSticker player={2} jumps={jumpsP2} />
        ) : (
          <div className="bg-[#FFF8E7] border-4 border-white rounded-3xl px-4 py-2.5 shadow-[0_6px_0_rgba(15,23,42,0.28)] text-center min-w-[105px]">
            <div className="font-display text-xs font-extrabold text-amber-600">RÉCORD</div>
            <div className="font-display font-mono tabular-nums text-3xl sm:text-4xl font-extrabold text-amber-500 leading-none">
              {bestSolo}
            </div>
          </div>
        )}
      </div>

      <GameCountdownOverlay seconds={countdownSec} />

      {/* Start / Player Count Overlay */}
      {status === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/35">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-3xl p-5 sm:p-7 max-w-md w-full text-center shadow-[0_10px_0_#002B80] space-y-4">
            <div>
              <p className="text-xs font-extrabold text-[#0055FF]">
                Concurso de saltos · Sin vídeo
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 mt-0.5">
                ¡A saltar sin parar!
              </h2>
            </div>

            {/* 1 or 2 Players Selector */}
            <div>
              <div className="text-xs font-bold text-slate-500 mb-2">¿Cuántos juegan?</div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onPlayerCountChange?.(1)}
                  className={`h-12 rounded-2xl border-3 font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    playerCount === 1
                      ? 'bg-[#0055FF] text-white border-[#002B80] shadow-[0_3px_0_#002B80]'
                      : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <User className="w-4 h-4" />1 Persona
                </button>
                <button
                  type="button"
                  onClick={() => onPlayerCountChange?.(2)}
                  className={`h-12 rounded-2xl border-3 font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    playerCount === 2
                      ? 'bg-[#F03A17] text-white border-[#991B1B] shadow-[0_3px_0_#991B1B]'
                      : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <Users className="w-4 h-4" />2 Personas
                </button>
              </div>
              {playerCount === 2 && (
                <p className="text-[11px] text-slate-600 mt-2">
                  Coloca a un niño a la izquierda (Azul) y al otro a la derecha (Rojo) frente a la
                  cámara, o conecta 2 móviles a la sala.
                </p>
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
              onClick={() => startRound()}
              className="w-full h-14 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:translate-y-0.5 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] font-display text-lg font-extrabold text-slate-950 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-slate-950" />
              ¡Empezar concurso!
            </button>
          </div>
        </div>
      )}

      {/* Finished Celebration Modal */}
      {status === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/50">
          <div className="animate-pop-in bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-3xl p-6 sm:p-7 max-w-md w-full text-center shadow-[0_10px_0_#002B80] space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-amber-300 border-3 border-slate-900 mx-auto flex items-center justify-center text-slate-900">
              <Trophy className="w-8 h-8" />
            </div>

            <div>
              {isNewRecord && playerCount === 1 && (
                <div className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  ¡Nuevo récord personal!
                </div>
              )}
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                {winnerTitle}
              </h2>
            </div>

            {playerCount === 1 ? (
              <div>
                <div className="font-display font-mono tabular-nums text-5xl font-extrabold text-[#0055FF]">
                  {jumpsP1}
                </div>
                <p className="text-sm font-bold text-slate-600 mt-1">
                  saltos en {durationSec} segundos
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-blue-50 border-2 border-[#0055FF] p-3">
                  <div className="text-xs font-extrabold text-[#0055FF]">CHISPA AZUL</div>
                  <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#0055FF]">
                    {jumpsP1}
                  </div>
                </div>
                <div className="rounded-2xl bg-rose-50 border-2 border-[#F03A17] p-3">
                  <div className="text-xs font-extrabold text-[#F03A17]">NUBE ROJA</div>
                  <div className="font-display font-mono tabular-nums text-4xl font-extrabold text-[#F03A17]">
                    {jumpsP2}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onPlayerCountChange?.(1)}
                className={`h-10 rounded-xl border-2 text-xs font-extrabold cursor-pointer ${
                  playerCount === 1
                    ? 'bg-[#0055FF] text-white border-[#002B80]'
                    : 'bg-slate-100 text-slate-700 border-slate-300'
                }`}
              >
                1 Persona
              </button>
              <button
                type="button"
                onClick={() => onPlayerCountChange?.(2)}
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
              onClick={() => startRound()}
              className="w-full h-14 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:translate-y-0.5 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] font-display text-lg font-extrabold text-slate-950 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              ¡Jugar otra vez!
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
            className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-[#0044CC] border-2 border-[#0044CC] text-xs font-extrabold shadow-[0_2px_0_#002B80] cursor-pointer"
          >
            Salto Azul (Espacio)
          </button>
          {playerCount === 2 && (
            <button
              type="button"
              onClick={() => triggerJump(2)}
              className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-[#DC2626] border-2 border-[#DC2626] text-xs font-extrabold shadow-[0_2px_0_#991B1B] cursor-pointer"
            >
              Salto Rojo (↑)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
