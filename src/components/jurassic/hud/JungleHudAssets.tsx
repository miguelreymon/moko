import { useId, type CSSProperties, type ReactNode } from 'react';

/**
 * Assets de HUD "Jungla / Templo" para Huida Jurásica.
 * Todo es vectorial (SVG + CSS): nítido en cualquier resolución de TV o móvil,
 * sin peticiones de red y sin coste en el canvas WebGL.
 *
 * Para sustituir cualquiera por un PNG/WebP propio basta con cambiar el
 * componente correspondiente manteniendo las mismas props.
 */

// ---------------------------------------------------------------------------
// Placa de madera tallada
// ---------------------------------------------------------------------------

/** Veta horizontal de madera generada una sola vez (se cachea como imagen). */
const WOOD_GRAIN_URI =
  "url(\"data:image/svg+xml;utf8," +
  "<svg xmlns='http://www.w3.org/2000/svg' width='220' height='90'>" +
  "<filter id='g' x='0' y='0' width='100%25' height='100%25'>" +
  "<feTurbulence type='fractalNoise' baseFrequency='0.012 0.55' numOctaves='3' seed='7'/>" +
  "<feColorMatrix values='0 0 0 0 0.16  0 0 0 0 0.07  0 0 0 0 0.01  0 0 0 0.9 -0.28'/>" +
  "</filter><rect width='100%25' height='100%25' filter='url(%23g)'/></svg>\")";

export type WoodTone = 'wood' | 'dark' | 'red';

const TONES: Record<WoodTone, { top: string; mid: string; bot: string; edge: string; deep: string }> = {
  wood: { top: '#d9822b', mid: '#a9581a', bot: '#7c3d12', edge: '#3b1a07', deep: '#241004' },
  dark: { top: '#8a4a1c', mid: '#63330f', bot: '#42200a', edge: '#241004', deep: '#150a02' },
  red: { top: '#ef4b2d', mid: '#c2271a', bot: '#8d1410', edge: '#3d0a07', deep: '#230504' },
};

export function WoodPlate({
  children,
  className = '',
  style,
  tone = 'wood',
  nails = true,
}: {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  tone?: WoodTone;
  nails?: boolean;
}) {
  const t = TONES[tone];
  const plateStyle: CSSProperties = {
    backgroundImage: [
      WOOD_GRAIN_URI,
      // luz suave de arriba
      'linear-gradient(180deg, rgba(255,235,190,0.38) 0%, rgba(255,235,190,0) 42%)',
      `linear-gradient(180deg, ${t.top} 0%, ${t.mid} 52%, ${t.bot} 100%)`,
    ].join(','),
    backgroundSize: '220px 90px, 100% 100%, 100% 100%',
    border: `3px solid ${t.edge}`,
    borderRadius: 16,
    boxShadow: [
      `inset 0 2px 0 rgba(255,225,170,0.55)`, // bisel claro superior
      `inset 0 -3px 0 rgba(0,0,0,0.32)`, // sombra inferior interna
      `inset 0 0 0 2px ${t.deep}55`,
      `0 5px 0 ${t.deep}`, // grosor de la placa
      `0 9px 14px rgba(0,0,0,0.38)`, // sombra proyectada
    ].join(','),
    ...style,
  };
  return (
    <div className={`relative ${className}`} style={plateStyle}>
      {nails && (
        <>
          <Nail pos="left-1.5 top-1.5" />
          <Nail pos="right-1.5 top-1.5" />
          <Nail pos="left-1.5 bottom-1.5" />
          <Nail pos="right-1.5 bottom-1.5" />
        </>
      )}
      {children}
    </div>
  );
}

