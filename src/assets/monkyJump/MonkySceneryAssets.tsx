import React, { memo, type RefObject } from 'react';

export interface MonkySmokeParticle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  tint: 'yellow' | 'lilac' | 'mint' | 'coral';
}

export interface MonkyBackdropRefs {
  blob1?: RefObject<SVGCircleElement | null>;
  blob2?: RefObject<SVGCircleElement | null>;
  centerGlow?: RefObject<SVGEllipseElement | null>;
  crownL?: RefObject<SVGGElement | null>;
  crownR?: RefObject<SVGGElement | null>;
  star1?: RefObject<SVGPathElement | null>;
  star2?: RefObject<SVGPathElement | null>;
  brick1?: RefObject<SVGGElement | null>;
  brick2?: RefObject<SVGGElement | null>;
}

export const MonkyBackdrop = memo(function MonkyBackdrop({
  timeSec,
  animRefs,
}: {
  timeSec: number;
  animRefs?: MonkyBackdropRefs;
}) {
  const floatA = Math.sin(timeSec * 1.4) * 8;
  const floatB = Math.cos(timeSec * 1.1) * 10;

  return (
    <g id="monky-backdrop">
      <defs>
        <linearGradient id="monkyCreamBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFDF6" />
          <stop offset="65%" stopColor="#FDF7E7" />
          <stop offset="100%" stopColor="#FAF0D7" />
        </linearGradient>
      </defs>
      <rect width="1200" height="675" fill="url(#monkyCreamBg)" />

      {/* Monkyplay Signature Organic Pastel Blobs */}
      <circle ref={animRefs?.blob1} cx="95" cy={190 + floatA} r="105" fill="#FFD21F" opacity="0.48" />
      <circle ref={animRefs?.blob2} cx="1115" cy={210 - floatB} r="120" fill="#C4A5FF" opacity="0.48" />
      <circle cx="52" cy="495" r="95" fill="#FF8787" opacity="0.45" />
      <circle cx="1150" cy="495" r="88" fill="#9DE0BE" opacity="0.55" />
      <ellipse ref={animRefs?.centerGlow} cx="605" cy={280 + floatB * 0.5} rx="225" ry="125" fill="#FFD21F" opacity="0.16" />

      {/* Hand-drawn Monkyplay Brand Doodles (Crowns, Stars, Lightning, Bursts) */}
      <g ref={animRefs?.crownL} transform={`translate(225, ${190 + floatA}) rotate(-14)`} opacity="0.9">
        <path
          d="M -22 14 L -26 -12 L -10 2 L 0 -16 L 10 2 L 26 -12 L 22 14 Z"
          fill="none"
          stroke="#FFD21F"
          strokeWidth="6"
          strokeLinejoin="round"
        />
      </g>

      <g ref={animRefs?.crownR} transform={`translate(935, ${175 - floatA}) rotate(12)`}>
        <path
          d="M -20 12 L -24 -10 L -8 2 L 0 -14 L 8 2 L 24 -10 L 20 12 Z"
          fill="none"
          stroke="#C4A5FF"
          strokeWidth="5.5"
          strokeLinejoin="round"
        />
      </g>

      {/* Mint & Yellow Toy Stars */}
      <path
        ref={animRefs?.star1}
        transform={`translate(340, ${260 - floatB}) rotate(${Math.sin(timeSec) * 10})`}
        d="M 0 -22 L 6 -7 L 22 -6 L 10 4 L 14 20 L 0 11 L -14 20 L -10 4 L -22 -6 L -6 -7 Z"
        fill="#9DE0BE"
      />
      <path
        ref={animRefs?.star2}
        transform={`translate(860, ${295 + floatA}) rotate(${Math.cos(timeSec) * 12})`}
        d="M 0 -20 L 5 -6 L 20 -5 L 9 4 L 13 18 L 0 10 L -13 18 L -9 4 L -20 -5 L -5 -6 Z"
        fill="#FFD21F"
        stroke="#18181B"
        strokeWidth="3"
        strokeLinejoin="round"
      />

      {/* Playful Ink Lightning & Wavy Squiggle */}
      <path
        d="M 210 385 L 224 360 L 214 360 L 228 336"
        fill="none"
        stroke="#18181B"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.24"
      />
      <path
        d="M 960 390 Q 974 374 988 390 T 1016 390"
        fill="none"
        stroke="#18181B"
        strokeWidth="4.5"
        strokeLinecap="round"
        opacity="0.22"
      />

      {/* Floating Toy Bricks (inspired by Monkyplay banner) */}
      <g ref={animRefs?.brick1} transform={`translate(155, ${310 + floatB * 0.7}) rotate(-18)`}>
        <rect x="-26" y="-14" width="52" height="28" rx="6" fill="#C4A5FF" stroke="#18181B" strokeWidth="3.5" />
        <rect x="-17" y="-22" width="13" height="9" rx="3" fill="#B692FF" stroke="#18181B" strokeWidth="3" />
        <rect x="4" y="-22" width="13" height="9" rx="3" fill="#B692FF" stroke="#18181B" strokeWidth="3" />
      </g>

      <g ref={animRefs?.brick2} transform={`translate(1035, ${320 - floatA * 0.7}) rotate(15)`}>
        <rect x="-24" y="-13" width="48" height="26" rx="6" fill="#FFD21F" stroke="#18181B" strokeWidth="3.5" />
        <rect x="-15" y="-21" width="12" height="8" rx="3" fill="#FACC15" stroke="#18181B" strokeWidth="3" />
        <rect x="3" y="-21" width="12" height="8" rx="3" fill="#FACC15" stroke="#18181B" strokeWidth="3" />
      </g>
    </g>
  );
});

