import type { CalibrationStatus, TelemetryPacket } from '../types/game';

interface CalibrationGateOverlayProps {
  cameraReady: boolean;
  cameraError: string | null;
  telemetry: TelemetryPacket | null;
  isDualMode?: boolean;
  onSkip?: () => void;
  compact?: boolean;
}

function getGuidance(
  status: CalibrationStatus | undefined,
  isDualMode: boolean,
  p1Ready: boolean,
  p2Ready: boolean,
): {
  title: string;
  subtitle: string;
  accent: string;
} {
  if (isDualMode) {
    if (p1Ready && !p2Ready) {
      return {
        title: '🔵 J1 listo · ¡Falta 🔴 J2!',
        subtitle: 'El jugador rojo debe ponerse recto a la derecha.',
        accent: 'text-rose-300',
      };
    }
    if (!p1Ready && p2Ready) {
      return {
        title: '🔴 J2 listo · ¡Falta 🔵 J1!',
        subtitle: 'El jugador azul debe ponerse recto a la izquierda.',
        accent: 'text-sky-300',
      };
    }
  }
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
    title: isDualMode ? 'Poneos los 2 de pie frente a la cámara' : 'Ponte de pie frente a la cámara',
    subtitle: isDualMode
      ? '🔵 Azul a la izquierda · 🔴 Rojo a la derecha, mirando de frente.'
      : 'Aléjate un pasito para que se vea tu cabeza y tus hombros.',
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
  const p1Ready = Boolean(telemetry?.calibrated);
  const p2Ready = Boolean(telemetry?.p2?.calibrated);
  const p1Pct = p1Ready ? 100 : Math.min(100, Math.round((telemetry?.calibrationProgress ?? 0) * 100));
  const p2Pct = p2Ready ? 100 : Math.min(100, Math.round((telemetry?.p2?.calibrationProgress ?? 0) * 100));
  const activeStatus =
    isDualMode && p1Ready && !p2Ready
      ? telemetry?.p2?.calibrationStatus
      : telemetry?.calibrationStatus;
  const guidance = getGuidance(activeStatus, isDualMode, p1Ready, p2Ready);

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
            {isDualMode ? 'Calibración 2 jugadores' : 'Calibración inicial'}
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

      {/* Progress Bar(s) */}
      {isDualMode ? (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1 text-left">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-sky-300">🔵 J1 (Izq)</span>
              <span className="font-mono tabular-nums text-slate-200">
                {p1Ready ? 'Listo ✅' : `${p1Pct}%`}
              </span>
            </div>
            <div className="h-3 w-full bg-slate-800 rounded-full overflow-hidden border border-slate-700 p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-[width] duration-100"
                style={{ width: `${Math.max(4, p1Pct)}%` }}
              />
            </div>
          </div>

          <div className="space-y-1 text-left">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-rose-300">🔴 J2 (Der)</span>
              <span className="font-mono tabular-nums text-slate-200">
                {p2Ready ? 'Listo ✅' : `${p2Pct}%`}
              </span>
            </div>
            <div className="h-3 w-full bg-slate-800 rounded-full overflow-hidden border border-slate-700 p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-rose-400 to-amber-400 transition-[width] duration-100"
                style={{ width: `${Math.max(4, p2Pct)}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="h-3.5 w-full bg-slate-800 rounded-full overflow-hidden border border-slate-700 p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-[width] duration-100"
              style={{ width: `${Math.max(4, p1Pct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300">
            <span>De pie y recto frente a la cámara</span>
            <span>{p1Pct}%</span>
          </div>
        </div>
      )}

      {onSkip && (
        <button
          type="button"
          onClick={onSkip}
          className="pointer-events-auto text-xs font-semibold text-slate-300 hover:text-white underline cursor-pointer"
        >
          {isDualMode ? 'Continuar ya' : 'Omitir calibración y jugar con botones'}
        </button>
      )}
    </div>
  );
}
