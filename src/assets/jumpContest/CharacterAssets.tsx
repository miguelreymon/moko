import React, { memo } from 'react';

export interface CharacterAnimPose {
  yOffset: number; // px above ground
  scaleX: number;
  scaleY: number;
  airborne: boolean;
  tiltDeg: number;
  laughing: boolean;
  blink: boolean;
}

export const BlueSpikyCharacter = memo(function BlueSpikyCharacter({
  x,
  baseY,
  pose,
}: {
  x: number;
  baseY: number;
  pose: CharacterAnimPose;
}) {
  const { yOffset, scaleX, scaleY, airborne, tiltDeg, laughing, blink } = pose;
  const footLift = airborne ? -12 : 0;
  const armAngle = airborne ? -28 : 16;

  return (
    <g
      transform={`translate(${x}, ${baseY - yOffset}) rotate(${tiltDeg}) scale(${scaleX}, ${scaleY})`}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {/* Comic Jump Action Lines above head */}
      {airborne && (
        <g transform="translate(0, -164)">
          <line x1="-34" y1="-10" x2="-46" y2="-38" stroke="#FFFFFF" strokeWidth="8" />
          <line x1="-4" y1="-16" x2="-6" y2="-48" stroke="#FFFFFF" strokeWidth="8" />
          <line x1="26" y1="-10" x2="38" y2="-36" stroke="#FFFFFF" strokeWidth="8" />
        </g>
      )}

      {/* White Sticker Silhouette Outline */}
      <g transform="scale(1.06)">
        <path
          d="M 0 -144 L 24 -116 L 62 -128 L 54 -88 L 88 -66 L 58 -36 L 74 0 L 34 -4 L 0 18 L -34 -4 L -74 0 L -58 -36 L -88 -66 L -54 -88 L -62 -128 L -24 -116 Z"
          fill="#FFFFFF"
        />
      </g>

      {/* Left Arm */}
      <g transform={`translate(-66, -64) rotate(${armAngle})`}>
        <ellipse cx="-24" cy="0" rx="26" ry="12" fill="#0055FF" stroke="#FFFFFF" strokeWidth="3.5" />
        <circle cx="-46" cy="-5" r="7" fill="#0055FF" />
        <circle cx="-48" cy="4" r="7" fill="#0055FF" />
      </g>

      {/* Right Arm */}
      <g transform={`translate(66, -64) rotate(${-armAngle})`}>
        <ellipse cx="24" cy="0" rx="26" ry="12" fill="#0055FF" stroke="#FFFFFF" strokeWidth="3.5" />
        <circle cx="46" cy="-5" r="7" fill="#0055FF" />
        <circle cx="48" cy="4" r="7" fill="#0055FF" />
      </g>

      {/* Legs & Bouncy Shoes */}
      <g transform={`translate(-34, ${-4 + footLift}) rotate(${airborne ? 18 : 0})`}>
        <ellipse cx="0" cy="14" rx="24" ry="15" fill="#0044CC" stroke="#FFFFFF" strokeWidth="3.5" />
      </g>
      <g transform={`translate(34, ${-4 + footLift}) rotate(${airborne ? -18 : 0})`}>
        <ellipse cx="0" cy="14" rx="24" ry="15" fill="#0044CC" stroke="#FFFFFF" strokeWidth="3.5" />
      </g>

      {/* Main Blue Spiky Body */}
      <path
        d="M 0 -144 L 24 -116 L 62 -128 L 54 -88 L 88 -66 L 58 -36 L 74 0 L 34 -4 L 0 18 L -34 -4 L -74 0 L -58 -36 L -88 -66 L -54 -88 L -62 -128 L -24 -116 Z"
        fill="#0055FF"
      />
      {/* Highlight sheen */}
      <path
        d="M -24 -102 Q 0 -116 24 -102"
        fill="none"
        stroke="#3B82F6"
        strokeWidth="8"
        opacity="0.55"
      />

      {/* Big Expressive Eyes */}
      {blink ? (
        <>
          <path d="M -30 -70 Q -18 -82 -6 -70" fill="none" stroke="#0B132B" strokeWidth="5.5" />
          <path d="M 6 -70 Q 18 -82 30 -70" fill="none" stroke="#0B132B" strokeWidth="5.5" />
        </>
      ) : (
        <>
          <ellipse cx="-18" cy="-70" rx="14" ry="17" fill="#FFFFFF" />
          <ellipse cx="18" cy="-70" rx="14" ry="17" fill="#FFFFFF" />
          <circle cx="-15" cy={airborne ? -74 : -69} r="8.5" fill="#0B132B" />
          <circle cx="15" cy={airborne ? -74 : -69} r="8.5" fill="#0B132B" />
          <circle cx="-18" cy={airborne ? -77 : -72} r="3" fill="#FFFFFF" />
          <circle cx="12" cy={airborne ? -77 : -72} r="3" fill="#FFFFFF" />
        </>
      )}

      {/* Happy Laughing Mouth */}
      <g transform="translate(0, -40)">
        <path
          d={
            laughing || airborne
              ? 'M -20 -4 Q 0 2 20 -4 C 22 18 -22 18 -20 -4 Z'
              : 'M -15 -2 Q 0 1 15 -2 C 16 12 -16 12 -15 -2 Z'
          }
          fill="#0B132B"
        />
        <ellipse cx="0" cy="8" rx="9" ry="5.5" fill="#EF4444" />
      </g>
    </g>
  );
});