function Nail({ pos }: { pos: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute ${pos} h-[5px] w-[5px] rounded-full`}
      style={{
        background: 'radial-gradient(circle at 35% 30%, #fde7b0 0%, #b9822f 55%, #5a3510 100%)',
        boxShadow: '0 1px 0 rgba(0,0,0,0.5)',
      }}
    />
  );
}

/** Texto con trazo oscuro tipo cartoon (legible sobre cualquier fondo). */
export const HUD_TEXT_STROKE: CSSProperties = {
  WebkitTextStroke: '2px #2b1204',
  paintOrder: 'stroke fill',
  textShadow: '0 3px 0 #2b1204',
};

// ---------------------------------------------------------------------------
// Iconos
// ---------------------------------------------------------------------------

function useSvgId(prefix: string): string {
  return `${prefix}${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

export function CoinIcon({ className = '' }: { className?: string }) {
  const id = useSvgId('coin');
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}f`} cx="35%" cy="28%" r="80%">
          <stop offset="0" stopColor="#fff6a8" />
          <stop offset="0.45" stopColor="#ffd21f" />
          <stop offset="1" stopColor="#d48a00" />
        </radialGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3a0" />
          <stop offset="1" stopColor="#b86a00" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="34" r="28" fill="#7a4300" opacity="0.55" />
      <circle cx="32" cy="32" r="28" fill={`url(#${id}r)`} stroke="#8a4b00" strokeWidth="2.5" />
      <circle cx="32" cy="32" r="22.5" fill={`url(#${id}f)`} stroke="#c47a00" strokeWidth="2" />
      <text
        x="32"
        y="43"
        textAnchor="middle"
        fontFamily="Fredoka, Outfit, sans-serif"
        fontWeight="700"
        fontSize="32"
        fill="#c26a00"
        stroke="#fff3a0"
        strokeWidth="0.8"
      >
        $
      </text>
      <path d="M14 22 Q20 10 34 9" fill="none" stroke="#fffbe0" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

export function TrophyIcon({ className = '' }: { className?: string }) {
  const id = useSvgId('tro');
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff08a" />
          <stop offset="0.55" stopColor="#ffc61a" />
          <stop offset="1" stopColor="#c27a00" />
        </linearGradient>
      </defs>
      <path d="M12 12 H5 Q4 30 22 34" fill="none" stroke="#b86a00" strokeWidth="5" strokeLinecap="round" />
      <path d="M52 12 H59 Q60 30 42 34" fill="none" stroke="#b86a00" strokeWidth="5" strokeLinecap="round" />
      <path d="M12 6 H52 V22 Q52 40 32 42 Q12 40 12 22 Z" fill={`url(#${id}g)`} stroke="#8a4b00" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M18 10 V22 Q18 33 27 37" fill="none" stroke="#fffbe0" strokeWidth="3" strokeLinecap="round" opacity="0.8" />
      <circle cx="32" cy="22" r="6.5" fill="#e5484d" stroke="#8a1c1c" strokeWidth="2" />
      <rect x="28" y="42" width="8" height="9" fill="#d98a00" stroke="#8a4b00" strokeWidth="2" />
      <rect x="18" y="51" width="28" height="9" rx="3" fill={`url(#${id}g)`} stroke="#8a4b00" strokeWidth="2.5" />
    </svg>
  );
}

export function StopwatchIcon({ className = '' }: { className?: string }) {
  const id = useSvgId('stp');
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}f`} cx="40%" cy="32%" r="75%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d6e6f5" />
        </radialGradient>
      </defs>
      <rect x="26" y="2" width="12" height="7" rx="2.5" fill="#e5484d" stroke="#7a1414" strokeWidth="2" />
      <rect x="30" y="8" width="4" height="6" fill="#7a1414" />
      <circle cx="32" cy="37" r="24" fill="#e5484d" stroke="#7a1414" strokeWidth="3" />
      <circle cx="32" cy="37" r="18.5" fill={`url(#${id}f)`} stroke="#9c1c1c" strokeWidth="2" />
      {[0, 90, 180, 270].map((a) => (
        <line key={a} x1="32" y1="21.5" x2="32" y2="24.5" stroke="#334155" strokeWidth="2.2" strokeLinecap="round" transform={`rotate(${a} 32 37)`} />
      ))}
      <line x1="32" y1="37" x2="32" y2="26" stroke="#0f172a" strokeWidth="3" strokeLinecap="round" />
      <line x1="32" y1="37" x2="41" y2="37" stroke="#2563eb" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="37" r="2.6" fill="#0f172a" />
      <path d="M14 30 Q17 20 26 16" fill="none" stroke="#ffb4b4" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

/** Figura corriendo (amarilla, para la barra "¡Corre en el sitio!"). */
export function RunnerIcon({ className = '', color = '#ffd21f' }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <g stroke="#5a2a00" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <circle cx="40" cy="12" r="6" fill="#5a2a00" />
        <path d="M34 24 L26 38 L14 40" />
        <path d="M34 24 L42 34 L52 30" />
        <path d="M34 24 L30 40 L38 52 L34 60" />
        <path d="M30 40 L20 50 L12 48" />
      </g>
      <g stroke={color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <circle cx="40" cy="12" r="6" fill={color} />
        <path d="M34 24 L26 38 L14 40" />
        <path d="M34 24 L42 34 L52 30" />
        <path d="M34 24 L30 40 L38 52 L34 60" />
        <path d="M30 40 L20 50 L12 48" />
      </g>
    </svg>
  );
}

/** Silueta oscura del jugador para la tarjeta de acción. */
export function PlayerSilhouette({
  pose,
  className = '',
}: {
  pose: 'jump' | 'duck' | 'run';
  className?: string;
}) {
  return (
    <svg viewBox="0 0 64 80" className={className} aria-hidden="true">
      <g fill="#1b2433" stroke="#1b2433" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
        {pose === 'jump' && (
          <>
            <circle cx="34" cy="12" r="8" />
            <path d="M33 22 L31 42" fill="none" strokeWidth="11" />
            <path d="M32 26 L16 16" fill="none" />
            <path d="M32 26 L50 14" fill="none" />
            <path d="M31 42 L20 54 L22 68" fill="none" />
            <path d="M31 42 L46 50 L42 66" fill="none" />
          </>
        )}
        {pose === 'duck' && (
          <>
            <circle cx="36" cy="30" r="8" />
            <path d="M32 40 L28 58" fill="none" strokeWidth="11" />
            <path d="M32 44 L48 50" fill="none" />
            <path d="M30 46 L16 50" fill="none" />
            <path d="M28 58 L18 66 L28 72" fill="none" />
            <path d="M28 58 L42 62 L40 74" fill="none" />
          </>
        )}
        {pose === 'run' && (
          <>
            <circle cx="40" cy="12" r="8" />
            <path d="M36 22 L30 42" fill="none" strokeWidth="11" />
            <path d="M34 26 L22 36 L12 34" fill="none" />
            <path d="M34 26 L48 34 L54 26" fill="none" />
            <path d="M30 42 L40 56 L36 72" fill="none" />
            <path d="M30 42 L20 56 L10 54" fill="none" />
          </>
        )}
      </g>
    </svg>
  );
}

/** Insignia redonda con cabeza de T-Rex rugiendo. */
export function TRexBadge({ className = '' }: { className?: string }) {
  const id = useSvgId('trx');
  return (
    <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}b`} cx="40%" cy="30%" r="80%">
          <stop offset="0" stopColor="#ff7a45" />
          <stop offset="1" stopColor="#a31616" />
        </radialGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff8a3d" />
          <stop offset="1" stopColor="#d9461e" />
        </linearGradient>
      </defs>
      <circle cx="40" cy="42" r="36" fill="#3a0a07" opacity="0.6" />
      <circle cx="40" cy="40" r="36" fill={`url(#${id}b)`} stroke="#ffc233" strokeWidth="4" />
      <circle cx="40" cy="40" r="31" fill="none" stroke="#7a1010" strokeWidth="2" opacity="0.6" />
      {/* cráneo */}
      <path d="M16 36 Q18 16 40 14 Q62 16 64 34 L64 40 L22 42 Z" fill={`url(#${id}h)`} stroke="#4a0f08" strokeWidth="2.5" strokeLinejoin="round" />
      {/* mandíbula abierta */}
      <path d="M22 44 L64 44 Q62 62 44 66 Q28 66 22 52 Z" fill="#c43a1b" stroke="#4a0f08" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M26 46 L60 46 Q58 58 44 62 Q32 62 26 52 Z" fill="#7a1020" />
      <path d="M36 54 Q44 60 54 54 Q48 50 36 54 Z" fill="#f06a7a" />
      {/* dientes */}
      {[26, 33, 40, 47, 54].map((x) => (
        <path key={`u${x}`} d={`M${x} 42 L${x + 3.2} 49 L${x + 6.4} 42 Z`} fill="#fff" stroke="#4a0f08" strokeWidth="1" strokeLinejoin="round" />
      ))}
      {[30, 38, 46].map((x) => (
        <path key={`d${x}`} d={`M${x} 46 L${x + 3} 40.5 L${x + 6} 46 Z`} fill="#fff" stroke="#4a0f08" strokeWidth="1" strokeLinejoin="round" />
      ))}
      {/* ojo furioso */}
      <circle cx="48" cy="28" r="6" fill="#fff6c8" stroke="#4a0f08" strokeWidth="2" />
      <circle cx="49.5" cy="29" r="3" fill="#2a1005" />
      <path d="M40 20 L56 26" stroke="#4a0f08" strokeWidth="4" strokeLinecap="round" />
      {/* fosa nasal */}
      <circle cx="60" cy="32" r="1.8" fill="#4a0f08" />
    </svg>
  );
}
