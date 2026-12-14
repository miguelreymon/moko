import { useCallback, useEffect, useRef, useState } from 'react';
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
  MonkySmokeLayer,
  MonkyStopwatchBar,
  MonkyTakeoffStreaks,
  type MonkeyAnimPose,
  type MonkeyVariantId,
  type MonkySmokeParticle,
} from '../assets/monkyJump';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';

interface MonkyJumpGameProps {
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
  fullscreenLayout = false,
}: MonkyJumpGameProps) {
  const [status, setStatus] = useState<RoundStatus>('READY');
  const [monkeyP1, setMonkeyP1] = useState<MonkeyVariantId>('rey');
  const [monkeyP2, setMonkeyP2] = useState<MonkeyVariantId>('cool');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [remainingMs, setRemainingMs] = useState<number>(30_000);
  const [jumpsP1, setJumpsP1] = useState(0);
  const [jumpsP2, setJumpsP2] = useState(0);
  const [bestSolo, setBestSolo] = useState<number>(() => loadBestSolo());
  const [isNewRecord, setIsNewRecord] = useState(false);

  const [timeSec, setTimeSec] = useState(0);
  const [blink, setBlink] = useState(false);
  const [smokeParticles, setSmokeParticles] = useState<MonkySmokeParticle[]>([]);
  const [words, setWords] = useState<FloatingWord[]>([]);
  const [pose1, setPose1] = useState<MonkeyAnimPose>({
    yOffset: 0,
    scaleX: 1,
    scaleY: 1,
    airborne: false,
    tiltDeg: 0,
    laughing: false,
    blink: false,
  });
  const [pose2, setPose2] = useState<MonkeyAnimPose>({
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
  const [padPress1, setPadPress1] = useState(0);
  const [padPress2, setPadPress2] = useState(0);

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

  // Detect Player 1 jumps from camera telemetry (event jumpSeq + activeActions fallback)
  useEffect(() => {
    if (!telemetryP1) return;

    const p1Active = telemetryP1.calibrated && telemetryP1.activeActions.includes('JUMP');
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

  // 60 FPS Animation, Smoke & Countdown Loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();

    const stepMonkey = (
      phys: MonkeyPhys,
      dt: number,
      xPos: number,
      tint: MonkySmokeParticle['tint'],
      idleBounce: number,
    ): MonkeyAnimPose => {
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

      const scaleX =
        phys.squashTimer > 0 ? (phys.airborne ? 0.9 : 1.15) : 1;
      const scaleY =
        phys.squashTimer > 0 ? (phys.airborne ? 1.12 : 0.85) : 1;

      return {
        yOffset: phys.airborne ? phys.y : idleBounce,
        scaleX,
        scaleY,
        airborne: phys.airborne,
        tiltDeg: phys.airborne ? phys.tiltSign * 6 : 0,
        laughing: phys.laughTimer > 0,
        blink: false,
      };
    };

    const tick = (now: number) => {
      const dt = Math.min((now - prevTime) / 1000, 0.05);
      prevTime = now;
      const tSec = now / 1000;
      setTimeSec(tSec);

      const idle1 = Math.abs(Math.sin(tSec * 3.5)) * 7;
      const idle2 = Math.abs(Math.sin(tSec * 3.5 + 1.2)) * 7;

      const tint1 = getMonkeyProfile(monkeyP1Ref.current).smokeTint;
      const tint2 = getMonkeyProfile(monkeyP2Ref.current).smokeTint;

      const nextP1 = stepMonkey(
        phys1Ref.current,
        dt,
        playerCountRef.current === 1 ? 600 : 385,
        tint1,
        idle1,
      );
      const nextP2 = stepMonkey(phys2Ref.current, dt, 815, tint2, idle2);

      setPose1(nextP1);
      setPose2(nextP2);
      setStreakP1(phys1Ref.current.streakTimer / 0.28);
      setStreakP2(phys2Ref.current.streakTimer / 0.28);
      setPadPress1(phys1Ref.current.padTimer / 0.16);
      setPadPress2(phys2Ref.current.padTimer / 0.16);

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
      game: 'monky-jump',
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
        <MonkyBackdrop timeSec={timeSec} />
        <MonkyGround
          playerCount={playerCount}
          padPress1={padPress1}
          padPress2={padPress2}
        />

        <MonkyTakeoffStreaks x={p1X} y={536} intensity={streakP1} />
        {playerCount === 2 && <MonkyTakeoffStreaks x={p2X} y={536} intensity={streakP2} />}

        <MonkySmokeLayer particles={smokeParticles} />

        <MonkeyCharacter
          variant={monkeyP1}
          x={p1X}
          baseY={groundY}
          pose={{ ...pose1, blink }}
        />

        {playerCount === 2 && (
          <MonkeyCharacter
            variant={monkeyP2}
            x={p2X}
            baseY={groundY}
            pose={{ ...pose2, blink }}
          />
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
      <div className="relative z-10 p-3 sm:p-5 flex items-start justify-between gap-2 sm:gap-4">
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

      {/* Start Modal with Monkyplay Brand & Monkey Character Selector */}
      {status === 'READY' && (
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
                    setRemainingMs(sec * 1000);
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
      {status === 'FINISHED' && (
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
      {status === 'PLAYING' && (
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
