import type { RefObject } from 'react';
import {
  CoinIcon,
  HUD_TEXT_STROKE,
  PlayerSilhouette,
  RunnerIcon,
  StopwatchIcon,
  TRexBadge,
  TrophyIcon,
  WoodPlate,
} from './JungleHudAssets';

export type JungleCue = 'JUMP' | 'DUCK' | 'LEFT' | 'RIGHT';

const NUM_CLASS = 'font-cartoon tabular-nums font-bold leading-none text-white';
const LABEL_CLASS =
  'font-cartoon font-bold uppercase tracking-wide leading-none text-[#ffe9b0]';

// ---------------------------------------------------------------------------
// Barra superior: puntos + récord · "¡Corre en el sitio!" · cronómetro
// ---------------------------------------------------------------------------

export function JungleTopHud({
  score,
  bestScore,
  sprintPct,
  timerRef,
  rightInset = false,
}: {
  score: number;
  bestScore: number;
  /** 0..100 — energía del sprint */
  sprintPct: number;
  timerRef: RefObject<HTMLSpanElement | null>;
  /** reserva hueco a la derecha (por ejemplo, minivídeo del jugador en TV) */
  rightInset?: boolean;
}) {
  return (
    <div
      className={`pointer-events-none absolute top-2.5 inset-x-2.5 sm:top-4 sm:inset-x-4 z-10 flex items-start justify-between gap-2 ${
        rightInset ? 'pr-40 sm:pr-44' : ''
      }`}
    >
      {/* Izquierda: monedas/puntos + mejor puntuación */}
      <div className="flex flex-col gap-1.5">
        <WoodPlate className="flex items-center gap-2 pl-2 pr-4 py-1">
          <CoinIcon className="h-9 w-9 sm:h-11 sm:w-11 shrink-0 drop-shadow-[0_2px_0_rgba(0,0,0,0.4)]" />
          <span className={`${NUM_CLASS} text-[28px] sm:text-4xl`} style={HUD_TEXT_STROKE}>
            {score}
          </span>
        </WoodPlate>
        <WoodPlate tone="dark" className="flex items-center gap-2 pl-2 pr-3 py-1">
          <TrophyIcon className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" />
          <div className="flex flex-col gap-1">
            <span className={`${LABEL_CLASS} text-[9px] sm:text-[11px]`}>Mejor puntuación</span>
            <span className={`${NUM_CLASS} text-xl sm:text-2xl text-[#ffd21f]`} style={HUD_TEXT_STROKE}>
              {Math.max(bestScore, score)}
            </span>
          </div>
        </WoodPlate>
      </div>

      {/* Centro: barra de carrera en el sitio */}
      <WoodPlate tone="red" className="hidden sm:flex items-center gap-2.5 pl-2 pr-4 py-1.5">
        <RunnerIcon className="h-9 w-9 shrink-0" />
        <div className="flex min-w-[170px] flex-col gap-1.5">
          <span className="font-cartoon text-sm sm:text-base font-bold leading-none text-white" style={{ textShadow: '0 2px 0 #3d0a07' }}>
            ¡Corre en el sitio!
          </span>
          <div className="h-3.5 w-full overflow-hidden rounded-full border-2 border-[#3d0a07] bg-[#2a0805] p-[2px]">
            <div
              className="h-full rounded-full transition-[width] duration-150"
              style={{
                width: `${Math.max(0, Math.min(100, sprintPct))}%`,
                background: 'linear-gradient(90deg,#84cc16 0%,#facc15 55%,#ef4444 100%)',
                boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.5)',
              }}
            />
          </div>
        </div>
      </WoodPlate>

      {/* Derecha: cronómetro */}
      <WoodPlate className="flex items-center gap-2 pl-2 pr-4 py-1">
        <StopwatchIcon className="h-9 w-9 sm:h-11 sm:w-11 shrink-0 drop-shadow-[0_2px_0_rgba(0,0,0,0.4)]" />
        <span ref={timerRef} className={`${NUM_CLASS} text-[28px] sm:text-4xl`} style={HUD_TEXT_STROKE}>
          00:00
        </span>
      </WoodPlate>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tarjeta de acción (¡SALTA!, ¡AGÁCHATE!, ...)
// ---------------------------------------------------------------------------

const CUE_LABEL: Record<JungleCue, string> = {
  JUMP: '¡SALTA!',
  DUCK: '¡AGÁCHATE!',
  LEFT: '¡IZQUIERDA!',
  RIGHT: '¡DERECHA!',
};

function CueArrows({ cue, className }: { cue: JungleCue; className?: string }) {
  const green = { fill: '#8be04a', stroke: '#2f7a14', strokeWidth: 3, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 40 72" className={className} aria-hidden="true">
      {cue === 'JUMP' && (
        <>
          <path d="M20 4 L36 26 H26 V34 H14 V26 H4 Z" {...green} />
          <path d="M20 68 L36 46 H26 V38 H14 V46 H4 Z" {...green} opacity="0.55" />
        </>
      )}
      {cue === 'DUCK' && <path d="M20 68 L36 40 H26 V6 H14 V40 H4 Z" {...green} />}
      {cue === 'LEFT' && <path d="M2 36 L24 16 V28 H38 V44 H24 V56 Z" {...green} />}
      {cue === 'RIGHT' && <path d="M38 36 L16 16 V28 H2 V44 H16 V56 Z" {...green} />}
    </svg>
  );
}

export function JungleCueCard({
  cue,
  playerLabel,
  compact = false,
}: {
  cue: JungleCue;
  playerLabel?: string;
  compact?: boolean;
}) {
  const pose = cue === 'JUMP' ? 'jump' : cue === 'DUCK' ? 'duck' : 'run';
  return (
    <div
      className={`relative flex flex-col items-center rounded-[22px] border-[3px] border-[#3aa7ff] ${
        compact ? 'px-3 py-2 min-w-[140px]' : 'px-5 py-3 min-w-[190px]'
      }`}
      style={{
        background: 'linear-gradient(160deg, rgba(14,70,140,0.80) 0%, rgba(9,40,96,0.86) 100%)',
        boxShadow: '0 0 0 2px rgba(190,230,255,0.45), 0 0 26px rgba(58,167,255,0.65), inset 0 0 22px rgba(120,200,255,0.25)',
      }}
    >
      {playerLabel && (
        <span className="font-cartoon text-[11px] font-bold uppercase tracking-wider text-cyan-200 mb-1">
          {playerLabel}
        </span>
      )}
      <div className="flex items-center gap-2">
        <div
          className={`relative flex items-center justify-center rounded-full ${
            compact ? 'h-[72px] w-[72px]' : 'h-24 w-24'
          }`}
          style={{
            background: 'radial-gradient(circle, rgba(255,236,120,0.95) 0%, rgba(255,200,40,0.75) 48%, rgba(255,170,0,0) 72%)',
            boxShadow: '0 0 26px rgba(255,210,60,0.85)',
          }}
        >
          <PlayerSilhouette pose={pose} className={compact ? 'h-12 w-12' : 'h-16 w-16'} />
        </div>
        <CueArrows cue={cue} className={compact ? 'h-12 w-6' : 'h-16 w-8'} />
      </div>
      <span
        className={`font-cartoon font-bold leading-none text-[#ffd21f] mt-1 ${compact ? 'text-xl' : 'text-3xl'}`}
        style={{ ...HUD_TEXT_STROKE, transform: 'rotate(-3deg)' }}
      >
        {CUE_LABEL[cue]}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Abajo izquierda: "DINOSAURIO CERCA"
// ---------------------------------------------------------------------------

export function JungleDinoDanger({ segments, total = 10 }: { segments: number; total?: number }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 sm:bottom-4 sm:left-4 z-10 flex items-center">
      <TRexBadge className="relative z-10 h-14 w-14 sm:h-[72px] sm:w-[72px] shrink-0 drop-shadow-[0_4px_0_rgba(0,0,0,0.4)]" />
      <WoodPlate tone="dark" className="-ml-5 flex flex-col gap-1.5 pl-7 pr-3 py-1.5">
        <span className={`${LABEL_CLASS} text-[11px] sm:text-sm text-white`} style={{ textShadow: '0 2px 0 #241004' }}>
          Dinosaurio cerca
        </span>
        <div className="flex items-center gap-[3px] rounded-md border-2 border-[#150a02] bg-[#1a0d03] p-[3px]">
          {Array.from({ length: total }, (_, idx) => {
            const filled = idx < segments;
            const color = !filled
              ? '#2d1808'
              : idx >= 7
                ? 'linear-gradient(180deg,#ff7a6a,#d3201a)'
                : idx >= 4
                  ? 'linear-gradient(180deg,#ffb25a,#f0701a)'
                  : 'linear-gradient(180deg,#ffe27a,#f5a81a)';
            return (
              <div
                key={idx}
                className="h-3.5 w-3 sm:w-4 rounded-[3px]"
                style={{
                  background: color,
                  boxShadow: filled ? 'inset 0 1.5px 0 rgba(255,255,255,0.55)' : undefined,
                }}
              />
            );
          })}
        </div>
      </WoodPlate>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Abajo derecha: DISTANCIA
// ---------------------------------------------------------------------------

export function JungleDistance({
  meters,
  className = '',
}: {
  meters: number;
  /** posición absoluta (Tailwind), p. ej. 'bottom-3 right-3' */
  className?: string;
}) {
  return (
    <div className={`pointer-events-none absolute z-10 ${className}`}>
      <WoodPlate className="flex flex-col items-center gap-1 px-4 py-1.5">
        <span className={`${LABEL_CLASS} text-[10px] sm:text-xs text-white`} style={{ textShadow: '0 2px 0 #3b1a07' }}>
          Distancia
        </span>
        <span className={`${NUM_CLASS} text-2xl sm:text-4xl text-[#ffd21f]`} style={HUD_TEXT_STROKE}>
          {meters} m
        </span>
      </WoodPlate>
    </div>
  );
}
