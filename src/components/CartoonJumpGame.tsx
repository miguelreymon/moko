import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, TelemetryPacket } from '../types/game';
import { useMokoCountdown } from '../hooks/useMokoCountdown';
import { useRemoteGameCommands } from '../hooks/useRemoteGameCommands';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { GameCountdownOverlay } from './GameCountdownOverlay';

interface CartoonJumpGameProps {
  telemetry: TelemetryPacket | null;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  showTestJumpButton?: boolean;
  externalPaused?: boolean;
  fullscreenLayout?: boolean;
}

type RoundStatus = 'READY' | 'PLAYING' | 'FINISHED';

interface PopWord {
  id: number;
  text: string;
  xOffset: number;
}

const BEST_SCORE_KEY = 'saltaplay_cartoon_jump_best_v1';
const DURATION_OPTIONS = [20, 30, 45, 60];
const JUMP_WORDS = ['¡BOING!', '¡GENIAL!', '¡ARRIBA!', '¡SALTO!', '¡SUPER!'];

function loadBestScore(): number {
  try {
    const val = Number(localStorage.getItem(BEST_SCORE_KEY) || '0');
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(val: number): void {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(val));
  } catch {
    // Ignore storage errors
  }
}

export function CartoonJumpGame({
  telemetry,
  onGameStateChange,
  showTestJumpButton = true,
  externalPaused = false,
  fullscreenLayout = false,
}: CartoonJumpGameProps) {
  const [status, setStatus] = useState<RoundStatus>('READY');
  const [durationSec, setDurationSec] = useState<number>(30);
  const [remainingSecCeil, setRemainingSecCeil] = useState<number>(30);
  const [jumps, setJumps] = useState<number>(0);
  const [bestScore, setBestScore] = useState<number>(() => loadBestScore());
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [isAirborne, setIsAirborne] = useState(false);
  const [popWords, setPopWords] = useState<PopWord[]>([]);

  const statusRef = useRef<RoundStatus>(status);
  statusRef.current = status;
  const jumpsRef = useRef(jumps);
  jumpsRef.current = jumps;
  const bestScoreRef = useRef(bestScore);
  bestScoreRef.current = bestScore;
  const airborneRef = useRef(false);
  const remainingSecRef = useRef(30);
  const durationSecRef = useRef(30);
  const externalPausedRef = useRef(externalPaused);
  externalPausedRef.current = externalPaused;

  // Direct SVG & HUD DOM refs for 60 FPS animation without React reconciliation
  const piggyGroupRef = useRef<SVGGElement | null>(null);
  const shadowEllipseRef = useRef<SVGEllipseElement | null>(null);
  const puddleEllipseRef = useRef<SVGEllipseElement | null>(null);
  const splashGroupRef = useRef<SVGGElement | null>(null);
  const splashC1Ref = useRef<SVGCircleElement | null>(null);
  const splashC2Ref = useRef<SVGCircleElement | null>(null);
  const splashC3Ref = useRef<SVGCircleElement | null>(null);
  const splashC4Ref = useRef<SVGCircleElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  // Physics refs
  const physRef = useRef({
    y: 0,
    vy: 0,
    airborne: false,
    squashTimer: 0,
    splashTimer: 0,
  });

  const wasJumpingRef = useRef(false);
  const lastJumpSeqRef = useRef<number | null>(null);
  const lastJumpTriggerRef = useRef(0);
  const roundEndTimeRef = useRef(0);
  const popIdRef = useRef(1);

  const triggerCharacterJump = useCallback((countInScore: boolean) => {
    if (externalPausedRef.current) return;
    const now = performance.now();
    if (now - lastJumpTriggerRef.current < 320) return;
    lastJumpTriggerRef.current = now;

    // Launch jump arc
    physRef.current.vy = 690;
    physRef.current.airborne = true;
    physRef.current.squashTimer = 0.11;
    soundFx.playJumpBoing();

    if (countInScore && statusRef.current === 'PLAYING') {
      const next = jumpsRef.current + 1;
      jumpsRef.current = next;
      setJumps(next);

      const wordId = popIdRef.current++;
      const word = JUMP_WORDS[next % JUMP_WORDS.length];
      const xOffset = ((next % 3) - 1) * 34;
      setPopWords((prev) => [...prev.slice(-3), { id: wordId, text: `+1 ${word}`, xOffset }]);
      window.setTimeout(() => {
        setPopWords((prev) => prev.filter((p) => p.id !== wordId));
      }, 750);
    }
  }, []);

  const handleIncomingTelemetry = useCallback(
    (packet: TelemetryPacket | null) => {
      if (!packet || packet.playerSlot === 2) return;
      const seq = packet.jumpSeq;
      let seqTriggered = false;
      if (typeof seq === 'number') {
        if (lastJumpSeqRef.current !== null && seq > lastJumpSeqRef.current) {
          seqTriggered = true;
        }
        lastJumpSeqRef.current = seq;
      }
      const isJumpingNow = Boolean(packet.calibrated && packet.activeActions.includes('JUMP'));
      if (seqTriggered || (isJumpingNow && !wasJumpingRef.current)) {
        triggerCharacterJump(statusRef.current === 'PLAYING');
      }
      wasJumpingRef.current = isJumpingNow;
    },
    [triggerCharacterJump],
  );

  useEffect(() => {
    const latest = liveTelemetryBus.getLatest(1);
    if (latest) handleIncomingTelemetry(latest);
    return liveTelemetryBus.subscribeTelemetry((packet) => {
      if (packet.playerSlot !== 2) {
        handleIncomingTelemetry(packet);
      }
    });
  }, [handleIncomingTelemetry]);

  // Fallback for direct telemetry prop updates
  useEffect(() => {
    if (telemetry) handleIncomingTelemetry(telemetry);
  }, [telemetry, handleIncomingTelemetry]);

  // Keyboard Space shortcut for quick testing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && e.target === document.body) {
        e.preventDefault();
        triggerCharacterJump(statusRef.current === 'PLAYING');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerCharacterJump]);

  // 60 FPS imperative SVG animation + countdown loop
  useEffect(() => {
    let rafId = 0;
    let prevTime = performance.now();
    let lastSquashStr = '1,1';
    let lastHadSplash = false;

    const frame = (now: number) => {
      const frameMs = now - prevTime;
      const dt = Math.min(frameMs / 1000, 0.05);
      prevTime = now;

      const p = physRef.current;
      let yChanged = false;
      if (p.airborne || p.y > 0) {
        p.y += p.vy * dt;
        p.vy -= 1850 * dt; // Gravity
        if (p.y <= 0) {
          p.y = 0;
          p.vy = 0;
          p.airborne = false;
          p.squashTimer = 0.14;
          p.splashTimer = 0.35;
        }
        yChanged = true;
      }

      let sx = 1;
      let sy = 1;
      if (p.squashTimer > 0) {
        p.squashTimer = Math.max(0, p.squashTimer - dt);
        if (p.airborne) {
          sx = 0.91;
          sy = 1.11;
        } else {
          sx = 1.14;
          sy = 0.87;
        }
      }
      const squashStr = `${sx},${sy}`;

      if (yChanged || squashStr !== lastSquashStr) {
        lastSquashStr = squashStr;
        if (piggyGroupRef.current) {
          piggyGroupRef.current.setAttribute(
            'transform',
            `translate(600, ${(545 - p.y).toFixed(2)}) scale(${sx}, ${sy})`,
          );
        }
        if (shadowEllipseRef.current) {
          const shadowScale = Math.max(0.45, 1 - p.y / 260);
          shadowEllipseRef.current.setAttribute('rx', (48 * shadowScale).toFixed(1));
          shadowEllipseRef.current.setAttribute('ry', (13 * shadowScale).toFixed(1));
          shadowEllipseRef.current.setAttribute('opacity', (0.32 * shadowScale).toFixed(3));
        }
      }

      const nextAirborne = p.y > 6;
      if (nextAirborne !== airborneRef.current) {
        airborneRef.current = nextAirborne;
        setIsAirborne(nextAirborne);
      }

      if (p.splashTimer > 0) {
        p.splashTimer = Math.max(0, p.splashTimer - dt);
        const splash = p.splashTimer / 0.35;
        lastHadSplash = true;
        if (puddleEllipseRef.current) {
          puddleEllipseRef.current.setAttribute('rx', (118 + splash * 14).toFixed(1));
          puddleEllipseRef.current.setAttribute('ry', (32 + splash * 5).toFixed(1));
        }
        if (splashGroupRef.current) {
          if (splash > 0.05) {
            splashGroupRef.current.style.display = 'inline';
            splashGroupRef.current.setAttribute('opacity', splash.toFixed(3));
            const spread = (1 - splash) * 35;
            const spreadSm = (1 - splash) * 20;
            splashC1Ref.current?.setAttribute('cx', (-85 - spread).toFixed(1));
            splashC1Ref.current?.setAttribute('cy', (-25 - splash * 45).toFixed(1));
            splashC2Ref.current?.setAttribute('cx', (85 + spread).toFixed(1));
            splashC2Ref.current?.setAttribute('cy', (-22 - splash * 42).toFixed(1));
            splashC3Ref.current?.setAttribute('cx', (-42 - spreadSm).toFixed(1));
            splashC3Ref.current?.setAttribute('cy', (-38 - splash * 58).toFixed(1));
            splashC4Ref.current?.setAttribute('cx', (46 + spreadSm).toFixed(1));
            splashC4Ref.current?.setAttribute('cy', (-34 - splash * 54).toFixed(1));
          } else {
            splashGroupRef.current.style.display = 'none';
          }
        }
      } else if (lastHadSplash) {
        lastHadSplash = false;
        puddleEllipseRef.current?.setAttribute('rx', '118');
        puddleEllipseRef.current?.setAttribute('ry', '32');
        if (splashGroupRef.current) {
          splashGroupRef.current.style.display = 'none';
        }
      }

      // Countdown timer during PLAYING (imperative bar + 1Hz React state)
      if (statusRef.current === 'PLAYING' && externalPausedRef.current) {
        roundEndTimeRef.current += frameMs;
      }

      if (statusRef.current === 'PLAYING' && !externalPausedRef.current) {
        const left = Math.max(0, roundEndTimeRef.current - Date.now());
        const pct = Math.max(0, Math.min(100, (left / (durationSecRef.current * 1000)) * 100));
        if (progressBarRef.current) {
          progressBarRef.current.style.width = `${pct.toFixed(2)}%`;
        }
        const nextSecCeil = Math.ceil(left / 1000);
        if (nextSecCeil !== remainingSecRef.current) {
          remainingSecRef.current = nextSecCeil;
          setRemainingSecCeil(nextSecCeil);
        }
        if (left <= 0) {
          statusRef.current = 'FINISHED';
          setStatus('FINISHED');
          soundFx.playRoundFinish();
          if (jumpsRef.current > bestScoreRef.current) {
            setBestScore(jumpsRef.current);
            saveBestScore(jumpsRef.current);
            setIsNewRecord(true);
          }
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const startRoundImmediate = useCallback(
    (customDuration?: number) => {
      const secs = customDuration ?? durationSec;
      durationSecRef.current = secs;
      setDurationSec(secs);
      setJumps(0);
      jumpsRef.current = 0;
      setIsNewRecord(false);
      remainingSecRef.current = secs;
      setRemainingSecCeil(secs);
      if (progressBarRef.current) {
        progressBarRef.current.style.width = '100%';
      }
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

  const startRound = useCallback(
    (customDuration?: number) => {
      if (isCountingDown) return;
      pendingSecsRef.current = customDuration;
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

  // Broadcast live snapshot to TV/Mobile sync callback
  useEffect(() => {
    onGameStateChange?.({
      game: 'cartoon-jump',
      status: isCountingDown ? 'COUNTDOWN' : status,
      countdownSec: countdownSec ?? undefined,
      jumps,
      remainingSec: remainingSecCeil,
      durationSec,
    });
  }, [status, isCountingDown, countdownSec, jumps, remainingSecCeil, durationSec, onGameStateChange]);

  const timeProgressPct = Math.max(
    0,
    Math.min(100, (remainingSecCeil / Math.max(1, durationSec)) * 100),
  );

  const barColorClass =
    timeProgressPct > 45
      ? 'bg-emerald-400'
      : timeProgressPct > 20
        ? 'bg-amber-400'
        : 'bg-rose-500';

  return (
    <div
      className={
        fullscreenLayout
          ? 'relative w-full h-full overflow-hidden select-none bg-[#87CEEB]'
          : 'relative w-full aspect-video min-h-[380px] max-h-[78vh] rounded-3xl overflow-hidden border-4 border-slate-900 shadow-2xl select-none bg-[#87CEEB]'
      }
    >
      {/* Peppa-Pig-Inspired Storybook Cartoon Scene (100% Vector SVG) */}
      <svg
        viewBox="0 0 1200 675"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cartoonSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#67C8FF" />
            <stop offset="68%" stopColor="#B8E8FF" />
            <stop offset="100%" stopColor="#DFF4FF" />
          </linearGradient>
        </defs>

        {/* Sky */}
        <rect width="1200" height="675" fill="url(#cartoonSky)" />

        {/* Smiling Cartoon Sun */}
        <g transform="translate(150, 118)">
          <g className="origin-center animate-[spin_28s_linear_infinite]">
            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
              <line
                key={deg}
                x1="0"
                y1="-62"
                x2="0"
                y2="-80"
                stroke="#F59E0B"
                strokeWidth="9"
                strokeLinecap="round"
                transform={`rotate(${deg})`}
              />
            ))}
          </g>
          <circle cx="0" cy="0" r="48" fill="#FDE047" stroke="#D97706" strokeWidth="5" />
          <circle cx="-15" cy="-7" r="4.5" fill="#78350F" />
          <circle cx="15" cy="-7" r="4.5" fill="#78350F" />
          <path
            d="M -15 9 Q 0 22 15 9"
            fill="none"
            stroke="#78350F"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
        </g>

        {/* Fluffy Storybook Clouds */}
        <g fill="#FFFFFF" stroke="#60A5FA" strokeWidth="4" strokeLinejoin="round">
          <path d="M 350 115 C 340 85 375 68 400 84 C 415 56 462 56 476 86 C 504 82 522 108 504 128 L 362 128 C 344 128 338 118 350 115 Z" />
          <path d="M 780 96 C 770 68 802 52 826 68 C 842 40 890 42 904 72 C 930 68 946 92 930 112 L 792 112 C 774 112 768 100 780 96 Z" />
          <path d="M 1010 155 C 1004 134 1028 122 1046 134 C 1058 112 1094 114 1104 136 C 1124 134 1134 152 1122 166 L 1018 166 C 1006 166 1002 158 1010 155 Z" />
        </g>

        {/* Distant Rolling Green Hill */}
        <path
          d="M -40 480 Q 280 315 620 435 T 1240 410 L 1240 690 L -40 690 Z"
          fill="#86EFAC"
          stroke="#16A34A"
          strokeWidth="6"
        />

        {/* Little Yellow House on the Hill (Peppa-style!) */}
        <g transform="translate(885, 290)" strokeLinejoin="round">
          {/* Chimney + Smoke */}
          <rect x="108" y="-20" width="24" height="44" fill="#F87171" stroke="#7F1D1D" strokeWidth="4" />
          <circle cx="122" cy="-36" r="9" fill="#FFFFFF" opacity="0.85" />
          <circle cx="136" cy="-54" r="12" fill="#FFFFFF" opacity="0.7" />
          {/* House Body */}
          <rect x="20" y="34" width="136" height="106" rx="8" fill="#FEF08A" stroke="#854D0E" strokeWidth="5" />
          {/* Red Roof */}
          <polygon points="4,38 88,-24 172,38" fill="#EF4444" stroke="#7F1D1D" strokeWidth="5" />
          {/* Door */}
          <rect x="44" y="82" width="34" height="58" rx="16" fill="#FB923C" stroke="#7C2D12" strokeWidth="4" />
          <circle cx="70" cy="112" r="3.5" fill="#7C2D12" />
          {/* Windows */}
          <rect x="98" y="66" width="38" height="36" rx="6" fill="#BAE6FD" stroke="#0369A1" strokeWidth="4" />
          <line x1="117" y1="66" x2="117" y2="102" stroke="#0369A1" strokeWidth="3" />
          <line x1="98" y1="84" x2="136" y2="84" stroke="#0369A1" strokeWidth="3" />
        </g>

        {/* Cute Storybook Tree on Left Hill */}
        <g transform="translate(210, 315)">
          <rect x="-12" y="45" width="24" height="75" rx="6" fill="#A16207" stroke="#451A03" strokeWidth="4.5" />
          <circle cx="0" cy="22" r="46" fill="#22C55E" stroke="#14532D" strokeWidth="5" />
          <circle cx="-26" cy="34" r="32" fill="#4ADE80" stroke="#14532D" strokeWidth="4.5" />
          <circle cx="28" cy="34" r="32" fill="#4ADE80" stroke="#14532D" strokeWidth="4.5" />
          <circle cx="-12" cy="14" r="7" fill="#EF4444" />
          <circle cx="18" cy="28" r="7" fill="#EF4444" />
          <circle cx="4" cy="44" r="7" fill="#EF4444" />
        </g>

        {/* Foreground Lush Meadow */}
        <path
          d="M -40 505 Q 420 445 840 495 T 1240 475 L 1240 690 L -40 690 Z"
          fill="#4ADE80"
          stroke="#15803D"
          strokeWidth="6"
        />

        {/* Little Storybook Daisies */}
        {[
          { x: 140, y: 570, c: '#F472B6' },
          { x: 290, y: 545, c: '#FACC15' },
          { x: 930, y: 560, c: '#F472B6' },
          { x: 1050, y: 590, c: '#A78BFA' },
        ].map((f, idx) => (
          <g key={idx} transform={`translate(${f.x}, ${f.y})`}>
            <line x1="0" y1="0" x2="0" y2="24" stroke="#15803D" strokeWidth="4" strokeLinecap="round" />
            <circle cx="-9" cy="-4" r="7" fill="#FFFFFF" stroke="#15803D" strokeWidth="2.5" />
            <circle cx="9" cy="-4" r="7" fill="#FFFFFF" stroke="#15803D" strokeWidth="2.5" />
            <circle cx="0" cy="-12" r="7" fill="#FFFFFF" stroke="#15803D" strokeWidth="2.5" />
            <circle cx="0" cy="4" r="7" fill="#FFFFFF" stroke="#15803D" strokeWidth="2.5" />
            <circle cx="0" cy="-4" r="6.5" fill={f.c} />
          </g>
        ))}

        {/* Muddy Puddle beneath the Character */}
        <g transform="translate(600, 565)">
          <ellipse
            ref={puddleEllipseRef}
            cx="0"
            cy="0"
            rx="118"
            ry="32"
            fill="#B45309"
            stroke="#78350F"
            strokeWidth="5"
          />
          <ellipse cx="-24" cy="-6" rx="54" ry="12" fill="#D97706" opacity="0.55" />

          {/* Splash droplets on landing */}
          <g
            ref={splashGroupRef}
            fill="#B45309"
            stroke="#78350F"
            strokeWidth="3"
            style={{ display: 'none' }}
          >
            <circle ref={splashC1Ref} cx="-85" cy="-25" r="9" />
            <circle ref={splashC2Ref} cx="85" cy="-22" r="9" />
            <circle ref={splashC3Ref} cx="-42" cy="-38" r="7" />
            <circle ref={splashC4Ref} cx="46" cy="-34" r="7" />
          </g>

          {/* Dynamic ground shadow */}
          <ellipse
            ref={shadowEllipseRef}
            cx="0"
            cy="-2"
            rx="48"
            ry="13"
            fill="#451A03"
            opacity="0.32"
          />
        </g>

        {/* Bouncy Cartoon Piggy-Style Character */}
        <g
          ref={piggyGroupRef}
          transform="translate(600, 545) scale(1, 1)"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          {/* Little Boots & Legs */}
          <line x1="-18" y1="-28" x2="-18" y2="-4" stroke="#F9A8D4" strokeWidth="11" />
          <line x1="18" y1="-28" x2="18" y2="-4" stroke="#F9A8D4" strokeWidth="11" />
          <path d="M -30 -4 L -12 -4 L -12 8 L -34 8 C -36 2 -34 -4 -30 -4 Z" fill="#FACC15" stroke="#854D0E" strokeWidth="4" />
          <path d="M 12 -4 L 30 -4 C 34 -4 36 2 34 8 L 12 8 Z" fill="#FACC15" stroke="#854D0E" strokeWidth="4" />

          {/* Curly Tail */}
          <path
            d="M 42 -58 Q 62 -68 58 -52 Q 52 -42 66 -46"
            fill="none"
            stroke="#DB2777"
            strokeWidth="5"
          />

          {/* Red Tunic Body */}
          <path
            d="M -38 -95 C -46 -42 -48 -24 -44 -22 L 44 -22 C 48 -24 46 -42 38 -95 Z"
            fill="#EF4444"
            stroke="#881337"
            strokeWidth="5"
          />

          {/* Arms (raise happily when jumping!) */}
          {isAirborne ? (
            <>
              <path d="M -36 -82 Q -68 -118 -76 -136" fill="none" stroke="#F472B6" strokeWidth="11" />
              <path d="M -36 -82 Q -68 -118 -76 -136" fill="none" stroke="#9D174D" strokeWidth="4" />
              <path d="M 36 -82 Q 68 -118 76 -136" fill="none" stroke="#F472B6" strokeWidth="11" />
              <path d="M 36 -82 Q 68 -118 76 -136" fill="none" stroke="#9D174D" strokeWidth="4" />
            </>
          ) : (
            <>
              <path d="M -36 -82 Q -64 -64 -70 -46" fill="none" stroke="#F472B6" strokeWidth="11" />
              <path d="M -36 -82 Q -64 -64 -70 -46" fill="none" stroke="#9D174D" strokeWidth="4" />
              <path d="M 36 -82 Q 64 -64 70 -46" fill="none" stroke="#F472B6" strokeWidth="11" />
              <path d="M 36 -82 Q 64 -64 70 -46" fill="none" stroke="#9D174D" strokeWidth="4" />
            </>
          )}

          {/* Ears */}
          <ellipse
            cx="-26"
            cy={isAirborne ? -174 : -178}
            rx="11"
            ry="22"
            transform={`rotate(${isAirborne ? -22 : -12} -26 -176)`}
            fill="#FBCFE8"
            stroke="#9D174D"
            strokeWidth="4.5"
          />
          <ellipse
            cx="14"
            cy={isAirborne ? -178 : -180}
            rx="11"
            ry="22"
            transform={`rotate(${isAirborne ? 18 : 8} 14 -178)`}
            fill="#FBCFE8"
            stroke="#9D174D"
            strokeWidth="4.5"
          />

          {/* Round Head */}
          <circle cx="-4" cy="-130" r="46" fill="#FBCFE8" stroke="#9D174D" strokeWidth="5" />

          {/* Snout */}
          <ellipse cx="36" cy="-134" rx="20" ry="15" fill="#F9A8D4" stroke="#9D174D" strokeWidth="4.5" />
          <circle cx="32" cy="-135" r="3.5" fill="#831843" />
          <circle cx="43" cy="-135" r="3.5" fill="#831843" />

          {/* Rosy Cheek */}
          <circle cx="-22" cy="-120" r="10" fill="#F472B6" opacity="0.65" />

          {/* Eyes */}
          <circle cx="-12" cy="-144" r="8" fill="#FFFFFF" stroke="#831843" strokeWidth="3.5" />
          <circle cx="10" cy="-144" r="8" fill="#FFFFFF" stroke="#831843" strokeWidth="3.5" />
          <circle cx="-10" cy="-144" r="4" fill="#1E293B" />
          <circle cx="12" cy="-144" r="4" fill="#1E293B" />

          {/* Big Happy Smile */}
          <path
            d={isAirborne ? 'M -8 -114 Q 6 -98 20 -114 Z' : 'M -8 -114 Q 6 -102 20 -114'}
            fill={isAirborne ? '#FB7185' : 'none'}
            stroke="#831843"
            strokeWidth="4"
          />
        </g>
      </svg>

      {/* Floating Comic Jump Pop Words */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        {popWords.map((p) => (
          <div
            key={p.id}
            style={{ transform: `translate(${p.xOffset}px, -110px)` }}
            className="animate-pop-in font-display text-2xl sm:text-3xl font-extrabold text-amber-300 drop-shadow-[0_3px_0_rgba(15,23,42,0.95)]"
          >
            {p.text}
          </div>
        ))}
      </div>

      {/* Top Cartoon HUD: Jump Counter & Countdown Bar */}
      <div
        className={`relative z-10 p-3 sm:p-5 flex flex-wrap items-start justify-between gap-3 ${
          fullscreenLayout ? 'pr-40 sm:pr-44' : ''
        }`}
      >
        {/* Jump Counter Card */}
        <div className="bg-white/95 text-slate-900 border-3 border-slate-900 rounded-2xl px-4 py-2.5 shadow-[0_4px_0_#0f172a] flex items-center gap-3">
          <div className="text-2xl sm:text-3xl leading-none" aria-hidden="true">
            🦘
          </div>
          <div>
            <div className="text-[11px] font-bold text-slate-500">Saltos realizados</div>
            <div className="flex items-baseline gap-2.5">
              <span className="font-display font-mono tabular-nums text-3xl sm:text-4xl font-extrabold text-slate-900 leading-none">
                {jumps}
              </span>
              <span className="text-xs font-bold text-amber-600 font-mono tabular-nums">
                Récord {bestScore}
              </span>
            </div>
          </div>
        </div>

        {/* Countdown Progress Bar Card */}
        <div className="bg-white/95 text-slate-900 border-3 border-slate-900 rounded-2xl px-4 py-2.5 shadow-[0_4px_0_#0f172a] min-w-[220px] sm:min-w-[280px] flex-1 max-w-sm">
          <div className="flex items-center justify-between text-xs font-bold mb-1.5">
            <span className="text-slate-600">Tiempo restante</span>
            <span className="font-mono tabular-nums text-lg font-extrabold text-slate-900">
              {remainingSecCeil}s
            </span>
          </div>
          <div className="h-4 w-full bg-slate-200 border-2 border-slate-900 rounded-full overflow-hidden">
            <div
              ref={progressBarRef}
              className={`h-full ${barColorClass}`}
              style={{ width: `${timeProgressPct}%` }}
            />
          </div>
        </div>
      </div>

      <GameCountdownOverlay seconds={countdownSec} />

      {/* Center Start / Finish Overlay */}
      {status === 'READY' && !isCountingDown && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/35">
          <div className="bg-white text-slate-900 border-4 border-slate-900 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center shadow-[0_8px_0_#0f172a] space-y-5">
            <div>
              <p className="text-xs font-extrabold text-rose-500">
                Juego 1 · Sin vídeo
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
                ¡Salta en el charco!
              </h2>
              <p className="text-sm text-slate-600 mt-1.5">
                Salta frente a la cámara para hacer saltar al personaje antes de que se acabe el
                tiempo.
              </p>
            </div>

            <div>
              <div className="text-xs font-bold text-slate-500 mb-2">Duración de la ronda</div>
              <div className="grid grid-cols-4 gap-2">
                {DURATION_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      durationSecRef.current = sec;
                      setDurationSec(sec);
                      remainingSecRef.current = sec;
                      setRemainingSecCeil(sec);
                      if (progressBarRef.current) progressBarRef.current.style.width = '100%';
                    }}
                    className={`h-10 rounded-xl border-2 border-slate-900 font-mono tabular-nums text-sm font-extrabold transition-colors cursor-pointer ${
                      durationSec === sec
                        ? 'bg-amber-300 text-slate-900'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => startRound()}
              className="w-full h-14 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:translate-y-0.5 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] font-display text-lg font-extrabold text-slate-900 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Play className="w-5 h-5 fill-slate-900" />
              ¡Empezar a saltar!
            </button>
          </div>
        </div>
      )}

      {status === 'FINISHED' && !isCountingDown && !onGameStateChange && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-slate-950/50">
          <div className="animate-pop-in bg-white text-slate-900 border-4 border-slate-900 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center shadow-[0_8px_0_#0f172a] space-y-5">
            <div className="w-16 h-16 rounded-2xl bg-amber-300 border-3 border-slate-900 mx-auto flex items-center justify-center text-slate-900">
              <Trophy className="w-8 h-8" />
            </div>

            <div>
              {isNewRecord && (
                <div className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  ¡Nuevo récord personal!
                </div>
              )}
              <h2 className="font-display text-3xl font-extrabold text-slate-900">
                ¡Tiempo!
              </h2>
              <div className="mt-2 font-display font-mono tabular-nums text-5xl font-extrabold text-rose-500">
                {jumps}
              </div>
              <p className="text-sm font-bold text-slate-600 mt-1">
                {jumps === 1 ? 'salto realizado' : 'saltos realizados'} en {durationSec} segundos
              </p>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {DURATION_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => startRound(sec)}
                  className={`h-10 rounded-xl border-2 border-slate-900 font-mono tabular-nums text-xs font-extrabold transition-colors cursor-pointer ${
                    durationSec === sec
                      ? 'bg-amber-300 text-slate-900'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => startRound()}
              className="w-full h-14 rounded-2xl bg-emerald-400 hover:bg-emerald-300 active:translate-y-0.5 border-3 border-slate-900 shadow-[0_4px_0_#0f172a] font-display text-lg font-extrabold text-slate-900 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              ¡Jugar otra vez!
            </button>
          </div>
        </div>
      )}

      {/* Discreet test jump button (bottom-left) */}
      {!fullscreenLayout && showTestJumpButton && status === 'PLAYING' && (
        <button
          type="button"
          onClick={() => triggerCharacterJump(true)}
          className="absolute bottom-3 left-3 z-20 px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white text-slate-900 border-2 border-slate-900 text-xs font-bold shadow-[0_2px_0_#0f172a] cursor-pointer"
        >
          Probar salto (Espacio)
        </button>
      )}
    </div>
  );
}
