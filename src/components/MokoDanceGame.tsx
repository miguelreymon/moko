import { useCallback, useEffect, useRef, useState } from 'react';
import { Music, RotateCcw, Trophy, Users } from 'lucide-react';
import { BlueHudHead, RedHudHead } from '../assets/jumpContest';
import { soundFx } from '../audio/soundEffects';
import type { GameStateSnapshot, MotionAction, TelemetryPacket } from '../types/game';
import { recordMokoGameResult } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';

interface MokoDanceGameProps {
  telemetryP1: TelemetryPacket | null;
  telemetryP2?: TelemetryPacket | null;
  playerCount: 1 | 2;
  onPlayerCountChange: (count: 1 | 2) => void;
  onGameStateChange?: (snapshot: GameStateSnapshot) => void;
  fullscreenLayout?: boolean;
}

type Phase = 'READY' | 'PLAYING' | 'FINISHED';

interface DancePrompt {
  action: MotionAction;
  label: string;
  emoji: string;
  color: string;
}

const DANCE_PROMPTS: DancePrompt[] = [
  { action: 'HANDS_UP', label: '¡MANOS ARRIBA!', emoji: '🙌', color: '#EC4899' },
  { action: 'JUMP', label: '¡SALTA AL RITMO!', emoji: '🦘', color: '#FACC15' },
  { action: 'MOVE_LEFT', label: '¡PASO IZQUIERDA!', emoji: '⬅️', color: '#38BDF8' },
  { action: 'MOVE_RIGHT', label: '¡PASO DERECHA!', emoji: '➡️', color: '#34D399' },
  { action: 'DUCK', label: '¡AGÁCHATE!', emoji: '🦆', color: '#A855F7' },
  { action: 'RUN_IN_PLACE', label: '¡BAILA SIN PARAR!', emoji: '🕺', color: '#FB923C' },
];

const ROUND_SEC = 45;
const STEP_INTERVAL_SEC = 2.5;

