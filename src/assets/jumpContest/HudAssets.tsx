import { BlueHudHead, RedHudHead } from './CharacterAssets';

export function PlayerScoreSticker({
  player,
  jumps,
  label = 'SALTOS',
}: {
  player: 1 | 2;
  jumps: number;
  label?: string;
}) {
  const isP1 = player === 1;
  return (
    <div
      className={`relative bg-[#FFF8E7] border-4 border-white rounded-3xl px-3.5 py-2 sm:px-5 sm:py-2.5 shadow-[0_6px_0_rgba(15,23,42,0.28)] flex items-center gap-2.5 sm:gap-3.5 ${
        isP1 ? 'flex-row' : 'flex-row-reverse'
      }`}
    >
      {/* Yellow comic corner burst rays */}
      <div
        className={`pointer-events-none absolute -top-3 ${
          isP1 ? '-left-3' : '-right-3'
        } flex gap-1`}
        aria-hidden="true"
      >
        <span className="block w-1.5 h-4 bg-amber-300 rounded-full -rotate-12" />
        <span className="block w-1.5 h-3.5 bg-amber-300 rounded-full rotate-12" />
      </div>

      {isP1 ? <BlueHudHead /> : <RedHudHead />}

      <div className="text-center min-w-[64px]">
        <div
          className={`font-display text-xs sm:text-sm font-extrabold tracking-wide ${
            isP1 ? 'text-[#0044CC]' : 'text-[#DC2626]'
          }`}
        >
          {label}
        </div>
        <div
          className={`font-display font-mono tabular-nums text-3xl sm:text-5xl font-extrabold leading-none ${
            isP1 ? 'text-[#0044CC]' : 'text-[#DC2626]'
          }`}
        >
          {jumps}
        </div>
      </div>
    </div>
  );
}

export function StopwatchCountdownBar({
  remainingSec,
  durationSec,
  progressPct,
}: {
  remainingSec: number;
  durationSec: number;
  progressPct: number;
}) {
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  // Clock hand rotation matching remaining fraction
  const fraction = Math.max(0, Math.min(1, progressPct / 100));
  const handAngle = (1 - fraction) * 360;

  return (
    <div className="relative flex flex-col items-center">
      {/* Bold 00:32 centered on top of capsule */}
      <div
        className="relative z-20 -mb-3 font-display font-mono tabular-nums text-2xl sm:text-3xl font-extrabold text-white tracking-wider"
        style={{
          WebkitTextStroke: '2px #002B80',
          textShadow: '0 3px 0 #002B80',
        }}
      >
        {formatted}
      </div>

      <div className="flex items-center">
        {/* Blue Cartoon Stopwatch */}
        <div className="relative z-10 -mr-4 w-16 h-16 sm:w-20 sm:h-20 shrink-0">
          <svg viewBox="0 0 90 96" className="w-full h-full drop-shadow-md" aria-hidden="true">
            {/* Top button & side stem */}
            <rect x="37" y="2" width="16" height="10" rx="3" fill="#0044CC" />
            <rect x="41" y="10" width="8" height="6" fill="#003399" />
            <rect
              x="68"
              y="18"
              width="10"
              height="8"
              rx="2"
              transform="rotate(42 73 22)"
              fill="#0044CC"
            />
            {/* Outer blue case */}
            <circle cx="45" cy="54" r="36" fill="#0044CC" stroke="#FFFFFF" strokeWidth="3.5" />
            {/* White dial */}
            <circle cx="45" cy="54" r="27" fill="#FFFFFF" />
            {/* Dial ticks */}
            {[0, 90, 180, 270].map((deg) => (
              <line
                key={deg}
                x1="45"
                y1="30"
                x2="45"
                y2="34"
                stroke="#0044CC"
                strokeWidth="3"
                strokeLinecap="round"
                transform={`rotate(${deg} 45 54)`}
              />
            ))}
            {/* Red sweeping hand */}
            <g transform={`rotate(${handAngle} 45 54)`}>
              <line
                x1="45"
                y1="54"
                x2="45"
                y2="34"
                stroke="#EF4444"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
            </g>
            <circle cx="45" cy="54" r="4.5" fill="#EF4444" />
          </svg>
        </div>

        {/* Golden Capsule Progress Bar */}
        <div className="w-40 sm:w-64 h-8 sm:h-10 rounded-full bg-[#FEF3C7] border-4 border-[#0044CC] p-1 shadow-[0_5px_0_rgba(0,43,128,0.4)] overflow-hidden">
          <div
            className={`h-full rounded-full transition-[width] duration-75 ${
              progressPct > 25 ? 'bg-gradient-to-r from-amber-400 to-amber-500' : 'bg-rose-500'
            }`}
            style={{ width: `${Math.max(0, Math.min(100, (remainingSec / Math.max(durationSec, 1)) * 100 && progressPct))}%` }}
          />
        </div>

        {/* Comic yellow rays on right */}
        <div className="ml-1.5 flex flex-col gap-1" aria-hidden="true">
          <span className="block w-4 h-1.5 bg-amber-300 rounded-full -rotate-15" />
          <span className="block w-3 h-1.5 bg-amber-300 rounded-full rotate-12" />
        </div>
      </div>
    </div>
  );
}
