import React, { memo } from 'react';

export type MonkeyVariantId =
  | 'rey'
  | 'cool'
  | 'detective'
  | 'pirata'
  | 'constructor'
  | 'estrella';

export interface MonkeyProfile {
  id: MonkeyVariantId;
  name: string;
  badgeColor: string;
  accentHex: string;
  smokeTint: 'yellow' | 'lilac' | 'mint' | 'coral';
  furColor: string;
  faceColor: string;
}

export const MONKEY_ROSTER: MonkeyProfile[] = [
  {
    id: 'rey',
    name: 'Rey Mono',
    badgeColor: '#FFD21F',
    accentHex: '#EAB308',
    smokeTint: 'yellow',
    furColor: '#18181B',
    faceColor: '#FDECD2',
  },
  {
    id: 'cool',
    name: 'Mono Cool',
    badgeColor: '#C4A5FF',
    accentHex: '#9333EA',
    smokeTint: 'lilac',
    furColor: '#18181B',
    faceColor: '#FDECD2',
  },
  {
    id: 'detective',
    name: 'Mono Lupa',
    badgeColor: '#9DE0BE',
    accentHex: '#10B981',
    smokeTint: 'mint',
    furColor: '#6B3E26',
    faceColor: '#FDE6C4',
  },
  {
    id: 'pirata',
    name: 'Mono Pirata',
    badgeColor: '#FF8787',
    accentHex: '#EF4444',
    smokeTint: 'coral',
    furColor: '#4A2B18',
    faceColor: '#FCDDBB',
  },
  {
    id: 'constructor',
    name: 'Mono Obra',
    badgeColor: '#FACC15',
    accentHex: '#F59E0B',
    smokeTint: 'yellow',
    furColor: '#744427',
    faceColor: '#FDE6C4',
  },
  {
    id: 'estrella',
    name: 'Mono Star',
    badgeColor: '#FF8787',
    accentHex: '#EC4899',
    smokeTint: 'lilac',
    furColor: '#18181B',
    faceColor: '#FFE8D1',
  },
];

export function getMonkeyProfile(id: MonkeyVariantId): MonkeyProfile {
  return MONKEY_ROSTER.find((m) => m.id === id) ?? MONKEY_ROSTER[0];
}

export interface MonkeyAnimPose {
  yOffset: number;
  scaleX: number;
  scaleY: number;
  airborne: boolean;
  tiltDeg: number;
  laughing: boolean;
  blink: boolean;
}

