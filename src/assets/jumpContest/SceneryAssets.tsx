import React, { memo } from 'react';

export interface SmokeParticle {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number; // 0..1 remaining
  tint: 'white' | 'blue' | 'red';
}

export const SkyBackdrop = memo(function SkyBackdrop() {
  return (
    <g id="asset-sky-backdrop">
      <defs>
        <linearGradient id="jcSkyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0073FF" />
          <stop offset="55%" stopColor="#26A6FF" />
          <stop offset="100%" stopColor="#A5E3FF" />
        </linearGradient>
      </defs>
      <rect width="1200" height="675" fill="url(#jcSkyGrad)" />

      {/* Distant blue silhouette peaks & hills */}
      <path
        d="M -20 510 L 90 365 Q 115 340 140 365 L 235 470 L 325 385 Q 350 365 375 385 L 480 480 L 580 355 Q 615 325 650 355 L 770 465 L 870 390 Q 900 370 930 390 L 1060 475 L 1220 420 L 1220 560 L -20 560 Z"
        fill="#6BC7FF"
        opacity="0.55"
      />
      <path
        d="M -20 530 Q 140 420 290 495 Q 410 430 530 485 Q 640 375 760 475 Q 880 400 1010 485 Q 1110 435 1220 485 L 1220 570 L -20 570 Z"
        fill="#248BFF"
        opacity="0.72"
      />
    </g>
  );
});

export const CartoonCloud = memo(function CartoonCloud({
  x,
  y,
  scale = 1,
  opacity = 0.95,
}: {
  x: number;
  y: number;
  scale?: number;
  opacity?: number;
}) {
  return (
    <g
      transform={`translate(${x}, ${y}) scale(${scale})`}
      opacity={opacity}
      fill="#FFFFFF"
    >
      <path d="M -68 18 C -78 -4 -52 -20 -34 -8 C -22 -36 22 -38 34 -8 C 56 -16 78 4 64 24 L -58 24 C -68 24 -72 20 -68 18 Z" />
    </g>
  );
});

export const CartoonTree = memo(function CartoonTree() {
  return (
    <g id="asset-cartoon-tree" transform="translate(36, 175)">
      {/* Trunk & Branches */}
      <path
        d="M 0 320 C 6 245 4 190 -4 140 L -30 100 L -14 88 L 10 116 L 34 86 L 48 98 L 22 142 C 20 198 24 250 32 320 Z"
        fill="#A15C1C"
      />
      {/* Leaf Clusters */}
      <circle cx="-18" cy="118" r="56" fill="#65A30D" />
      <circle cx="52" cy="112" r="52" fill="#84CC16" />
      <circle cx="16" cy="54" r="64" fill="#A3E635" />
      <circle cx="-38" cy="64" r="46" fill="#84CC16" />
      <circle cx="62" cy="56" r="42" fill="#A3E635" />
      <circle cx="-8" cy="18" r="42" fill="#BEF264" opacity="0.65" />
    </g>
  );
});

export const FairytaleCastle = memo(function FairytaleCastle() {
  return (
    <g id="asset-fairytale-castle" transform="translate(1030, 260)">
      {/* Left Turret */}
      <rect x="0" y="92" width="38" height="128" rx="4" fill="#FDE6C4" />
      <polygon points="-5,94 19,44 43,94" fill="#EF4444" />
      <path d="M 12 126 C 12 114 26 114 26 126 L 26 146 L 12 146 Z" fill="#0284C7" />

      {/* Right Turret */}
      <rect x="114" y="98" width="38" height="122" rx="4" fill="#FDE6C4" />
      <polygon points="109,100 133,50 157,100" fill="#EF4444" />
      <path d="M 126 130 C 126 118 140 118 140 130 L 140 150 L 126 150 Z" fill="#0284C7" />

      {/* Main Castle Body */}
      <rect x="30" y="122" width="92" height="100" fill="#FFF1D6" />
      {/* Center Tall Spire */}
      <rect x="52" y="56" width="48" height="90" fill="#FFF1D6" />
      <polygon points="44,58 76,2 108,58" fill="#EF4444" />
      {/* Pennant Flag */}
      <line x1="76" y1="2" x2="76" y2="-24" stroke="#7F1D1D" strokeWidth="3.5" />
      <polygon points="76,-23 108,-14 76,-5" fill="#EF4444" />

      {/* Windows & Main Gate */}
      <path d="M 68 88 C 68 74 84 74 84 88 L 84 108 L 68 108 Z" fill="#0284C7" />
      <path d="M 60 222 L 60 166 C 60 144 92 144 92 166 L 92 222 Z" fill="#0284C7" />
    </g>
  );
});