export const RedCloudCharacter = memo(function RedCloudCharacter({
  x,
  baseY,
  pose,
}: {
  x: number;
  baseY: number;
  pose: CharacterAnimPose;
}) {
  const { yOffset, scaleX, scaleY, airborne, tiltDeg, laughing, blink } = pose;
  const footLift = airborne ? -12 : 0;
  const armAngle = airborne ? -26 : 16;

  return (
    <g
      transform={`translate(${x}, ${baseY - yOffset}) rotate(${tiltDeg}) scale(${scaleX}, ${scaleY})`}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {/* Golden Comic Jump Action Lines above head */}
      {airborne && (
        <g transform="translate(0, -158)">
          <line x1="-26" y1="-10" x2="-34" y2="-38" stroke="#FDE047" strokeWidth="8" />
          <line x1="0" y1="-14" x2="0" y2="-46" stroke="#FDE047" strokeWidth="8" />
          <line x1="26" y1="-10" x2="34" y2="-38" stroke="#FDE047" strokeWidth="8" />
        </g>
      )}

      {/* White Sticker Silhouette Outline */}
      <g transform="scale(1.06)">
        <circle cx="-42" cy="-86" r="36" fill="#FFFFFF" />
        <circle cx="0" cy="-104" r="40" fill="#FFFFFF" />
        <circle cx="42" cy="-86" r="36" fill="#FFFFFF" />
        <circle cx="-54" cy="-42" r="36" fill="#FFFFFF" />
        <circle cx="54" cy="-42" r="36" fill="#FFFFFF" />
        <circle cx="-24" cy="-22" r="34" fill="#FFFFFF" />
        <circle cx="24" cy="-22" r="34" fill="#FFFFFF" />
      </g>

      {/* Left Arm */}
      <g transform={`translate(-74, -56) rotate(${armAngle})`}>
        <ellipse cx="-22" cy="0" rx="24" ry="12" fill="#F03A17" stroke="#FFFFFF" strokeWidth="3.5" />
        <circle cx="-42" cy="-5" r="6.5" fill="#F03A17" />
        <circle cx="-44" cy="4" r="6.5" fill="#F03A17" />
      </g>

      {/* Right Arm */}
      <g transform={`translate(74, -56) rotate(${-armAngle})`}>
        <ellipse cx="22" cy="0" rx="24" ry="12" fill="#F03A17" stroke="#FFFFFF" strokeWidth="3.5" />
        <circle cx="42" cy="-5" r="6.5" fill="#F03A17" />
        <circle cx="44" cy="4" r="6.5" fill="#F03A17" />
      </g>

      {/* Legs & Bouncy Feet */}
      <g transform={`translate(-34, ${-2 + footLift}) rotate(${airborne ? 18 : 0})`}>
        <ellipse cx="0" cy="14" rx="24" ry="15" fill="#DC2626" stroke="#FFFFFF" strokeWidth="3.5" />
      </g>
      <g transform={`translate(34, ${-2 + footLift}) rotate(${airborne ? -18 : 0})`}>
        <ellipse cx="0" cy="14" rx="24" ry="15" fill="#DC2626" stroke="#FFFFFF" strokeWidth="3.5" />
      </g>

      {/* Fluffy Scalloped Red Cloud Body */}
      <g fill="#F03A17">
        <circle cx="-42" cy="-86" r="36" />
        <circle cx="0" cy="-104" r="40" />
        <circle cx="42" cy="-86" r="36" />
        <circle cx="-54" cy="-42" r="36" />
        <circle cx="54" cy="-42" r="36" />
        <circle cx="-24" cy="-22" r="34" />
        <circle cx="24" cy="-22" r="34" />
        <ellipse cx="0" cy="-58" rx="56" ry="44" />
      </g>

      {/* Big Expressive Eyes */}
      {blink ? (
        <>
          <path d="M -30 -68 Q -18 -80 -6 -68" fill="none" stroke="#0B132B" strokeWidth="5.5" />
          <path d="M 6 -68 Q 18 -80 30 -68" fill="none" stroke="#0B132B" strokeWidth="5.5" />
        </>
      ) : (
        <>
          <ellipse cx="-18" cy="-68" rx="14" ry="17" fill="#FFFFFF" />
          <ellipse cx="18" cy="-68" rx="14" ry="17" fill="#FFFFFF" />
          <circle cx="-15" cy={airborne ? -72 : -67} r="8.5" fill="#0B132B" />
          <circle cx="15" cy={airborne ? -72 : -67} r="8.5" fill="#0B132B" />
          <circle cx="-18" cy={airborne ? -75 : -70} r="3" fill="#FFFFFF" />
          <circle cx="12" cy={airborne ? -75 : -70} r="3" fill="#FFFFFF" />
        </>
      )}

      {/* Silly Surprised / Laughing Mouth */}
      <g transform="translate(0, -34)">
        <ellipse
          cx="0"
          cy="2"
          rx={laughing || airborne ? 15 : 12}
          ry={laughing || airborne ? 13 : 9}
          fill="#0B132B"
        />
        <ellipse cx="0" cy="7" rx="8" ry="5" fill="#F87171" />
      </g>
    </g>
  );
});

