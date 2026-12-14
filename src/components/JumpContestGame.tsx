import { useCallback, useEffect, useRef, useState } from 'react';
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
  SmokePuffLayer,
  StopwatchCountdownBar,
  TakeoffStreaks,
  type CharacterAnimPose,
  type SmokeParticle,
} from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';

interface JumpContestGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange?: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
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
  fullscreenLayout = false,
}: JumpContestGameProps) {
  const [status, setStatus] = useState<RoundStatus>('READY');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [remainingMs, setRemainingMs] = useState<number>(30_000);
  const [jumpsP1, setJumpsP1] = useState(0);
  const [jumpsP2, setJumpsP2] = useState(0);
  const [bestSolo, setBestSolo] = useState<number>(() => loadBestSolo());
  const [isNewRecord, setIsNewRecord] = useState(false);

  // 60 FPS rendered animation state
  const [timeSec, setTimeSec] = useState(0);
  const [blink, setBlink] = useState(false);
  const [smokeParticles, setSmokeParticles] = useState<SmokeParticle[]>([]);
  const [words, setWords] = useState<FloatingWord[]>([]);
  const [pose1, setPose1] = useState<CharacterAnimPose>({
    yOffset: 0,
    scaleX: 1,
    scaleY: 1,
    airborne: false,
    tiltDeg: 0,
    laughing: false,
    blink: false,
  });
  const [pose2, setPose2] = useState<CharacterAnimPose>({
    yOffset: 0,
    scaleX: 1,
    scaleY: 1,
    airborne: false,
    tiltDeg: 0,
    laughing: false,
    blink: false,
  });
  const [streakP1, setStreakP1] = useState(0);
  const [streakP2, setStreakP2] = useState(0);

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

  // Detect Player 1 jumps from camera telemetry (event jumpSeq + activeActions fallback)
  useEffect(() => {
    if (!telemetryP1) return;

    const p1Active = telemetryP1.calibrated && telemetryP1.activeActions.includes('JUMP');
    // If playing 1-player and mobile happens to be in dual split mode, also accept p2 side so single player never misses a jump
    const p2Fallback = playerCount === 1 ? telemetryP1.p2 : undefined;
    const fallbackActive = Boolean(
      p2Fallback && p2Fallback.calibrated && p2Fallback.activeActions.includes('JUMP'),
    );

    const seqP1 = typeof telemetryP1.jumpSeq === 'number' ? telemetryP1.jumpSeq : 0;
    const seqFallback =
      p2Fallback && typeof p2Fallback.jumpSeq === 'number' ? p2Fallback.jumpSeq : 0;
    const hasSeq =
      typeof telemetryP1.jumpSeq === 'number' || typeof p2Fallback?.jumpSeq === 'number';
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
  }, [playerCount, telemetryP1, triggerJump]);

  // Detect Player 2 jumps from either 2nd mobile OR split-zone p2 on 1 camera
  useEffect(() => {
    const p2FromSplit = telemetryP1?.p2;
    const p2Source = telemetryP2?.calibrated ? telemetryP2 : p2FromSplit;
    if (!p2Source) {
      wasJumpingP2Ref.current = false;
      return;
    }

    const seq = p2Source.jumpSeq;
    let seqTriggered = false;
    if (typeof seq === 'number') {
      if (lastJumpSeqP2Ref.current !== null && seq > lastJumpSeqP2Ref.current) {
        seqTriggered = true;
      }
      lastJumpSeqP2Ref.current = seq;
    }

    const isJumpingP2 = Boolean(p2Source.calibrated && p2Source.activeActions.includes('JUMP'));
    if (playerCount === 2 && (seqTriggered || (isJumpingP2 && !wasJumpingP2Ref.current))) {
      triggerJump(2);
    }
    wasJumpingP2Ref.current = isJumpingP2;
  }, [playerCount, telemetryP1, telemetryP2, triggerJump]);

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

  // 60 FPS Animation, Smoke & Countdown Loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();

    const stepPlayer = (
      phys: PlayerPhys,
      dt: number,
      xPos: number,
      tint: 'blue' | 'red',
      idleBounce: number,
    ): CharacterAnimPose => {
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

      const scaleX =
        phys.squashTimer > 0 ? (phys.airborne ? 0.90 : 1.15) : 1;
      const scaleY =
        phys.squashTimer > 0 ? (phys.airborne ? 1.12 : 0.85) : 1;

      return {
        yOffset: phys.airborne ? phys.y : idleBounce,
        scaleX,
        scaleY,
        airborne: phys.airborne,
        tiltDeg: phys.airborne ? phys.tiltSign * 5 : 0,
        laughing: phys.laughTimer > 0,
        blink: false,
      };
    };

    const tick = (now: number) => {
      const dt = Math.min((now - prevTime) / 1000, 0.05);
      prevTime = now;
      const tSec = now / 1000;
      setTimeSec(tSec);

      const idle1 = Math.abs(Math.sin(tSec * 3.4)) * 7;
      const idle2 = Math.abs(Math.sin(tSec * 3.4 + 1.1)) * 7;

      const nextP1 = stepPlayer(
        phys1Ref.current,
        dt,
        playerCountRef.current === 1 ? 600 : 385,
        'blue',
        idle1,
      );
      const nextP2 = stepPlayer(phys2Ref.current, dt, 815, 'red', idle2);

      setPose1(nextP1);
      setPose2(nextP2);
      setStreakP1(phys1Ref.current.streakTimer / 0.28);
      setStreakP2(phys2Ref.current.streakTimer / 0.28);

      // Update smoke particles
      if (smokeRef.current.length > 0) {
        smokeRef.current = smokeRef.current
          .map((p) => ({
            ...p,
            x: p.x + p.vx * dt,
            y: p.y + p.vy * dt,
            vx: p.vx * 0.95,
            vy: p.vy * 0.95,
            life: p.life - dt * 1.9,
          }))
          .filter((p) => p.life > 0);
        setSmokeParticles(smokeRef.current);
      } else {
        setSmokeParticles((prev) => (prev.length === 0 ? prev : []));
      }

      // Update countdown timer
      if (statusRef.current === 'PLAYING') {
        const left = Math.max(0, roundEndTimeRef.current - Date.now());
        setRemainingMs(left);
        const secCeil = Math.ceil(left / 1000);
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

  const remainingSecCeil = Math.ceil(remainingMs / 1000);

  useEffect(() => {
    onGameStateChange?.({
      game: 'jump-contest',
      status,
      jumps: jumpsP1,
      jumpsP2: playerCount === 2 ? jumpsP2 : undefined,
      remainingSec: remainingSecCeil,
      durationSec,
      playerCount,
    });
  }, [status, jumpsP1, jumpsP2, playerCount, remainingSecCeil, durationSec, onGameStateChange]);

  const startRound = (customSecs?: number) => {
    const secs = customSecs ?? durationSec;
    setDurationSec(secs);
    setJumpsP1(0);
    setJumpsP2(0);
    jumpsP1Ref.current = 0;
    jumpsP2Ref.current = 0;
    setIsNewRecord(false);
    lastTickSecondRef.current = -1;
    setRemainingMs(secs * 1000);
    roundEndTimeRef.current = Date.now() + secs * 1000;
    statusRef.current = 'PLAYING';
    setStatus('PLAYING');
  };

  const progressPct = Math.max(
    0,
    Math.min(100, (remainingMs / (durationSec * 1000)) * 100),
  );

  // Drifting clouds & gently bobbing stars
  const cloud1X = ((180 + timeSec * 12) % 1360) - 80;
  const cloud2X = ((660 + timeSec * 8) % 1360) - 80;
  const cloud3X = ((1100 + timeSec * 15) % 1360) - 80;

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

        <CartoonCloud x={cloud1X} y={195} scale={1.05} />
        <CartoonCloud x={cloud2X} y={175} scale={0.95} />
        <CartoonCloud x={cloud3X} y={245} scale={1.1} />

        <FairytaleCastle />
        <CartoonTree />
        <MeadowGround playerCount={playerCount} />

        {/* Floating Golden Stars */}
        <CartoonStar
          x={210}
          y={395 + Math.sin(timeSec * 2.5) * 10}
          scale={0.95}
          rotation={Math.sin(timeSec * 1.8) * 12}
        />
        <CartoonStar
          x={555}
          y={195 + Math.cos(timeSec * 2.2) * 10}
          scale={1.05}
          rotation={Math.cos(timeSec * 1.5) * 14}
        />
        <CartoonStar
          x={1040}
          y={220 + Math.sin(timeSec * 2.8 + 1) * 10}
          scale={0.95}
          rotation={Math.sin(timeSec * 2) * 12}
        />

        {/* Takeoff Vertical Speed Streaks */}
        <TakeoffStreaks x={p1X} y={536} intensity={streakP1} />
        {playerCount === 2 && <TakeoffStreaks x={p2X} y={536} intensity={streakP2} />}

        {/* Comic Smoke Puffs */}
        <SmokePuffLayer particles={smokeParticles} />

        {/* Characters */}
        <BlueSpikyCharacter
          x={p1X}
          baseY={groundY}
          pose={{ ...pose1, blink }}
        />

        {playerCount === 2 && (
          <RedCloudCharacter
            x={p2X}
            baseY={groundY}
            pose={{ ...pose2, blink }}
          />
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
      <div className="relative z-10 p-3 sm:p-5 flex items-start justify-between gap-2 sm:gap-4">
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

      {/* Start / Player Count Overlay */}
      {status === 'READY' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/25 backdrop-blur-[2px]">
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
                    setRemainingMs(sec * 1000);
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
      {status === 'FINISHED' && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xs">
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
      {status === 'PLAYING' && (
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