export const MeadowGround = memo(function MeadowGround({ playerCount }: { playerCount: 1 | 2 }) {
  return (
    <g id="asset-meadow-ground">
      {/* Midground Lime Hills & Bushes */}
      <path
        d="M -20 535 Q 70 435 160 515 Q 250 475 340 520 Q 490 455 615 510 Q 740 465 890 520 Q 1030 460 1220 515 L 1220 565 L -20 565 Z"
        fill="#84CC16"
      />
      <path
        d="M 410 535 Q 520 468 635 535 Z"
        fill="#A3E635"
      />

      {/* Rounded Gray Rocks */}
      <g transform="translate(155, 516)">
        <path d="M -46 18 C -46 -4 -22 -16 0 -8 C 16 -20 44 -8 46 18 Z" fill="#9CA3AF" />
        <path d="M -20 18 C -18 2 6 -6 22 4 C 34 2 44 10 46 18 Z" fill="#6B7280" />
      </g>
      <g transform="translate(1015, 514)">
        <path d="M -42 18 C -42 -4 -18 -14 4 -6 C 20 -18 44 -6 44 18 Z" fill="#9CA3AF" />
        <path d="M -10 18 C -8 2 14 -4 26 6 C 36 4 42 10 44 18 Z" fill="#6B7280" />
      </g>

      {/* Orange Spotted Earth Platform */}
      <rect x="0" y="546" width="1200" height="130" fill="#F97316" />
      <g fill="#EA580C" opacity="0.65">
        <ellipse cx="90" cy="610" rx="44" ry="22" />
        <ellipse cx="260" cy="648" rx="54" ry="26" />
        <ellipse cx="470" cy="618" rx="38" ry="20" />
        <ellipse cx="690" cy="645" rx="62" ry="28" />
        <ellipse cx="920" cy="612" rx="46" ry="22" />
        <ellipse cx="1110" cy="648" rx="52" ry="24" />
      </g>

      {/* Bright Lime Grassy Top Layer with Wavy Drips */}
      <path
        d="M 0 530 L 1200 530 L 1200 572 C 1170 584 1140 562 1110 574 C 1075 588 1040 560 1005 574 C 970 586 935 558 900 572 C 865 586 825 562 790 575 C 755 588 715 562 680 574 C 645 586 605 562 570 574 C 535 588 495 562 460 574 C 425 586 385 560 350 574 C 315 586 275 562 240 574 C 205 588 165 560 130 574 C 95 586 50 562 0 574 Z"
        fill="#A3E635"
      />
      <rect x="0" y="528" width="1200" height="14" fill="#BEF264" />

      {/* Ground Landing Pads / Shadows */}
      {playerCount === 1 ? (
        <ellipse cx="600" cy="548" rx="92" ry="13" fill="#4D7C0F" opacity="0.48" />
      ) : (
        <>
          <ellipse cx="385" cy="548" rx="88" ry="13" fill="#4D7C0F" opacity="0.48" />
          <ellipse cx="815" cy="548" rx="88" ry="13" fill="#4D7C0F" opacity="0.48" />
        </>
      )}
    </g>
  );
});

export const CornerFoliage = memo(function CornerFoliage() {
  return (
    <g id="asset-corner-foliage" pointerEvents="none">
      {/* Bottom Left Leaves */}
      <g fill="#0F5132">
        <ellipse cx="10" cy="665" rx="68" ry="38" transform="rotate(-18 10 665)" />
        <ellipse cx="65" cy="675" rx="54" ry="30" transform="rotate(-35 65 675)" fill="#15803D" />
        <ellipse cx="118" cy="682" rx="44" ry="22" transform="rotate(-12 118 682)" />
      </g>
      {/* Bottom Right Leaves */}
      <g fill="#0F5132">
        <ellipse cx="1185" cy="665" rx="70" ry="38" transform="rotate(18 1185 665)" />
        <ellipse cx="1125" cy="675" rx="54" ry="30" transform="rotate(35 1125 675)" fill="#15803D" />
        <ellipse cx="1070" cy="682" rx="44" ry="22" transform="rotate(12 1070 682)" />
      </g>
    </g>
  );
});

export const CartoonStar = memo(function CartoonStar({
  x,
  y,
  scale = 1,
  rotation = 0,
}: {
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
}) {
  return (
    <g transform={`translate(${x}, ${y}) rotate(${rotation}) scale(${scale})`}>
      <path
        d="M 0 -24 L 7 -8 L 24 -7 L 11 5 L 15 22 L 0 13 L -15 22 L -11 5 L -24 -7 L -7 -8 Z"
        fill="#FACC15"
        stroke="#F59E0B"
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </g>
  );
});

export function TakeoffStreaks({
  x,
  y,
  intensity,
}: {
  x: number;
  y: number;
  intensity: number; // 0..1
}) {
  if (intensity <= 0.05) return null;
  return (
    <g transform={`translate(${x}, ${y})`} opacity={intensity}>
      <path
        d="M -26 0 L -38 -64 M 0 0 L 0 -86 M 26 0 L 38 -64"
        stroke="#FFFFFF"
        strokeWidth="9"
        strokeLinecap="round"
        opacity="0.88"
      />
      <ellipse cx="0" cy="4" rx={42 * intensity} ry={10 * intensity} fill="#FFFFFF" opacity="0.65" />
    </g>
  );
}

export function SmokePuffLayer({ particles }: { particles: SmokeParticle[] }) {
  return (
    <g id="asset-smoke-puffs" pointerEvents="none">
      {particles.map((p) => {
        const fill =
          p.tint === 'blue' ? '#DBEAFE' : p.tint === 'red' ? '#FFE4E6' : '#FFFFFF';
        const stroke =
          p.tint === 'blue' ? '#93C5FD' : p.tint === 'red' ? '#FDA4AF' : '#E2E8F0';
        const scale = 0.65 + (1 - p.life) * 0.75;
        return (
          <g
            key={p.id}
            transform={`translate(${p.x}, ${p.y}) scale(${scale})`}
            opacity={Math.max(0, Math.min(1, p.life * 1.15))}
          >
            <circle cx="0" cy="0" r={p.radius} fill={fill} stroke={stroke} strokeWidth="2.5" />
            <circle cx={-p.radius * 0.55} cy={p.radius * 0.2} r={p.radius * 0.65} fill={fill} />
            <circle cx={p.radius * 0.55} cy={p.radius * 0.2} r={p.radius * 0.6} fill={fill} />
          </g>
        );
      })}
    </g>
  );
}