export const BlueHudHead = memo(function BlueHudHead({
  className = 'w-16 h-14 sm:w-20 sm:h-16',
}: {
  className?: string;
} = {}) {
  return (
    <svg viewBox="0 0 110 90" className={`${className} shrink-0`} aria-hidden="true">
      <path
        d="M 55 6 L 68 24 L 90 18 L 84 42 L 104 56 L 86 72 L 94 86 L 16 86 L 24 72 L 6 56 L 26 42 L 20 18 L 42 24 Z"
        fill="#0055FF"
        stroke="#FFFFFF"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <ellipse cx="44" cy="48" rx="8.5" ry="10.5" fill="#FFFFFF" />
      <ellipse cx="66" cy="48" rx="8.5" ry="10.5" fill="#FFFFFF" />
      <circle cx="46" cy="49" r="5" fill="#0B132B" />
      <circle cx="64" cy="49" r="5" fill="#0B132B" />
      <path d="M 45 66 Q 55 76 65 66 Z" fill="#0B132B" />
      <ellipse cx="55" cy="70" rx="5" ry="3" fill="#EF4444" />
      <ellipse cx="26" cy="82" rx="10" ry="7" fill="#0055FF" stroke="#FFFFFF" strokeWidth="3" />
      <ellipse cx="84" cy="82" rx="10" ry="7" fill="#0055FF" stroke="#FFFFFF" strokeWidth="3" />
    </svg>
  );
});

export const RedHudHead = memo(function RedHudHead({
  className = 'w-16 h-14 sm:w-20 sm:h-16',
}: {
  className?: string;
} = {}) {
  return (
    <svg viewBox="0 0 110 90" className={`${className} shrink-0`} aria-hidden="true">
      <g fill="#F03A17" stroke="#FFFFFF" strokeWidth="4">
        <circle cx="32" cy="36" r="20" />
        <circle cx="55" cy="26" r="22" />
        <circle cx="78" cy="36" r="20" />
        <circle cx="24" cy="60" r="20" />
        <circle cx="86" cy="60" r="20" />
        <rect x="24" y="42" width="62" height="38" rx="18" stroke="none" />
      </g>
      <ellipse cx="44" cy="49" rx="8.5" ry="10.5" fill="#FFFFFF" />
      <ellipse cx="66" cy="49" rx="8.5" ry="10.5" fill="#FFFFFF" />
      <circle cx="46" cy="50" r="5" fill="#0B132B" />
      <circle cx="64" cy="50" r="5" fill="#0B132B" />
      <ellipse cx="55" cy="68" rx="7.5" ry="6.5" fill="#0B132B" />
      <ellipse cx="55" cy="71" rx="4.5" ry="2.5" fill="#F87171" />
    </svg>
  );
});
