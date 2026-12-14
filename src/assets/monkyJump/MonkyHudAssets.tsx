import {
  getMonkeyProfile,
  MonkeyHeadIcon,
  type MonkeyVariantId,
} from './MonkeyCharacters';

export function MonkyplayBrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2 select-none" aria-label="Monkyplay">
      <svg
        viewBox="0 0 130 92"
        className={compact ? 'w-12 h-8' : 'w-16 h-11'}
        aria-hidden="true"
      >
        {/* Tiny Yellow Crown */}
        <g transform="translate(24, 24) rotate(-18)">
          <path
            d="M -14 10 L -16 -8 L -6 1 L 0 -10 L 6 1 L 16 -8 L 14 10 Z"
            fill="none"
            stroke="#FFD21F"
            strokeWidth="5"
            strokeLinejoin="round"
          />
        </g>
        {/* Burst lines on right */}
        <line x1="100" y1="22" x2="112" y2="10" stroke="#18181B" strokeWidth="4.5" strokeLinecap="round" />
        <line x1="104" y1="35" x2="120" y2="30" stroke="#18181B" strokeWidth="4.5" strokeLinecap="round" />
        {/* Peeking Monkey Head */}
        <circle cx="42" cy="48" r="13" fill="#18181B" />
        <circle cx="42" cy="48" r="6" fill="#FFFDF6" />
        <circle cx="88" cy="48" r="13" fill="#18181B" />
        <circle cx="88" cy="48" r="6" fill="#FFFDF6" />
        <ellipse cx="65" cy="48" rx="25" ry="22" fill="#18181B" />
        <path d="M 62 24 Q 68 13 76 22" fill="none" stroke="#18181B" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="57" cy="47" r="9.5" fill="#FFFDF6" />
        <circle cx="73" cy="47" r="9.5" fill="#FFFDF6" />
        <circle cx="57" cy="48" r="4" fill="#18181B" />
        <path d="M 68 48 Q 74 42 80 48" fill="none" stroke="#18181B" strokeWidth="3.5" strokeLinecap="round" />
        {/* Gripping Paws */}
        <rect x="34" y="61" width="18" height="12" rx="6" fill="#FFFDF6" stroke="#18181B" strokeWidth="3.5" />
        <rect x="78" y="61" width="18" height="12" rx="6" fill="#FFFDF6" stroke="#18181B" strokeWidth="3.5" />
      </svg>

      <div className="leading-none">
        <div
          className={`font-display font-extrabold tracking-tight text-[#18181B] ${
            compact ? 'text-lg' : 'text-2xl'
          }`}
        >
          monkyplay
        </div>
        <div className="h-1 w-full rounded-full bg-[#FFD21F] mt-0.5" />
      </div>
    </div>
  );
}

export function MonkyScoreSticker({
  player,
  variant,
  jumps,
}: {
  player: 1 | 2;
  variant: MonkeyVariantId;
  jumps: number;
}) {
  const isP1 = player === 1;
  const profile = getMonkeyProfile(variant);

  return (
    <div
      className={`relative bg-[#FFFDF6] border-4 border-[#18181B] rounded-3xl px-3.5 py-2 sm:px-5 sm:py-2.5 shadow-[0_6px_0_#18181B] flex items-center gap-2.5 sm:gap-3.5 ${
        isP1 ? 'flex-row' : 'flex-row-reverse'
      }`}
    >
      {/* Signature Yellow/Lilac Burst Rays */}
      <div
        className={`pointer-events-none absolute -top-3 ${
          isP1 ? '-left-3' : '-right-3'
        } flex gap-1`}
        aria-hidden="true"
      >
        <span
          className="block w-1.5 h-4 rounded-full -rotate-12"
          style={{ backgroundColor: profile.badgeColor }}
        />
        <span className="block w-1.5 h-3.5 bg-[#18181B] rounded-full rotate-12" />
      </div>

      <div
        className="rounded-2xl p-1 border-2 border-[#18181B]"
        style={{ backgroundColor: profile.badgeColor }}
      >
        <MonkeyHeadIcon variant={variant} className="w-11 h-9 sm:w-14 sm:h-11" />
      </div>

      <div className="text-center min-w-[66px]">
        <div className="font-display text-[11px] sm:text-xs font-extrabold tracking-wide text-[#18181B] truncate max-w-[96px]">
          {profile.name}
        </div>
        <div
          className="font-display font-mono tabular-nums text-3xl sm:text-5xl font-extrabold leading-none"
          style={{ color: profile.accentHex }}
        >
          {jumps}
        </div>
      </div>
    </div>
  );
}

export function MonkyStopwatchBar({
  remainingSec,
  progressPct,
}: {
  remainingSec: number;
  progressPct: number;
}) {
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const fraction = Math.max(0, Math.min(1, progressPct / 100));
  const handAngle = (1 - fraction) * 360;

  return (
    <div className="relative flex flex-col items-center">
      <div className="relative z-20 -mb-2.5 px-3 py-0.5 rounded-xl bg-[#18181B] text-[#FFD21F] font-display font-mono tabular-nums text-xl sm:text-2xl font-extrabold tracking-wider shadow-md">
        {formatted}
      </div>

      <div className="flex items-center">
        {/* Sunny Yellow Cartoon Stopwatch */}
        <div className="relative z-10 -mr-4 w-14 h-14 sm:w-18 sm:h-18 shrink-0">
          <svg viewBox="0 0 90 96" className="w-full h-full" aria-hidden="true">
            <rect x="37" y="4" width="16" height="9" rx="3" fill="#18181B" />
            <rect x="41" y="11" width="8" height="6" fill="#18181B" />
            <circle cx="45" cy="54" r="34" fill="#FFD21F" stroke="#18181B" strokeWidth="5" />
            <circle cx="45" cy="54" r="24" fill="#FFFDF6" stroke="#18181B" strokeWidth="3" />
            <g transform={`rotate(${handAngle} 45 54)`}>
              <line
                x1="45"
                y1="54"
                x2="45"
                y2="35"
                stroke="#EF4444"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
            </g>
            <circle cx="45" cy="54" r="4.5" fill="#18181B" />
          </svg>
        </div>

        {/* Brand Ink Capsule Progress Bar */}
        <div className="w-36 sm:w-60 h-8 sm:h-9 rounded-full bg-[#FFFDF6] border-4 border-[#18181B] p-1 shadow-[0_5px_0_#18181B] overflow-hidden">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${Math.max(0, Math.min(100, progressPct))}%`,
              backgroundColor: progressPct > 25 ? '#FFD21F' : '#FF6B6B',
            }}
          />
        </div>
      </div>
    </div>
  );
}