function MonkeyFaceBase({
  profile,
  airborne,
  laughing,
  blink,
}: {
  profile: MonkeyProfile;
  airborne: boolean;
  laughing: boolean;
  blink: boolean;
}) {
  const { id, furColor, faceColor } = profile;
  return (
    <g>
      {/* Big Round Monkey Ears */}
      <circle cx="-46" cy="-98" r="18" fill={furColor} stroke="#18181B" strokeWidth="4" />
      <circle cx="-46" cy="-98" r="10" fill={faceColor} />
      <circle cx="46" cy="-98" r="18" fill={furColor} stroke="#18181B" strokeWidth="4" />
      <circle cx="46" cy="-98" r="10" fill={faceColor} />

      {/* Head Sphere + Classic Little Top Tuft */}
      <path
        d="M -6 -136 Q -2 -152 10 -144 Q 14 -154 22 -140"
        fill="none"
        stroke={furColor}
        strokeWidth="7"
        strokeLinecap="round"
      />
      <ellipse cx="0" cy="-98" rx="43" ry="37" fill={furColor} stroke="#18181B" strokeWidth="4" />

      {/* Cream Cheek & Eye Mask */}
      <ellipse cx="-14" cy="-101" rx="17" ry="15" fill={faceColor} />
      <ellipse cx="14" cy="-101" rx="17" ry="15" fill={faceColor} />
      <ellipse cx="0" cy="-82" rx="30" ry="17" fill={faceColor} />

      {/* Rosy Cheeks */}
      <ellipse cx="-24" cy="-84" rx="6" ry="3.5" fill="#FF8787" opacity="0.7" />
      <ellipse cx="24" cy="-84" rx="6" ry="3.5" fill="#FF8787" opacity="0.7" />

      {/* Eyes (Variant-specific: Sunglasses / Eyepatch / Classic Blink & Wink) */}
      {id === 'cool' ? (
        <g transform="translate(0, -101)">
          <rect x="-34" y="-11" width="30" height="20" rx="6" fill="#09090B" stroke="#18181B" strokeWidth="3.5" />
          <rect x="4" y="-11" width="30" height="20" rx="6" fill="#09090B" stroke="#18181B" strokeWidth="3.5" />
          <line x1="-4" y1="-3" x2="4" y2="-3" stroke="#09090B" strokeWidth="5" />
          {/* Glossy diagonal highlights */}
          <line x1="-28" y1="-6" x2="-18" y2="4" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
          <line x1="10" y1="-6" x2="20" y2="4" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
        </g>
      ) : blink ? (
        <>
          <path d="M -21 -101 Q -13 -110 -5 -101" fill="none" stroke="#18181B" strokeWidth="4.5" strokeLinecap="round" />
          <path d="M 5 -101 Q 13 -110 21 -101" fill="none" stroke="#18181B" strokeWidth="4.5" strokeLinecap="round" />
        </>
      ) : (
        <>
          {/* Left Eye */}
          <circle cx="-13" cy="-101" r="8.5" fill="#18181B" />
          <circle cx="-16" cy={airborne ? -105 : -104} r="3.2" fill="#FFFFFF" />
          <circle cx="-10" cy="-98" r="1.4" fill="#FFFFFF" />

          {/* Right Eye: Pirata eyepatch OR playful Monkyplay wink when airborne/laughing */}
          {id === 'pirata' ? (
            <g>
              <line x1="-38" y1="-118" x2="36" y2="-92" stroke="#18181B" strokeWidth="4" />
              <path
                d="M 4 -109 L 25 -109 C 27 -92 2 -92 4 -109 Z"
                fill="#18181B"
                stroke="#18181B"
                strokeWidth="2.5"
              />
            </g>
          ) : id === 'estrella' && (laughing || airborne) ? (
            <path d="M 6 -100 Q 14 -109 22 -99" fill="none" stroke="#18181B" strokeWidth="4.5" strokeLinecap="round" />
          ) : (
            <>
              <circle cx="13" cy="-101" r="8.5" fill="#18181B" />
              <circle cx="10" cy={airborne ? -105 : -104} r="3.2" fill="#FFFFFF" />
              <circle cx="16" cy="-98" r="1.4" fill="#FFFFFF" />
            </>
          )}
        </>
      )}

      {/* Little Button Nose */}
      <ellipse cx="-3" cy="-89" rx="2.2" ry="1.5" fill="#18181B" />
      <ellipse cx="3" cy="-89" rx="2.2" ry="1.5" fill="#18181B" />

      {/* Big Cheerful Mouth */}
      {laughing || airborne ? (
        <g transform="translate(0, -81)">
          <path d="M -15 0 Q 0 3 15 0 C 16 14 -16 14 -15 0 Z" fill="#18181B" />
          <ellipse cx="0" cy="7.5" rx="7.5" ry="4" fill="#FF6B6B" />
        </g>
      ) : (
        <path
          d="M -13 -80 Q 0 -70 13 -80"
          fill="none"
          stroke="#18181B"
          strokeWidth="4"
          strokeLinecap="round"
        />
      )}

      {/* Head Accessories by Monkey Design */}
      {id === 'rey' && (
        <g transform="translate(-8, -143) rotate(-14)">
          <path
            d="M -18 14 L -22 -10 L -8 2 L 0 -14 L 8 2 L 22 -10 L 18 14 Z"
            fill="#FFD21F"
            stroke="#18181B"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="6" r="2.6" fill="#FF6B6B" />
        </g>
      )}

      {id === 'detective' && (
        <g transform="translate(0, -124)">
          <path
            d="M -30 4 C -28 -20 28 -20 30 4 Z"
            fill="#FFD21F"
            stroke="#18181B"
            strokeWidth="4"
          />
          <path
            d="M -36 4 Q 0 12 36 4 Q 20 -2 -36 4 Z"
            fill="#EAB308"
            stroke="#18181B"
            strokeWidth="3.5"
          />
        </g>
      )}

      {id === 'pirata' && (
        <g transform="translate(0, -122)">
          <path
            d="M -36 4 C -32 -22 32 -22 36 4 Q 0 -2 -36 4 Z"
            fill="#FF5C5C"
            stroke="#18181B"
            strokeWidth="4"
          />
          {/* Mini White Pirate Emblem */}
          <circle cx="0" cy="-7" r="6" fill="#FFFFFF" stroke="#18181B" strokeWidth="2.2" />
          <circle cx="-2" cy="-7.5" r="1.1" fill="#18181B" />
          <circle cx="2" cy="-7.5" r="1.1" fill="#18181B" />
          {/* Bandana knot tails */}
          <path d="M 32 -4 L 48 -12 L 42 2 Z" fill="#FF5C5C" stroke="#18181B" strokeWidth="3" />
        </g>
      )}

      {id === 'constructor' && (
        <g transform="translate(0, -124)">
          <path
            d="M -33 4 C -31 -24 31 -24 33 4 Z"
            fill="#FFD21F"
            stroke="#18181B"
            strokeWidth="4"
          />
          <rect x="-6" y="-17" width="12" height="19" rx="3" fill="#FEF08A" stroke="#18181B" strokeWidth="2.8" />
          <rect x="-38" y="0" width="76" height="8" rx="4" fill="#FACC15" stroke="#18181B" strokeWidth="3.5" />
        </g>
      )}

      {id === 'estrella' && (
        <g transform="translate(0, -120)">
          <path
            d="M -37 2 Q 0 -6 37 2 L 34 -11 Q 0 -17 -34 -11 Z"
            fill="#FF7A7A"
            stroke="#18181B"
            strokeWidth="3.5"
          />
          <path
            d="M 0 -15 L 2.5 -10 L 8 -9.5 L 4 -6 L 5 -0.5 L 0 -3.5 L -5 -0.5 L -4 -6 L -8 -9.5 L -2.5 -10 Z"
            fill="#FFD21F"
            stroke="#18181B"
            strokeWidth="2"
          />
        </g>
      )}
    </g>
  );
}

