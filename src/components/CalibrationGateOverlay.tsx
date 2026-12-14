import type { CalibrationStatus, TelemetryPacket } from '../types/game';

interface CalibrationGateOverlayProps {
  cameraReady: boolean;
  cameraError: string | null;
  telemetry: TelemetryPacket | null;
  isDualMode?: boolean;
  onSkip?: () => void;
  compact?: boolean;
}

function getGuidance(status: CalibrationStatus | undefined, isDualMode: boolean): {
  title: string;
  subtitle: string;
  accent: string;
} {
  if (status === 'NOT_VERTICAL') {
    return {
      title: '¡Ponte derechito de pie!',
      subtitle: 'Colócate recto mirando a la cámara sin salir del recuadro.',
      accent: 'text-amber-300',
    };
  }
  if (status === 'HOLD_STILL') {
    return {
      title: '¡Muy bien! No te muevas...',
      subtitle: 'Aguanta quieto 1 segundito en posición vertical.',
      accent: 'text-emerald-300',
    };
  }
  return {
    title: isDualMode ? 'Poneos de pie frente a la cámara' : 'Ponte de pie frente a la cámara',
    subtitle: 'Aléjate un pasito para que se vea tu cabeza y tus hombros.',
    accent: 'text-sky-300',
  };
}

export function CalibrationGateOverlay({
  cameraReady,
  cameraError,
  telemetry,
  isDualMode = false,
  onSkip,
  compact = false,
}: CalibrationGateOverlayProps) {
  const progressPct = Math.min(100, Math.round((telemetry?.calibrationProgress ?? 0) * 100));
  const guidance = getGuidance(telemetry?.calibrationStatus, isDualMode);

  if (cameraError) {
    return (
      <div className="bg-slate-950/92 border border-rose-500/50 rounded-2xl p-4 text-center space-y-3">
        <p className="text-xs sm:text-sm font-bold text-rose-300">{cameraError}</p>
        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-extrabold cursor-pointer"
          >
            Jugar con botones / teclado
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`bg-slate-950/88 border-2 border-amber-400/70 rounded-3xl text-center shadow-2xl ${
        compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-3.5'
      }`}
    >
      {/* Simple Standing Vertical Kid Silhouette */}
      <div className="flex items-center justify-center gap-3">
        <div className="w-11 h-14 rounded-2xl border-2 border-dashed border-emerald-400/80 bg-emerald-500/10 flex items-center justify-center shrink-0">
          <svg viewBox="0 0 36 52" className="w-7 h-11 text-emerald-300" aria-hidden="true">
            <circle cx="18" cy="10" r="6" fill="currentColor" />
            <rect x="11" y="18" width="14" height="17" rx="6" fill="currentColor" />
            <line x1="14" y1="35" x2="14" y2="49" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            <line x1="22" y1="35" x2="22" y2="49" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          </svg>
        </div>

        <div className="text-left">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
            Calibración inicial
          </div>
          <h3 className={`font-display text-base sm:text-lg font-extrabold leading-tight ${guidance.accent}`}>
            {cameraReady ? guidance.title : 'Activando cámara...'}
          </h3>
          <p className="text-xs text-slate-200 mt-0.5 leading-snug">
            {cameraReady
              ? guidance.subtitle
              : 'Cargando detector de cuerpo (MediaPipe)...'}
          </p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="h-3.5 w-full bg-slate-800 rounded-full overflow-hidden border border-slate-700 p-0.5">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-[width] duration-100"
            style={{ width: `${Math.max(4, progressPct)}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300">
          <span>De pie y recto frente a la cámara</span>
          <span>{progressPct}%</span>
        </div>
      </div>

      {onSkip && (
        <button
          type="button"
          onClick={onSkip}
          className="text-xs font-semibold text-slate-300 hover:text-white underline cursor-pointer"
        >
          Omitir calibración y jugar con botones
        </button>
      )}
    </div>
  );
}