export const MonkyGround = memo(function MonkyGround({
  playerCount,
  padPress1,
  padPress2,
  pad1Ref,
  pad2Ref,
}: {
  playerCount: 1 | 2;
  padPress1: number;
  padPress2: number;
  pad1Ref?: RefObject<SVGGElement | null>;
  pad2Ref?: RefObject<SVGGElement | null>;
}) {
  const renderPad = (
    cx: number,
    accent: string,
    press: number,
    padRef?: RefObject<SVGGElement | null>,
  ) => {
    const sy = Math.max(0.75, 1 - press * 0.25);
    return (
      <g ref={padRef} transform={`translate(${cx}, 548) scale(${1 + press * 0.08}, ${sy})`}>
        <ellipse cx="0" cy="4" rx="92" ry="15" fill="#18181B" opacity="0.22" />
        <ellipse cx="0" cy="0" rx="84" ry="14" fill={accent} stroke="#18181B" strokeWidth="4" />
        <ellipse cx="0" cy="-2" rx="62" ry="7" fill="#FFFDF6" opacity="0.5" />
      </g>
    );
  };

  return (
    <g id="monky-ground">
      {/* Gentle Mint Background Hills */}
      <path
        d="M -20 538 Q 140 462 320 520 Q 500 455 680 518 Q 880 450 1220 518 L 1220 568 L -20 568 Z"
        fill="#BEEFD6"
      />

      {/* Sunny Monkyplay Floor Base */}
      <rect x="0" y="544" width="1200" height="134" fill="#FFD21F" />
      <g fill="#F59E0B" opacity="0.32">
        <circle cx="110" cy="615" r="26" />
        <circle cx="310" cy="645" r="34" />
        <circle cx="545" cy="618" r="22" />
        <circle cx="775" cy="648" r="32" />
        <circle cx="1020" cy="612" r="28" />
      </g>

      {/* Mint Top Lawn Strip with Thick Charcoal Ink Line */}
      <path
        d="M 0 532 L 1200 532 L 1200 566 C 1140 578 1090 554 1030 568 C 970 580 910 554 850 566 C 790 578 730 554 670 568 C 610 580 550 554 490 566 C 430 578 370 554 310 568 C 250 580 190 554 130 566 C 70 578 30 558 0 566 Z"
        fill="#9DE0BE"
        stroke="#18181B"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />

      {/* Bouncy Monkey Jump Pads */}
      {playerCount === 1 ? (
        renderPad(600, '#C4A5FF', padPress1, pad1Ref)
      ) : (
        <>
          {renderPad(385, '#FFD21F', padPress1, pad1Ref)}
          {renderPad(815, '#C4A5FF', padPress2, pad2Ref)}
        </>
      )}
    </g>
  );
});

export function MonkySmokeLayer({ particles }: { particles: MonkySmokeParticle[] }) {
  const colorMap: Record<MonkySmokeParticle['tint'], string> = {
    yellow: '#FEF08A',
    lilac: '#E9D5FF',
    mint: '#D1FAE5',
    coral: '#FECACA',
  };

  return (
    <g id="monky-smoke" pointerEvents="none">
      {particles.map((p) => {
        const fill = colorMap[p.tint] ?? '#FFFFFF';
        const scale = 0.65 + (1 - p.life) * 0.72;
        return (
          <g
            key={p.id}
            transform={`translate(${p.x}, ${p.y}) scale(${scale})`}
            opacity={Math.max(0, Math.min(1, p.life * 1.15))}
          >
            <circle
              cx="0"
              cy="0"
              r={p.radius}
              fill={fill}
              stroke="#18181B"
              strokeWidth="3"
            />
            <circle cx={-p.radius * 0.5} cy={p.radius * 0.18} r={p.radius * 0.62} fill={fill} />
            <circle cx={p.radius * 0.5} cy={p.radius * 0.18} r={p.radius * 0.58} fill={fill} />
          </g>
        );
      })}
    </g>
  );
}

export function MonkyTakeoffStreaks({
  x,
  y,
  intensity,
}: {
  x: number;
  y: number;
  intensity: number;
}) {
  if (intensity <= 0.05) return null;
  return (
    <g transform={`translate(${x}, ${y})`} opacity={intensity}>
      <path
        d="M -28 0 L -42 -66 M 0 0 L 0 -86 M 28 0 L 42 -66"
        stroke="#18181B"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M -14 -8 L -18 -56 M 14 -8 L 18 -56"
        stroke="#FFD21F"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </g>
  );
}