export const MonkeyCharacter = memo(function MonkeyCharacter({
  variant,
  x,
  baseY,
  pose,
}: {
  variant: MonkeyVariantId;
  x: number;
  baseY: number;
  pose: MonkeyAnimPose;
}) {
  const profile = getMonkeyProfile(variant);
  const { yOffset, scaleX, scaleY, airborne, tiltDeg, laughing, blink } = pose;
  const armAngle = airborne ? -44 : 18;
  const legLift = airborne ? -10 : 0;
  const tailCurl = airborne ? -20 : 8;

  const outfitColor =
    variant === 'rey'
      ? '#FFD21F'
      : variant === 'cool'
        ? '#B692FF'
        : variant === 'detective'
          ? '#9DE0BE'
          : variant === 'pirata'
            ? '#FF6B6B'
            : variant === 'constructor'
              ? '#34D399'
              : '#FF8787';

  return (
    <g
      transform={`translate(${x}, ${baseY - yOffset}) rotate(${tiltDeg}) scale(${scaleX}, ${scaleY})`}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {/* Monkyplay Comic Motion Rays Above Head When Jumping */}
      {airborne && (
        <g transform="translate(0, -168)">
          <line x1="-28" y1="-4" x2="-40" y2="-28" stroke="#18181B" strokeWidth="6.5" />
          <line x1="0" y1="-10" x2="0" y2="-36" stroke="#FFD21F" strokeWidth="7" />
          <line x1="28" y1="-4" x2="40" y2="-28" stroke="#18181B" strokeWidth="6.5" />
        </g>
      )}

      {/* White Sticker Backing Outline */}
      <g opacity="0.96">
        <ellipse cx="0" cy="-98" rx="48" ry="42" fill="#FFFFFF" />
        <ellipse cx="0" cy="-42" rx="34" ry="32" fill="#FFFFFF" />
      </g>

      {/* Swinging Curly Tail behind body */}
      <g transform={`translate(-24, -26) rotate(${tailCurl})`}>
        <path
          d="M 0 0 C -34 6 -52 -16 -38 -36 C -28 -50 -46 -64 -58 -52"
          fill="none"
          stroke={profile.furColor}
          strokeWidth="10"
          strokeLinecap="round"
        />
        {(variant === 'cool' || variant === 'estrella') && (
          <path
            d="M -58 -64 L -54 -56 L -45 -55 L -52 -49 L -50 -41 L -58 -45 L -66 -41 L -64 -49 L -71 -55 L -62 -56 Z"
            fill="#FFD21F"
            stroke="#18181B"
            strokeWidth="2.5"
          />
        )}
      </g>

      {/* Royal Yellow Cape for Rey Mono */}
      {variant === 'rey' && (
        <path
          d="M -22 -64 L -48 -14 Q 0 -4 48 -14 L 22 -64 Z"
          fill="#FFD21F"
          stroke="#18181B"
          strokeWidth="3.5"
        />
      )}

      {/* Left Arm */}
      <g transform={`translate(-26, -54) rotate(${armAngle})`}>
        <path
          d="M 0 0 Q -22 10 -34 -4"
          fill="none"
          stroke={profile.furColor}
          strokeWidth="14"
          strokeLinecap="round"
        />
        <circle cx="-36" cy="-5" r="9.5" fill={profile.faceColor} stroke="#18181B" strokeWidth="3.5" />
      </g>

      {/* Right Arm (+ Magnifying glass for Detective!) */}
      <g transform={`translate(26, -54) rotate(${-armAngle})`}>
        <path
          d="M 0 0 Q 22 10 34 -4"
          fill="none"
          stroke={profile.furColor}
          strokeWidth="14"
          strokeLinecap="round"
        />
        <circle cx="36" cy="-5" r="9.5" fill={profile.faceColor} stroke="#18181B" strokeWidth="3.5" />
        {variant === 'detective' && (
          <g transform="translate(42, -16) rotate(24)">
            <line x1="0" y1="0" x2="0" y2="-16" stroke="#78350F" strokeWidth="5" />
            <circle cx="0" cy="-27" r="12" fill="#BAE6FD" stroke="#18181B" strokeWidth="4" />
            <path d="M -5 -32 Q -1 -35 3 -31" fill="none" stroke="#FFFFFF" strokeWidth="2.5" />
          </g>
        )}
      </g>

      {/* Legs & Bouncy Sneakers/Feet */}
      <g transform={`translate(-16, ${-16 + legLift}) rotate(${airborne ? 18 : 0})`}>
        <path d="M 0 0 L -4 18" stroke={profile.furColor} strokeWidth="14" strokeLinecap="round" />
        <ellipse cx="-8" cy="22" rx="14" ry="9" fill={outfitColor} stroke="#18181B" strokeWidth="3.5" />
      </g>
      <g transform={`translate(16, ${-16 + legLift}) rotate(${airborne ? -18 : 0})`}>
        <path d="M 0 0 L 4 18" stroke={profile.furColor} strokeWidth="14" strokeLinecap="round" />
        <ellipse cx="8" cy="22" rx="14" ry="9" fill={outfitColor} stroke="#18181B" strokeWidth="3.5" />
      </g>

      {/* Torso */}
      <ellipse cx="0" cy="-42" rx="28" ry="27" fill={profile.furColor} stroke="#18181B" strokeWidth="4" />
      {/* Cream Tummy / Variant Outfit */}
      <ellipse cx="0" cy="-41" rx="17" ry="18" fill={profile.faceColor} />

      {variant === 'cool' && (
        <path
          d="M -27 -52 C -26 -24 26 -24 27 -52 L 19 -62 L -19 -62 Z"
          fill="#B692FF"
          stroke="#18181B"
          strokeWidth="3.5"
        />
      )}

      {variant === 'constructor' && (
        <g>
          <path
            d="M -24 -48 L 24 -48 L 21 -20 Q 0 -14 -21 -20 Z"
            fill="#34D399"
            stroke="#18181B"
            strokeWidth="3.5"
          />
          <rect x="-8" y="-39" width="16" height="10" rx="3" fill="#FFD21F" stroke="#18181B" strokeWidth="2.5" />
        </g>
      )}

      {variant === 'pirata' && (
        <path
          d="M -26 -42 Q 0 -32 26 -42 L 24 -28 Q 0 -19 -24 -28 Z"
          fill="#FF6B6B"
          stroke="#18181B"
          strokeWidth="3"
        />
      )}

      {variant === 'detective' && (
        <g>
          <path d="M -25 -55 L -9 -55 L -11 -22 L -25 -26 Z" fill="#9DE0BE" stroke="#18181B" strokeWidth="3" />
          <path d="M 25 -55 L 9 -55 L 11 -22 L 25 -26 Z" fill="#9DE0BE" stroke="#18181B" strokeWidth="3" />
        </g>
      )}

      {variant === 'estrella' && (
        <path
          d="M 0 -55 L 4.5 -45 L 15 -44 L 7 -37 L 9 -26 L 0 -31 L -9 -26 L -7 -37 L -15 -44 L -4.5 -45 Z"
          fill="#FFD21F"
          stroke="#18181B"
          strokeWidth="2.8"
        />
      )}

      {/* Expressive Monkey Head */}
      <MonkeyFaceBase
        profile={profile}
        airborne={airborne}
        laughing={laughing}
        blink={blink}
      />
    </g>
  );
});

export const MonkeyHeadIcon = memo(function MonkeyHeadIcon({
  variant,
  className = 'w-14 h-14',
}: {
  variant: MonkeyVariantId;
  className?: string;
}) {
  const profile = getMonkeyProfile(variant);
  return (
    <svg viewBox="-66 -156 132 104" className={`${className} shrink-0`} aria-hidden="true">
      <MonkeyFaceBase
        profile={profile}
        airborne={false}
        laughing={variant === 'estrella'}
        blink={false}
      />
    </svg>
  );
});
