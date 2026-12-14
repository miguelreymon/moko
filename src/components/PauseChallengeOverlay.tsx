import { FastForward } from 'lucide-react';
import { ACTION_META, type VideoCue } from '../types/game';
import type { FeedbackBanner } from '../hooks/useCueSyncEngine';

interface PauseChallengeOverlayProps {
  upcomingCue: { cue: VideoCue; remainingMs: number } | null;
  waitingCue: VideoCue | null;
  feedbackBanner: FeedbackBanner | null;
  onSkip: () => void;
}

export function PauseChallengeOverlay({
  upcomingCue,
  waitingCue,
  feedbackBanner,
  onSkip,
}: PauseChallengeOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-between p-4 sm:p-6">
      {/* Top area: Feedback flash or Upcoming 1.1s preview */}
      <div className="w-full flex justify-center">
        {feedbackBanner && (
          <div
            className={`animate-pop-in px-6 py-3 rounded-2xl border shadow-2xl backdrop-blur-md text-center ${
              feedbackBanner.tone === 'hit'
                ? 'bg-emerald-500/95 border-emerald-300 text-slate-950'
                : feedbackBanner.tone === 'resume'
                  ? 'bg-lime-400/95 border-lime-200 text-slate-950'
                  : 'bg-slate-800/95 border-slate-600 text-slate-100'
            }`}
          >
            <div className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              {feedbackBanner.text}
            </div>
            {feedbackBanner.subtext && (
              <div className="text-xs sm:text-sm font-bold opacity-90">
                {feedbackBanner.subtext}
              </div>
            )}
          </div>
        )}

        {!waitingCue && !feedbackBanner && upcomingCue && (
          <div className="animate-pop-in bg-slate-950/90 border border-amber-400/60 backdrop-blur-md rounded-2xl px-5 py-3 shadow-2xl flex items-center gap-4 max-w-md w-full">
            <div className="text-4xl leading-none shrink-0" aria-hidden="true">
              {ACTION_META[upcomingCue.cue.action].emoji}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-amber-300">
                ¡Prepárate! · en {(upcomingCue.remainingMs / 1000).toFixed(1)}s
              </div>
              <div className="font-display text-xl font-bold text-white truncate">
                {ACTION_META[upcomingCue.cue.action].label}
              </div>
              <div className="mt-1.5 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-[width] duration-75"
                  style={{
                    width: `${Math.max(
                      8,
                      Math.min(100, (1 - upcomingCue.remainingMs / 1100) * 100),
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Center modal when video auto-pauses waiting for movement */}
      {waitingCue && (
        <div className="pointer-events-auto my-auto flex flex-col items-center gap-4">
          <div className="animate-pulse-ring bg-slate-950/92 border-2 border-amber-400 backdrop-blur-xl rounded-3xl px-7 py-6 sm:px-10 sm:py-8 shadow-2xl text-center max-w-md w-[90vw]">
            <div className="text-xs font-semibold text-amber-300 mb-2">
              Vídeo en pausa · ¡Tu turno!
            </div>
            <div className="animate-float-bounce text-6xl sm:text-7xl leading-none my-2" aria-hidden="true">
              {ACTION_META[waitingCue.action].emoji}
            </div>
            <h3 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight mt-2">
              {ACTION_META[waitingCue.action].label}
            </h3>
            <p className="text-sm text-slate-300 mt-1">{waitingCue.title}</p>

            <div className="mt-5 bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5">
              <p className="text-sm font-semibold text-amber-300">
                {ACTION_META[waitingCue.action].waitingText}
              </p>
            </div>

            <button
              type="button"
              onClick={onSkip}
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200 px-3 py-2 rounded-lg hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              <FastForward className="w-3.5 h-3.5" />
              Saltar reto
            </button>
          </div>
        </div>
      )}

      <div />
    </div>
  );
}
