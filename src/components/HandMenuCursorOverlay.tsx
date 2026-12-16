import type { RefObject } from 'react';
import {
  HAND_DWELL_RING_CIRCUMFERENCE,
  HAND_DWELL_RING_RADIUS,
  type HandCursorPhase,
} from '../hooks/useHandMenuCursor';

interface MokoBlueHandCursorProps {
  tapping: boolean;
  hovering: boolean;
  ringCircleRef: RefObject<SVGCircleElement | null>;
}

function MokoBlueHandCursor({
  tapping,
  hovering,
  ringCircleRef,
}: MokoBlueHandCursorProps) {
  return (
    <div className="relative select-none pointer-events-none">
      {tapping && (
        <span className="absolute left-0 top-0 w-24 h-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-[#FACC15] bg-white/35 animate-ping" />
      )}

      <svg
        viewBox="0 0 96 96"
        className={`absolute left-0 top-0 w-24 h-24 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150 drop-shadow-[0_0_8px_rgba(250,204,21,0.55)] ${
          hovering ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      >
        <circle
          cx="48"
          cy="48"
          r={HAND_DWELL_RING_RADIUS}
          fill="rgba(15,23,42,0.22)"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="7"
        />
        <circle
          ref={ringCircleRef}
          cx="48"
          cy="48"
          r={HAND_DWELL_RING_RADIUS}
          fill="none"
          stroke="#FDE047"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={HAND_DWELL_RING_CIRCUMFERENCE}
          strokeDashoffset={HAND_DWELL_RING_CIRCUMFERENCE}
          transform="rotate(-90 48 48)"
        />
        <circle
          cx="48"
          cy="48"
          r="33"
          fill="none"
          stroke="rgba(255,255,255,0.6)"
          strokeWidth="1.5"
        />
      </svg>

      <div className="relative -translate-x-[42%] -translate-y-[16%]">
        <svg
          viewBox="0 0 84 96"
          className={`w-16 h-18 sm:w-20 sm:h-22 drop-shadow-[0_6px_10px_rgba(0,25,90,0.45)] transition-transform duration-100 ${
            tapping ? 'scale-75 rotate-[-10deg]' : hovering ? 'scale-105' : 'scale-100'
          }`}
          aria-hidden="true"
        >
          <path
            d="M25,74 L17,84 L32,82 L37,92 L46,83 L58,90 L57,76 Z"
            fill="#0044CC"
            stroke="#FFFFFF"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <path
            d="M32,10 C32,4 44,4 44,10 L44,36 C47,33 54,34 55,40 C58,38 65,39 65,46 C69,45 74,49 73,56 L70,69 C68,78 58,83 45,83 C32,83 24,76 20,66 L12,52 C8,46 15,39 21,44 L29,51 L29,12 C29,11 32,10 32,10 Z"
            fill={hovering ? '#2575FF' : '#1166FF'}
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinejoin="round"
          />
          <path
            d="M35,15 L35,34"
            stroke="#93C5FD"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <rect
            x="27"
            y="71"
            width="32"
            height="8"
            rx="4"
            fill="#FACC15"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        </svg>
      </div>
    </div>
  );
}

interface HandMenuCursorOverlayProps {
  phase: HandCursorPhase;
  detectProgress: number;
  hovering: boolean;
  tapping: boolean;
  cursorElRef: RefObject<HTMLDivElement | null>;
  ringCircleRef: RefObject<SVGCircleElement | null>;
}

export function HandMenuCursorOverlay({
  phase,
  detectProgress,
  hovering,
  tapping,
  cursorElRef,
  ringCircleRef,
}: HandMenuCursorOverlayProps) {
  if (phase === 'off') return null;

  return (
    <>
      {/* Clear on-screen "Raise your hand" detection prompt & status */}
      <div className="pointer-events-none fixed top-3 left-1/2 -translate-x-1/2 z-[64]">
        {phase === 'waiting' && (
          <div className="bg-slate-950/88 border-2 border-[#60A5FA] rounded-full px-4 py-1.5 shadow-2xl flex items-center gap-2.5 text-white whitespace-nowrap">
            <span className="text-lg leading-none animate-bounce">✋</span>
            <span className="font-cartoon text-xs sm:text-sm font-bold tracking-wide">
              Levanta la mano frente a la cámara para mover el cursor
            </span>
          </div>
        )}

        {phase === 'detecting' && (
          <div className="bg-[#0033AA]/95 border-2 border-[#FDE047] rounded-full px-4 py-1.5 shadow-2xl flex items-center gap-2.5 text-white whitespace-nowrap">
            <span className="text-lg leading-none">✋</span>
            <span className="font-cartoon text-xs sm:text-sm font-extrabold text-[#FDE047]">
              Detectando mano...
            </span>
            <span className="w-16 h-2 rounded-full bg-slate-900/80 overflow-hidden border border-white/40">
              <span
                className="block h-full bg-[#FDE047] transition-all duration-75"
                style={{ width: `${Math.round(detectProgress * 100)}%` }}
              />
            </span>
          </div>
        )}

        {phase === 'active' && (
          <div className="bg-emerald-500/92 border-2 border-white rounded-full px-3.5 py-1 shadow-xl flex items-center gap-2 text-slate-950 whitespace-nowrap">
            <span className="text-sm leading-none">✋</span>
            <span className="font-cartoon text-xs font-extrabold">
              Cursor activo · Mantén sobre un juego para elegir
            </span>
          </div>
        )}
      </div>

      {/* Floating 60fps Blue Moko Hand Cursor */}
      {phase === 'active' && (
        <div
          ref={cursorElRef}
          className="fixed left-0 top-0 z-[70] pointer-events-none will-change-transform"
          style={{ transform: 'translate3d(50vw, 50vh, 0)' }}
          aria-hidden="true"
        >
          <MokoBlueHandCursor
            tapping={tapping}
            hovering={hovering}
            ringCircleRef={ringCircleRef}
          />
        </div>
      )}
    </>
  );
}
