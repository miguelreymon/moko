import type { GameId } from '../../types/game';

export function MokoBrandLogo({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 380 155"
      className={className}
      role="img"
      aria-label="Moko — Juega, Salta, Diviértete"
    >
      <defs>
        <linearGradient id="mokoRed" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FF5A2E" />
          <stop offset="60%" stopColor="#F02D16" />
          <stop offset="100%" stopColor="#C81B0C" />
        </linearGradient>
        <linearGradient id="mokoGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFE94D" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <filter id="mokoDrop" x="-10%" y="-10%" width="125%" height="130%">
          <feDropShadow dx="0" dy="5" stdDeviation="3" floodColor="#0C4A6E" floodOpacity="0.35" />
        </filter>
      </defs>

      {/* Crown on M */}
      <g transform="translate(48, 8) rotate(-14)" filter="url(#mokoDrop)">
        <path
          d="M4,34 L0,8 L18,22 L32,0 L46,22 L64,8 L58,34 Z"
          fill="url(#mokoGold)"
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </g>

      {/* 3 Yellow rays on top right */}
      <g fill="#FDE047" stroke="#F59E0B" strokeWidth="1.5">
        <path d="M312,26 L336,10 L341,20 L316,32 Z" />
        <path d="M320,44 L350,40 L351,51 L320,52 Z" />
        <path d="M316,64 L344,76 L338,86 L312,71 Z" />
      </g>

      {/* Chunky white outer backing + MOKO letters */}
      <g filter="url(#mokoDrop)">
        {/* M */}
        <path
          d="M22,108 L26,44 C27,36 37,33 44,39 L64,62 L84,39 C91,33 101,36 102,44 L106,108 C106,115 99,119 91,119 C84,119 79,114 78,106 L76,74 L64,88 L52,74 L50,106 C49,114 44,119 36,119 C28,119 22,115 22,108 Z"
          fill="url(#mokoRed)"
          stroke="#FFFFFF"
          strokeWidth="6"
          strokeLinejoin="round"
        />

        {/* First O with cute eyes */}
        <circle cx="144" cy="82" r="35" fill="url(#mokoRed)" stroke="#FFFFFF" strokeWidth="6" />
        <ellipse cx="137" cy="83" rx="8" ry="10" fill="#FFFFFF" />
        <ellipse cx="153" cy="83" rx="8" ry="10" fill="#FFFFFF" />
        <circle cx="139" cy="84" r="4.5" fill="#0F172A" />
        <circle cx="155" cy="84" r="4.5" fill="#0F172A" />
        <circle cx="140.5" cy="81.5" r="1.6" fill="#FFFFFF" />
        <circle cx="156.5" cy="81.5" r="1.6" fill="#FFFFFF" />

        {/* K */}
        <path
          d="M185,42 C185,34 196,32 204,35 L208,65 L228,39 C234,32 246,35 247,45 C248,51 244,57 239,62 L222,79 L243,102 C249,109 245,120 234,120 C227,120 222,116 218,110 L206,94 L206,110 C206,117 199,121 192,121 C186,121 182,116 182,109 Z"
          fill="url(#mokoRed)"
          stroke="#FFFFFF"
          strokeWidth="6"
          strokeLinejoin="round"
        />

        {/* Second O with cute eyes */}
        <circle cx="282" cy="80" r="34" fill="url(#mokoRed)" stroke="#FFFFFF" strokeWidth="6" />
        <ellipse cx="275" cy="81" rx="8" ry="10" fill="#FFFFFF" />
        <ellipse cx="291" cy="81" rx="8" ry="10" fill="#FFFFFF" />
        <circle cx="277" cy="82" r="4.5" fill="#0F172A" />
        <circle cx="293" cy="82" r="4.5" fill="#0F172A" />
        <circle cx="278.5" cy="79.5" r="1.6" fill="#FFFFFF" />
        <circle cx="294.5" cy="79.5" r="1.6" fill="#FFFFFF" />
      </g>

      {/* Subtitle "JUEGA · SALTA · DIVIÉRTETE" */}
      <g transform="translate(168, 134)">
        <text
          x="0"
          y="0"
          textAnchor="middle"
          fill="#FFFFFF"
          stroke="#FFFFFF"
          strokeWidth="7"
          strokeLinejoin="round"
          fontFamily="Outfit, system-ui, sans-serif"
          fontWeight="900"
          fontSize="20"
          letterSpacing="0.5"
        >
          JUEGA · SALTA · DIVIÉRTETE
        </text>
        <text
          x="0"
          y="0"
          textAnchor="middle"
          fill="#0044CC"
          fontFamily="Outfit, system-ui, sans-serif"
          fontWeight="900"
          fontSize="20"
          letterSpacing="0.5"
        >
          JUEGA · SALTA · DIVIÉRTETE
        </text>
        <path
          d="M-112,8 Q0,15 114,7"
          fill="none"
          stroke="#FACC15"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}

export function MokoMascotsPeeking({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 135" className={className} aria-hidden="true">
      {/* Yellow speed marks above blue mascot */}
      <g fill="#FDE047" stroke="#F59E0B" strokeWidth="1.5">
        <path d="M188,26 L194,4 L205,7 L196,28 Z" />
        <path d="M204,31 L217,12 L226,18 L211,35 Z" />
      </g>

      {/* Blue Spiky Mascot (left) */}
      <g transform="translate(115, 76)">
        {/* Back spikes */}
        <path
          d="M-60,16 L-82,-12 L-50,-14 L-66,-44 L-32,-32 L-24,-68 L0,-44 L22,-66 L26,-34 L56,-42 L42,-12 L68,2 L44,24 Z"
          fill="#004CE6"
        />
        <circle cx="-4" cy="4" r="48" fill="#1166FF" />
        {/* Highlight */}
        <ellipse cx="-18" cy="-22" rx="18" ry="10" fill="#4D94FF" opacity="0.45" />
        {/* Eyes */}
        <ellipse cx="-17" cy="-4" rx="12" ry="14" fill="#FFFFFF" />
        <ellipse cx="14" cy="-4" rx="12" ry="14" fill="#FFFFFF" />
        <circle cx="-15" cy="-3" r="7" fill="#0F172A" />
        <circle cx="15" cy="-3" r="7" fill="#0F172A" />
        <circle cx="-17" cy="-7" r="2.6" fill="#FFFFFF" />
        <circle cx="13" cy="-7" r="2.6" fill="#FFFFFF" />
        {/* Happy open mouth */}
        <path d="M-12,18 Q0,38 12,18 Z" fill="#0F172A" />
        <path d="M-7,24 Q0,34 7,24 Q0,20 -7,24 Z" fill="#FB7185" />
        {/* Little paws gripping rim */}
        <ellipse cx="-58" cy="48" rx="16" ry="11" fill="#1166FF" stroke="#0038A8" strokeWidth="2" />
        <ellipse cx="42" cy="48" rx="16" ry="11" fill="#1166FF" stroke="#0038A8" strokeWidth="2" />
      </g>

      {/* Red Cloud Mascot (right) */}
      <g transform="translate(248, 80)">
        <circle cx="-36" cy="8" r="22" fill="#FF3B24" />
        <circle cx="36" cy="8" r="22" fill="#FF3B24" />
        <circle cx="-26" cy="-22" r="24" fill="#FF3B24" />
        <circle cx="26" cy="-22" r="24" fill="#FF3B24" />
        <circle cx="0" cy="-34" r="26" fill="#FF3B24" />
        <circle cx="0" cy="2" r="42" fill="#FF4B33" />
        {/* Highlight */}
        <ellipse cx="-12" cy="-26" rx="16" ry="9" fill="#FF7B6B" opacity="0.45" />
        {/* Eyes */}
        <ellipse cx="-14" cy="-4" rx="11.5" ry="13.5" fill="#FFFFFF" />
        <ellipse cx="15" cy="-4" rx="11.5" ry="13.5" fill="#FFFFFF" />
        <circle cx="-12" cy="-3" r="6.8" fill="#0F172A" />
        <circle cx="16" cy="-3" r="6.8" fill="#0F172A" />
        <circle cx="-14" cy="-7" r="2.4" fill="#FFFFFF" />
        <circle cx="14" cy="-7" r="2.4" fill="#FFFFFF" />
        {/* Surprised cute mouth */}
        <path d="M-11,22 Q0,8 11,22 Q0,27 -11,22 Z" fill="#0F172A" />
        {/* Little paws gripping rim */}
        <ellipse cx="-42" cy="44" rx="15" ry="10.5" fill="#FF3B24" stroke="#B91C1C" strokeWidth="2" />
        <ellipse cx="42" cy="44" rx="15" ry="10.5" fill="#FF3B24" stroke="#B91C1C" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function MokoCardIllustration({ gameId }: { gameId: GameId }) {
  if (gameId === 'speed-run-3d') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="srSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#BAE6FD" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#srSky)" />
        {/* Clouds */}
        <circle cx="52" cy="42" r="24" fill="#FFFFFF" opacity="0.8" />
        <circle cx="76" cy="46" r="18" fill="#FFFFFF" opacity="0.8" />
        <circle cx="270" cy="40" r="22" fill="#FFFFFF" opacity="0.7" />
        {/* Floating islands */}
        <rect x="24" y="106" width="84" height="32" rx="8" fill="#D97706" />
        <rect x="20" y="98" width="92" height="14" rx="6" fill="#65A30D" />
        <rect x="196" y="108" width="106" height="44" rx="10" fill="#D97706" />
        <rect x="190" y="98" width="118" height="16" rx="7" fill="#84CC16" />
        <rect x="70" y="138" width="180" height="42" rx="10" fill="#B45309" />
        <rect x="64" y="128" width="192" height="16" rx="7" fill="#84CC16" />
        {/* Gold coins */}
        <g>
          <circle cx="222" cy="54" r="16" fill="#FACC15" stroke="#FEF08A" strokeWidth="3" />
          <text x="222" y="60" textAnchor="middle" fill="#B45309" fontSize="16" fontWeight="900">★</text>
          <circle cx="268" cy="42" r="14" fill="#FACC15" stroke="#FEF08A" strokeWidth="3" />
          <text x="268" y="47" textAnchor="middle" fill="#B45309" fontSize="14" fontWeight="900">★</text>
        </g>
        {/* Running Blue Spiky Mascot */}
        <g transform="translate(132, 82)">
          <path d="M-28,6 L-40,-8 L-22,-12 L-30,-30 L-10,-22 L-4,-42 L10,-26 L26,-34 L22,-14 L38,-6 L22,12 Z" fill="#004CE6" />
          <circle cx="0" cy="0" r="28" fill="#1166FF" />
          <ellipse cx="-8" cy="-4" rx="7" ry="8.5" fill="#FFFFFF" />
          <ellipse cx="9" cy="-4" rx="7" ry="8.5" fill="#FFFFFF" />
          <circle cx="-7" cy="-3" r="4" fill="#0F172A" />
          <circle cx="10" cy="-3" r="4" fill="#0F172A" />
          <path d="M-7,10 Q0,20 7,10 Z" fill="#0F172A" />
          <ellipse cx="-14" cy="28" rx="9" ry="7" fill="#004CE6" />
          <ellipse cx="15" cy="24" rx="9" ry="7" fill="#1166FF" />
        </g>
      </svg>
    );
  }

  if (gameId === 'circus-run-3d') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <rect width="320" height="180" fill="#FEF3C7" />
        {/* Big Top red & cream vertical tent stripes */}
        <rect x="0" y="0" width="40" height="180" fill="#EF4444" />
        <rect x="80" y="0" width="40" height="180" fill="#EF4444" />
        <rect x="160" y="0" width="40" height="180" fill="#EF4444" />
        <rect x="240" y="0" width="40" height="180" fill="#EF4444" />
        {/* Sawdust runway */}
        <polygon points="56,180 120,102 200,102 264,180" fill="#FDE68A" stroke="#DC2626" strokeWidth="4" />
        {/* Giant Smiling Clown looming in front! */}
        <g transform="translate(160, 74)">
          <circle cx="-26" cy="-4" r="14" fill="#F97316" />
          <circle cx="26" cy="-4" r="14" fill="#F97316" />
          <circle cx="0" cy="0" r="24" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2.5" />
          <polygon points="-16,-18 16,-18 2,-48" fill="#9333EA" stroke="#0F172A" strokeWidth="2" />
          <circle cx="2" cy="-50" r="6" fill="#FACC15" />
          <circle cx="-9" cy="-4" r="4" fill="#0F172A" />
          <circle cx="9" cy="-4" r="4" fill="#0F172A" />
          <circle cx="0" cy="3" r="7" fill="#EF4444" />
          <path d="M-11,12 Q0,21 11,12" fill="none" stroke="#EF4444" strokeWidth="3.5" strokeLinecap="round" />
        </g>
        {/* Flying Circus Ball */}
        <circle cx="212" cy="140" r="18" fill="#FACC15" stroke="#EF4444" strokeWidth="4" />
        {/* Label */}
        <rect x="12" y="12" width="102" height="22" rx="6" fill="#FACC15" stroke="#0F172A" strokeWidth="2" />
        <text x="63" y="27" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="900">
          CIRCO · 180°
        </text>
      </svg>
    );
  }

  if (gameId === 'circus-bizarre-3d') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="bizarreBg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#160D2B" />
            <stop offset="65%" stopColor="#3B0764" />
            <stop offset="100%" stopColor="#581C87" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#bizarreBg)" />
        {/* Glowing Bizarre Transition Arches */}
        <path d="M36,165 A124,124 0 0,1 284,165" fill="none" stroke="#A855F7" strokeWidth="10" />
        <path d="M72,155 A88,88 0 0,1 248,155" fill="none" stroke="#FACC15" strokeWidth="6" strokeDasharray="8 10" />
        {/* 3-Lane Velvet Carpet */}
        <polygon points="56,180 124,96 196,96 264,180" fill="#7E1037" stroke="#FACC15" strokeWidth="4" />
        <line x1="146" y1="96" x2="122" y2="180" stroke="#FDE047" strokeWidth="3" strokeDasharray="8 6" />
        <line x1="174" y1="96" x2="198" y2="180" stroke="#FDE047" strokeWidth="3" strokeDasharray="8 6" />
        {/* Blinking Marquee Bulbs */}
        <circle cx="48" cy="128" r="5" fill="#FDE047" />
        <circle cx="72" cy="82" r="5" fill="#F472B6" />
        <circle cx="114" cy="52" r="5" fill="#22D3EE" />
        <circle cx="206" cy="52" r="5" fill="#22D3EE" />
        <circle cx="248" cy="82" r="5" fill="#F472B6" />
        <circle cx="272" cy="128" r="5" fill="#FDE047" />
        {/* Pomni Jester Silhouette */}
        <g transform="translate(160, 74)">
          <path d="M-24,-10 L-8,-32 L0,-16 L8,-32 L24,-10 Z" fill="#EF4444" stroke="#FACC15" strokeWidth="2" />
          <circle cx="0" cy="0" r="17" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2" />
          <circle cx="-6" cy="-2" r="3" fill="#2563EB" />
          <circle cx="6" cy="-2" r="3" fill="#EF4444" />
          <path d="M-6,7 Q0,13 6,7" fill="none" stroke="#EF4444" strokeWidth="2.5" strokeLinecap="round" />
        </g>
        <rect x="12" y="12" width="124" height="22" rx="6" fill="#C026D3" stroke="#FACC15" strokeWidth="2" />
        <text x="74" y="27" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="900">
          CIRCO BIZARRO 3D
        </text>
      </svg>
    );
  }

  if (gameId === 'action-fit-city') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="afCityDusk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0F172A" />
            <stop offset="60%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#afCityDusk)" />
        {/* Urban skyline */}
        <rect x="8" y="28" width="52" height="122" rx="3" fill="#0F172A" />
        <rect x="64" y="48" width="44" height="102" rx="3" fill="#1E293B" />
        <rect x="214" y="24" width="54" height="126" rx="3" fill="#0F172A" />
        <rect x="272" y="42" width="42" height="108" rx="3" fill="#1E293B" />
        {/* Lit Ambush Window */}
        <rect x="226" y="48" width="30" height="24" rx="2" fill="#FDE047" />
        <circle cx="241" cy="59" r="6" fill="#0F172A" />
        {/* Tracer streaks to road */}
        <line x1="234" y1="64" x2="146" y2="152" stroke="#FACC15" strokeWidth="3" strokeDasharray="8 6" />
        <line x1="238" y1="66" x2="178" y2="158" stroke="#F59E0B" strokeWidth="2.5" strokeDasharray="6 6" />
        {/* Road perspective */}
        <polygon points="74,180 128,104 192,104 246,180" fill="#1E293B" />
        <line x1="160" y1="108" x2="160" y2="176" stroke="#F59E0B" strokeWidth="3.5" strokeDasharray="10 8" />
        {/* Assault drone silhouette */}
        <ellipse cx="160" cy="64" rx="26" ry="11" fill="#0F172A" stroke="#06B6D4" strokeWidth="2.5" />
        <circle cx="160" cy="64" r="5" fill="#EF4444" />
        <line x1="88" y1="92" x2="232" y2="92" stroke="#EF4444" strokeWidth="3.5" opacity="0.9" />
        {/* Tactical HUD label */}
        <rect x="12" y="12" width="96" height="22" rx="6" fill="#F59E0B" />
        <text x="60" y="27" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="900">
          HIIT · 1ª PERS
        </text>
      </svg>
    );
  }

  if (gameId === 'wild-west-run-3d') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="westSkyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D97706" />
            <stop offset="55%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#FDE68A" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#westSkyGrad)" />
        {/* Desert sun */}
        <circle cx="160" cy="64" r="28" fill="#FEF3C7" opacity="0.9" />
        {/* Sandstone mesas */}
        <path d="M0,115 L36,78 L78,78 L98,115 Z" fill="#9A3412" />
        <path d="M222,115 L246,72 L292,72 L320,115 Z" fill="#9A3412" />
        {/* Desert floor */}
        <rect x="0" y="108" width="320" height="72" fill="#D99B52" />
        {/* Straight dusty 3-lane road */}
        <polygon points="74,180 132,104 188,104 246,180" fill="#B47238" />
        {/* Saloon silhouette left */}
        <rect x="16" y="64" width="54" height="58" rx="3" fill="#7C2D12" />
        <rect x="12" y="54" width="62" height="14" rx="2" fill="#451A03" />
        <text x="43" y="64" textAnchor="middle" fill="#FACC15" fontSize="8" fontWeight="900">SALOON</text>
        {/* Saguaro cactus right */}
        <rect x="266" y="76" width="12" height="46" rx="6" fill="#15803D" />
        <rect x="254" y="88" width="14" height="8" rx="4" fill="#15803D" />
        <rect x="254" y="78" width="8" height="16" rx="4" fill="#15803D" />
        <rect x="276" y="92" width="14" height="8" rx="4" fill="#15803D" />
        <rect x="282" y="82" width="8" height="16" rx="4" fill="#15803D" />
        {/* TNT barrel */}
        <rect x="188" y="128" width="24" height="28" rx="4" fill="#DC2626" />
        <rect x="188" y="137" width="24" height="10" fill="#FACC15" />
        <text x="200" y="145" textAnchor="middle" fill="#111827" fontSize="8" fontWeight="900">TNT</text>
        {/* Running Blue Moko with Cowboy Hat */}
        <g transform="translate(132, 126)">
          <circle cx="0" cy="0" r="22" fill="#1166FF" />
          <ellipse cx="-6" cy="-2" rx="5.5" ry="6.5" fill="#FFFFFF" />
          <ellipse cx="7" cy="-2" rx="5.5" ry="6.5" fill="#FFFFFF" />
          <circle cx="-5" cy="-1" r="3" fill="#0F172A" />
          <circle cx="8" cy="-1" r="3" fill="#0F172A" />
          <ellipse cx="0" cy="-20" rx="26" ry="5.5" fill="#78350F" />
          <rect x="-13" y="-33" width="26" height="14" rx="5" fill="#92400E" />
          <rect x="-13" y="-23" width="26" height="4" fill="#FACC15" />
        </g>
        <rect x="12" y="12" width="88" height="22" rx="11" fill="#451A03" />
        <text x="56" y="27" textAnchor="middle" fill="#FACC15" fontSize="10" fontWeight="900">OESTE 1 MIN</text>
      </svg>
    );
  }

  if (gameId === 'speed-run-ciudad') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="srcCitySky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284C7" />
            <stop offset="100%" stopColor="#BAE6FD" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#srcCitySky)" />
        {/* Skyline silhouettes */}
        <rect x="14" y="34" width="44" height="110" rx="4" fill="#1E3A8A" />
        <rect x="64" y="54" width="38" height="90" rx="4" fill="#2563EB" />
        <rect x="220" y="42" width="42" height="102" rx="4" fill="#1D4ED8" />
        <rect x="268" y="26" width="40" height="118" rx="4" fill="#1E40AF" />
        {/* Road perspective */}
        <polygon points="78,180 128,96 192,96 242,180" fill="#334155" />
        <line x1="160" y1="102" x2="160" y2="174" stroke="#FACC15" strokeWidth="4" strokeDasharray="10 8" />
        {/* Parked red car */}
        <rect x="190" y="122" width="34" height="20" rx="5" fill="#EF4444" />
        <rect x="195" y="114" width="24" height="10" rx="3" fill="#FCA5A5" />
        {/* Running Blue Spiky Mascot */}
        <g transform="translate(132, 114)">
          <circle cx="0" cy="0" r="24" fill="#1166FF" />
          <ellipse cx="-7" cy="-3" rx="6" ry="7" fill="#FFFFFF" />
          <ellipse cx="8" cy="-3" rx="6" ry="7" fill="#FFFFFF" />
          <circle cx="-6" cy="-2" r="3.5" fill="#0F172A" />
          <circle cx="9" cy="-2" r="3.5" fill="#0F172A" />
          <path d="M-6,9 Q0,17 6,9 Z" fill="#0F172A" />
        </g>
        <rect x="12" y="12" width="76" height="22" rx="11" fill="#FACC15" />
        <text x="50" y="27" textAnchor="middle" fill="#0F172A" fontSize="11" fontWeight="900">30s MVP</text>
      </svg>
    );
  }

  if (gameId === 'fruit-catcher') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="cfSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="70%" stopColor="#BAE6FD" />
            <stop offset="100%" stopColor="#A3E635" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#cfSky)" />
        <ellipse cx="160" cy="170" rx="185" ry="42" fill="#65A30D" />
        <circle cx="24" cy="28" r="36" fill="#22C55E" />
        <circle cx="296" cy="28" r="38" fill="#16A34A" />
        {/* Falling fruits */}
        <circle cx="62" cy="46" r="14" fill="#EF4444" />
        <ellipse cx="67" cy="31" rx="6" ry="3" fill="#16A34A" />
        <circle cx="52" cy="96" r="14" fill="#F97316" />
        <path d="M126,28 Q144,18 152,36" stroke="#FACC15" strokeWidth="9" strokeLinecap="round" fill="none" />
        <path d="M104,54 Q118,46 125,62" stroke="#FACC15" strokeWidth="8" strokeLinecap="round" fill="none" />
        {/* Red Cloud Mascot holding basket */}
        <g transform="translate(185, 86)">
          <circle cx="-22" cy="4" r="16" fill="#FF3B24" />
          <circle cx="22" cy="4" r="16" fill="#FF3B24" />
          <circle cx="-15" cy="-18" r="17" fill="#FF3B24" />
          <circle cx="15" cy="-18" r="17" fill="#FF3B24" />
          <circle cx="0" cy="-24" r="18" fill="#FF3B24" />
          <circle cx="0" cy="2" r="28" fill="#FF4B33" />
          <ellipse cx="-9" cy="-4" rx="7" ry="8" fill="#FFFFFF" />
          <ellipse cx="9" cy="-4" rx="7" ry="8" fill="#FFFFFF" />
          <circle cx="-8" cy="-3" r="4" fill="#0F172A" />
          <circle cx="10" cy="-3" r="4" fill="#0F172A" />
          <path d="M-6,12 Q0,18 6,12 Z" fill="#0F172A" />
          {/* Basket */}
          <path d="M-36,16 L16,16 L8,44 L-28,44 Z" fill="#D97706" stroke="#92400E" strokeWidth="2" />
          <rect x="-38" y="11" width="56" height="7" rx="3" fill="#F59E0B" />
          <circle cx="-20" cy="10" r="8" fill="#EF4444" />
          <circle cx="-4" cy="9" r="8" fill="#22C55E" />
          <circle cx="8" cy="11" r="7" fill="#F97316" />
        </g>
      </svg>
    );
  }

  if (gameId === 'super-goalkeeper') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <rect width="320" height="180" fill="#7DD3FC" />
        <rect x="0" y="106" width="320" height="74" fill="#22C55E" />
        {/* Soccer goal */}
        <rect x="34" y="28" width="252" height="94" fill="rgba(255,255,255,0.25)" />
        <path d="M34,122 L34,28 L286,28 L286,122" fill="none" stroke="#FFFFFF" strokeWidth="8" strokeLinejoin="round" />
        {/* Blue Spiky Goalie */}
        <g transform="translate(174, 88)">
          <path d="M-28,6 L-40,-8 L-22,-12 L-30,-30 L-10,-22 L-4,-42 L10,-26 L26,-34 L22,-14 L38,-6 L22,12 Z" fill="#004CE6" />
          <circle cx="0" cy="0" r="28" fill="#1166FF" />
          <ellipse cx="-8" cy="-4" rx="7" ry="8.5" fill="#FFFFFF" />
          <ellipse cx="9" cy="-4" rx="7" ry="8.5" fill="#FFFFFF" />
          <circle cx="-7" cy="-3" r="4" fill="#0F172A" />
          <circle cx="10" cy="-3" r="4" fill="#0F172A" />
          <path d="M-8,10 Q0,20 8,10 Z" fill="#0F172A" />
          <circle cx="-38" cy="-6" r="10" fill="#FACC15" />
          <circle cx="38" cy="-6" r="10" fill="#FACC15" />
        </g>
        {/* Soccer ball */}
        <g transform="translate(82, 102)">
          <circle cx="0" cy="0" r="24" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2" />
          <circle cx="0" cy="0" r="8" fill="#0F172A" />
          <circle cx="-13" cy="-9" r="5" fill="#0F172A" />
          <circle cx="13" cy="-8" r="5" fill="#0F172A" />
          <circle cx="0" cy="14" r="5" fill="#0F172A" />
        </g>
      </svg>
    );
  }

  if (gameId === 'dont-get-caught') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <rect width="320" height="180" fill="#38BDF8" />
        <rect x="0" y="114" width="320" height="66" fill="#65A30D" />
        <path d="M22,180 L90,114 L230,114 L298,180 Z" fill="#A8A29E" />
        {/* Floating island background */}
        <rect x="220" y="44" width="66" height="24" rx="6" fill="#B45309" />
        <rect x="216" y="38" width="74" height="10" rx="5" fill="#84CC16" />
        {/* Giant rolling boulder */}
        <g transform="translate(68, 92)">
          <circle cx="0" cy="0" r="40" fill="#57534E" />
          <circle cx="-12" cy="-12" r="15" fill="#78716C" />
          <circle cx="14" cy="10" r="11" fill="#44403C" />
        </g>
        {/* Red Cloud mascot sprinting */}
        <g transform="translate(178, 94)">
          <circle cx="-20" cy="4" r="15" fill="#FF3B24" />
          <circle cx="20" cy="4" r="15" fill="#FF3B24" />
          <circle cx="-14" cy="-16" r="16" fill="#FF3B24" />
          <circle cx="14" cy="-16" r="16" fill="#FF3B24" />
          <circle cx="0" cy="-22" r="17" fill="#FF3B24" />
          <circle cx="0" cy="2" r="26" fill="#FF4B33" />
          <ellipse cx="-8" cy="-4" rx="6.5" ry="8" fill="#FFFFFF" />
          <ellipse cx="8" cy="-4" rx="6.5" ry="8" fill="#FFFFFF" />
          <circle cx="-7" cy="-3" r="3.8" fill="#0F172A" />
          <circle cx="9" cy="-3" r="3.8" fill="#0F172A" />
          <ellipse cx="0" cy="11" rx="6" ry="4" fill="#0F172A" />
        </g>
      </svg>
    );
  }

  if (gameId === 'moko-dance') {
    return (
      <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
        <defs>
          <linearGradient id="mdStage" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6D28D9" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>
        <rect width="320" height="180" fill="url(#mdStage)" />
        {/* Spotlights */}
        <polygon points="80,0 160,150 40,150" fill="#38BDF8" opacity="0.25" />
        <polygon points="240,0 280,150 160,150" fill="#FACC15" opacity="0.22" />
        <ellipse cx="160" cy="148" rx="140" ry="26" fill="#A855F7" opacity="0.65" />
        {/* Musical notes */}
        <text x="48" y="66" fill="#FDE047" fontSize="30" fontWeight="900">♪</text>
        <text x="252" y="54" fill="#38BDF8" fontSize="28" fontWeight="900">♫</text>
        <text x="272" y="102" fill="#FDE047" fontSize="24" fontWeight="900">♪</text>
        {/* Dancing Blue Spiky Mascot */}
        <g transform="translate(160, 88)">
          <path d="M-28,6 L-40,-8 L-22,-12 L-30,-30 L-10,-22 L-4,-42 L10,-26 L26,-34 L22,-14 L38,-6 L22,12 Z" fill="#004CE6" />
          <circle cx="0" cy="0" r="28" fill="#1166FF" />
          <ellipse cx="-8" cy="-4" rx="7" ry="8.5" fill="#FFFFFF" />
          <ellipse cx="9" cy="-4" rx="7" ry="8.5" fill="#FFFFFF" />
          <circle cx="-7" cy="-3" r="4" fill="#0F172A" />
          <circle cx="10" cy="-3" r="4" fill="#0F172A" />
          <path d="M-8,10 Q0,20 8,10 Z" fill="#0F172A" />
        </g>
      </svg>
    );
  }

  // Tournaments card
  return (
    <svg viewBox="0 0 320 180" className="w-full h-full object-cover" aria-hidden="true">
      <defs>
        <radialGradient id="trSun" cx="50%" cy="50%" r="60%">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="100%" stopColor="#F59E0B" />
        </radialGradient>
      </defs>
      <rect width="320" height="180" fill="url(#trSun)" />
      {/* Checkered flags */}
      <g transform="translate(66, 70) rotate(-20)">
        <rect x="-4" y="-36" width="6" height="84" rx="3" fill="#FFFFFF" />
        <rect x="2" y="-34" width="52" height="36" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2" />
        <rect x="2" y="-34" width="13" height="12" fill="#0F172A" />
        <rect x="28" y="-34" width="13" height="12" fill="#0F172A" />
        <rect x="15" y="-22" width="13" height="12" fill="#0F172A" />
        <rect x="41" y="-22" width="13" height="12" fill="#0F172A" />
        <rect x="2" y="-10" width="13" height="12" fill="#0F172A" />
        <rect x="28" y="-10" width="13" height="12" fill="#0F172A" />
      </g>
      <g transform="translate(254, 70) rotate(20) scale(-1, 1)">
        <rect x="-4" y="-36" width="6" height="84" rx="3" fill="#FFFFFF" />
        <rect x="2" y="-34" width="52" height="36" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2" />
        <rect x="2" y="-34" width="13" height="12" fill="#0F172A" />
        <rect x="28" y="-34" width="13" height="12" fill="#0F172A" />
        <rect x="15" y="-22" width="13" height="12" fill="#0F172A" />
        <rect x="41" y="-22" width="13" height="12" fill="#0F172A" />
        <rect x="2" y="-10" width="13" height="12" fill="#0F172A" />
        <rect x="28" y="-10" width="13" height="12" fill="#0F172A" />
      </g>
      {/* Golden Trophy */}
      <g transform="translate(160, 74)">
        <path d="M-36,-40 L36,-40 L28,6 Q0,26 -28,6 Z" fill="#FACC15" stroke="#B45309" strokeWidth="3" />
        <path d="M-36,-32 Q-54,-32 -52,-12 Q-50,4 -30,2" fill="none" stroke="#FDE047" strokeWidth="7" />
        <path d="M36,-32 Q54,-32 52,-12 Q50,4 30,2" fill="none" stroke="#FDE047" strokeWidth="7" />
        <rect x="-9" y="14" width="18" height="22" fill="#EAB308" />
        <rect x="-28" y="34" width="56" height="14" rx="5" fill="#B45309" />
        <text x="0" y="-8" textAnchor="middle" fill="#FEF08A" fontSize="28" fontWeight="900">★</text>
      </g>
    </svg>
  );
}