export function MokoDanceGame({
  telemetryP1,
  telemetryP2 = null,
  playerCount,
  onPlayerCountChange,
  onGameStateChange,
  fullscreenLayout = false,
}: MokoDanceGameProps) {
  const [phase, setPhase] = useState<Phase>('READY');
  const [remainingSec, setRemainingSec] = useState(ROUND_SEC);
  const [scoreP1, setScoreP1] = useState(0);
  const [scoreP2, setScoreP2] = useState(0);
  const [combo, setCombo] = useState(0);
  const [currentPrompt, setCurrentPrompt] = useState<DancePrompt>(DANCE_PROMPTS[0]);
  const [feedback, setFeedback] = useState<string>('');
  const [beatPulse, setBeatPulse] = useState(0);
  const [unlockedBadge, setUnlockedBadge] = useState<string | null>(null);

  const phaseRef = useRef<Phase>('READY');
  const telP1Ref = useRef<TelemetryPacket | null>(telemetryP1);
  const telP2Ref = useRef<TelemetryPacket | null>(telemetryP2);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const onGameStateRef = useRef(onGameStateChange);
  const stepBarRef = useRef<HTMLDivElement | null>(null);

  const score1Ref = useRef(0);
  const score2Ref = useRef(0);
  const comboRef = useRef(0);
  const promptIdxRef = useRef(0);
  const p1HitStepRef = useRef(false);
  const p2HitStepRef = useRef(false);
  const lastJumpSeq1Ref = useRef<number | null>(null);
  const lastJumpSeq2Ref = useRef<number | null>(null);
  const recordedFinishRef = useRef(false);

  useEffect(() => {
    telP1Ref.current = telemetryP1;
  }, [telemetryP1]);
  useEffect(() => {
    telP2Ref.current = telemetryP2;
  }, [telemetryP2]);
  useEffect(() => {
    playerCountRef.current = playerCount;
  }, [playerCount]);
  useEffect(() => {
    onGameStateRef.current = onGameStateChange;
  }, [onGameStateChange]);

  const registerDanceHit = useCallback((slot: 1 | 2) => {
    if (phaseRef.current !== 'PLAYING') return;
    if (slot === 1 && !p1HitStepRef.current) {
      p1HitStepRef.current = true;
      comboRef.current += 1;
      const pts = comboRef.current >= 4 ? 3 : 2;
      score1Ref.current += pts;
      setScoreP1(score1Ref.current);
      setCombo(comboRef.current);
      setFeedback(comboRef.current >= 4 ? `¡SUPER RITMO x${comboRef.current}!` : '¡PERFECTO!');
      soundFx.playHit();
    } else if (slot === 2 && !p2HitStepRef.current) {
      p2HitStepRef.current = true;
      score2Ref.current += 2;
      setScoreP2(score2Ref.current);
    }
  }, []);

  const checkTelemetryDanceHit = useCallback(
    (packet: TelemetryPacket) => {
      if (phaseRef.current !== 'PLAYING') return;
      const prompt = DANCE_PROMPTS[promptIdxRef.current];

      if (packet.playerSlot === 2) {
        telP2Ref.current = packet;
        if (playerCountRef.current === 2 && !p2HitStepRef.current) {
          const jump2 =
            typeof packet.jumpSeq === 'number' && packet.jumpSeq !== lastJumpSeq2Ref.current;
          if (typeof packet.jumpSeq === 'number') lastJumpSeq2Ref.current = packet.jumpSeq;
          if (
            (prompt.action === 'JUMP' && (jump2 || packet.activeActions.includes('JUMP'))) ||
            packet.activeActions.includes(prompt.action)
          ) {
            registerDanceHit(2);
          }
        }
        return;
      }

      telP1Ref.current = packet;
      if (!p1HitStepRef.current) {
        const jumpTriggered =
          typeof packet.jumpSeq === 'number' && packet.jumpSeq !== lastJumpSeq1Ref.current;
        if (typeof packet.jumpSeq === 'number') lastJumpSeq1Ref.current = packet.jumpSeq;
        const hit =
          (prompt.action === 'JUMP' &&
            (jumpTriggered || packet.activeActions.includes('JUMP'))) ||
          (prompt.action === 'MOVE_LEFT' &&
            (packet.lane === 'MOVE_LEFT' || packet.activeActions.includes('MOVE_LEFT'))) ||
          (prompt.action === 'MOVE_RIGHT' &&
            (packet.lane === 'MOVE_RIGHT' || packet.activeActions.includes('MOVE_RIGHT'))) ||
          packet.activeActions.includes(prompt.action);
        if (hit) registerDanceHit(1);
      }

      if (playerCountRef.current === 2 && !p2HitStepRef.current && !telP2Ref.current && packet.p2) {
        const p2 = packet.p2;
        const jump2 = typeof p2.jumpSeq === 'number' && p2.jumpSeq !== lastJumpSeq2Ref.current;
        if (typeof p2.jumpSeq === 'number') lastJumpSeq2Ref.current = p2.jumpSeq;
        if (
          (prompt.action === 'JUMP' && (jump2 || p2.activeActions.includes('JUMP'))) ||
          p2.activeActions.includes(prompt.action)
        ) {
          registerDanceHit(2);
        }
      }
    },
    [registerDanceHit],
  );

  useEffect(() => {
    const t1 = liveTelemetryBus.getLatest(1);
    const t2 = liveTelemetryBus.getLatest(2);
    if (t1) checkTelemetryDanceHit(t1);
    if (t2) checkTelemetryDanceHit(t2);
    return liveTelemetryBus.subscribeTelemetry(checkTelemetryDanceHit);
  }, [checkTelemetryDanceHit]);

  const startGame = useCallback(() => {
    score1Ref.current = 0;
    score2Ref.current = 0;
    comboRef.current = 0;
    promptIdxRef.current = 0;
    p1HitStepRef.current = false;
    p2HitStepRef.current = false;
    lastJumpSeq1Ref.current = telP1Ref.current?.jumpSeq ?? null;
    lastJumpSeq2Ref.current = telP2Ref.current?.jumpSeq ?? null;
    recordedFinishRef.current = false;
    setUnlockedBadge(null);

    phaseRef.current = 'PLAYING';
    setPhase('PLAYING');
    setScoreP1(0);
    setScoreP2(0);
    setCombo(0);
    setRemainingSec(ROUND_SEC);
    setCurrentPrompt(DANCE_PROMPTS[0]);
    if (stepBarRef.current) stepBarRef.current.style.width = '0%';
    setFeedback('¡Sigue el paso!');
    soundFx.playDanceBeat(0);
  }, []);

  // Keyboard shortcuts for testing & Smart TV remote
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current !== 'PLAYING') {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          startGame();
        }
        return;
      }
      const prompt = DANCE_PROMPTS[promptIdxRef.current];
      const matches =
        (prompt.action === 'JUMP' && (e.code === 'Space' || e.code === 'KeyW' || e.code === 'ArrowUp')) ||
        (prompt.action === 'HANDS_UP' && (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space')) ||
        (prompt.action === 'MOVE_LEFT' && (e.code === 'KeyA' || e.code === 'ArrowLeft')) ||
        (prompt.action === 'MOVE_RIGHT' && (e.code === 'KeyD' || e.code === 'ArrowRight')) ||
        (prompt.action === 'DUCK' && (e.code === 'KeyS' || e.code === 'ArrowDown')) ||
        (prompt.action === 'RUN_IN_PLACE' && (e.code === 'Space' || e.code === 'Enter'));
      if (matches) {
        e.preventDefault();
        registerDanceHit(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [registerDanceHit, startGame]);

  // Game clock + beat music + telemetry matching
  useEffect(() => {
    if (phase !== 'PLAYING') return;

    const startMs = performance.now();
    let beatCount = 0;
    let lastStepIndex = 0;
    let lastRem = ROUND_SEC;
    let lastSnapKey = '';

    const beatTimer = window.setInterval(() => {
      beatCount += 1;
      setBeatPulse((p) => (p + 1) % 4);
      soundFx.playDanceBeat(beatCount);
    }, 520);

    const loopTimer = window.setInterval(() => {
      const elapsedSec = (performance.now() - startMs) / 1000;
      const rem = Math.max(0, Math.ceil(ROUND_SEC - elapsedSec));
      if (rem !== lastRem) {
        lastRem = rem;
        setRemainingSec(rem);
      }

      if (rem <= 0) {
        phaseRef.current = 'FINISHED';
        setPhase('FINISHED');
        soundFx.playRoundFinish();
        if (!recordedFinishRef.current) {
          recordedFinishRef.current = true;
          const bestHuman = Math.max(
            score1Ref.current,
            playerCountRef.current === 2 ? score2Ref.current : 0,
          );
          const res = recordMokoGameResult({
            game: 'moko-dance',
            score: bestHuman,
            playerCount: playerCountRef.current,
          });
          if (res.newlyUnlocked.length > 0) {
            setUnlockedBadge(res.newlyUnlocked[0].title);
            soundFx.playAchievementUnlock();
          }
        }
        return;
      }

      const stepIdx = Math.floor(elapsedSec / STEP_INTERVAL_SEC);
      const frac = (elapsedSec % STEP_INTERVAL_SEC) / STEP_INTERVAL_SEC;
      if (stepBarRef.current) {
        stepBarRef.current.style.width = `${Math.min(100, frac * 100).toFixed(1)}%`;
      }

      if (stepIdx !== lastStepIndex) {
        if (!p1HitStepRef.current) {
          comboRef.current = 0;
          setCombo(0);
        }
        lastStepIndex = stepIdx;
        p1HitStepRef.current = false;
        p2HitStepRef.current = false;
        promptIdxRef.current = (promptIdxRef.current + 1 + (stepIdx % 2)) % DANCE_PROMPTS.length;
        setCurrentPrompt(DANCE_PROMPTS[promptIdxRef.current]);
        setFeedback('¡Haz este paso!');
      }

      const snapKey = `${score1Ref.current}:${score2Ref.current}:${rem}`;
      if (snapKey !== lastSnapKey) {
        lastSnapKey = snapKey;
        onGameStateRef.current?.({
          game: 'moko-dance',
          status: 'PLAYING',
          jumps: score1Ref.current,
          jumpsP2: score2Ref.current,
          remainingSec: rem,
          durationSec: ROUND_SEC,
          playerCount: playerCountRef.current,
        });
      }
    }, 80);

    return () => {
      window.clearInterval(beatTimer);
      window.clearInterval(loopTimer);
    };
  }, [phase]);

  return (
    <div
      className={`relative w-full overflow-hidden select-none flex flex-col justify-between bg-gradient-to-b from-indigo-950 via-purple-900 to-fuchsia-900 ${
        fullscreenLayout ? 'h-full' : 'h-[620px] rounded-3xl border border-purple-500/50'
      }`}
    >
      {/* Disco Spotlight Cones */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -top-24 left-1/4 w-72 h-[140%] opacity-25 transition-transform duration-300"
          style={{
            background: 'linear-gradient(180deg, rgba(56,189,248,0.85), transparent)',
            transform: `rotate(${beatPulse % 2 === 0 ? -12 : 12}deg)`,
          }}
        />
        <div
          className="absolute -top-24 right-1/4 w-72 h-[140%] opacity-25 transition-transform duration-300"
          style={{
            background: 'linear-gradient(180deg, rgba(244,114,182,0.85), transparent)',
            transform: `rotate(${beatPulse % 2 === 0 ? 12 : -12}deg)`,
          }}
        />
      </div>

      {/* Top HUD */}
      <div className="relative z-20 p-3 sm:p-4 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 bg-blue-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
            <BlueHudHead className="w-7 h-7" />
            <span className="font-display font-extrabold text-white text-xl tabular-nums">
              {scoreP1}
            </span>
          </div>
          {playerCount === 2 && (
            <div className="flex items-center gap-2 bg-red-600 border-2 border-white rounded-2xl px-3 py-1.5 shadow-lg">
              <RedHudHead className="w-7 h-7" />
              <span className="font-display font-extrabold text-white text-xl tabular-nums">
                {scoreP2}
              </span>
            </div>
          )}
          {combo >= 2 && (
            <div className="bg-amber-400 text-slate-950 font-display font-extrabold text-xs px-3 py-1 rounded-xl border-2 border-white shadow">
              COMBO x{combo}
            </div>
          )}
        </div>

        <div className="bg-slate-950/90 border-2 border-white/80 rounded-2xl px-4 py-1.5 text-white font-mono tabular-nums font-extrabold text-lg shadow-lg">
          🎵 {remainingSec}s
        </div>
      </div>

      {/* Center Stage: Dance Prompt + Dancing Mascots */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 pb-14 gap-6">
        <div
          className="rounded-3xl border-4 border-white px-7 py-5 text-center shadow-2xl transition-transform duration-150"
          style={{
            backgroundColor: currentPrompt.color,
            transform: `scale(${beatPulse % 2 === 0 ? 1.03 : 0.99})`,
          }}
        >
          <div className="text-5xl sm:text-6xl mb-1">{currentPrompt.emoji}</div>
          <div className="font-display text-2xl sm:text-4xl font-extrabold text-white drop-shadow">
            {currentPrompt.label}
          </div>
          <div className="mt-3 h-2.5 w-56 sm:w-72 mx-auto rounded-full bg-black/30 overflow-hidden">
            <div
              ref={stepBarRef}
              className="h-full bg-white transition-[width] duration-75"
              style={{ width: '0%' }}
            />
          </div>
          {feedback && (
            <div className="mt-2 text-xs font-extrabold text-white/95 tracking-wide">
              {feedback}
            </div>
          )}
        </div>

        {/* Dancing Mascots */}
        <div className="flex items-end justify-center gap-10 sm:gap-16">
          <div
            className="flex flex-col items-center transition-transform duration-200"
            style={{
              transform: `translateY(${beatPulse % 2 === 0 ? -14 : 0}px) rotate(${
                beatPulse === 1 ? -8 : beatPulse === 3 ? 8 : 0
              }deg)`,
            }}
          >
            <BlueHudHead className="w-24 h-24 sm:w-32 sm:h-32 drop-shadow-2xl" />
            <span className="mt-1 text-xs font-bold text-sky-200">Azul (J1)</span>
          </div>

          {playerCount === 2 && (
            <div
              className="flex flex-col items-center transition-transform duration-200"
              style={{
                transform: `translateY(${beatPulse % 2 === 1 ? -14 : 0}px) rotate(${
                  beatPulse === 0 ? 8 : beatPulse === 2 ? -8 : 0
                }deg)`,
              }}
            >
              <RedHudHead className="w-24 h-24 sm:w-32 sm:h-32 drop-shadow-2xl" />
              <span className="mt-1 text-xs font-bold text-rose-200">Rojo (J2)</span>
            </div>
          )}
        </div>

        {phase === 'PLAYING' && (
          <button
            type="button"
            onClick={() => registerDanceHit(1)}
            className="px-5 py-2.5 rounded-2xl bg-white/95 hover:bg-white text-purple-950 font-display font-extrabold text-sm shadow-xl cursor-pointer"
          >
            ¡Marcar Paso! (Espacio)
          </button>
        )}
      </div>

      {/* Dance Floor Strip */}
      <div className="h-12 w-full bg-gradient-to-r from-cyan-500/40 via-fuchsia-500/40 to-amber-400/40 border-t-2 border-white/30" />

      {phase !== 'PLAYING' && (
        <div className="absolute inset-0 z-30 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-fuchsia-400 rounded-3xl p-6 sm:p-8 max-w-md w-full text-center space-y-5 shadow-2xl">
            <div className="inline-flex items-center gap-2 bg-blue-600 text-white font-display font-extrabold text-sm px-4 py-1 rounded-full">
              <Music className="w-4 h-4" />
              {phase === 'READY' ? 'MOKO DANCE' : '¡FIN DEL CONCIERTO!'}
            </div>

            {phase === 'READY' ? (
              <>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  ¡Imita los pasos de baile!
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Haz el movimiento que aparece en pantalla frente a la cámara: levantar las manos,
                  saltar, agacharte o moverte a un lado al ritmo de la música.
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
                    1 Jugador (Solo)
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayerCountChange(2)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border-2 inline-flex items-center gap-1 cursor-pointer ${
                      playerCount === 2
                        ? 'bg-fuchsia-600 text-white border-fuchsia-700'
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
                      ? '¡Gran baile!'
                      : scoreP1 >= scoreP2
                        ? '¡Estrella Azul!'
                        : '¡Estrella Roja!'}
                  </span>
                </div>
                {playerCount === 1 ? (
                  <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-3 text-center">
                    <div className="text-xs font-bold text-blue-600">Azul (J1)</div>
                    <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                      {scoreP1}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 text-center">
                    <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-3">
                      <div className="text-xs font-bold text-blue-600">Azul (J1)</div>
                      <div className="font-display text-3xl font-extrabold text-slate-900 tabular-nums">
                        {scoreP1}
                      </div>
                    </div>
                    <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-3">
                      <div className="text-xs font-bold text-red-600">Rojo (J2)</div>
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
              className="w-full h-12 rounded-2xl bg-gradient-to-b from-fuchsia-500 to-purple-700 hover:brightness-105 text-white font-display font-extrabold text-lg shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
              {phase === 'READY' ? '¡A BAILAR!' : 'BAILAR OTRA VEZ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
