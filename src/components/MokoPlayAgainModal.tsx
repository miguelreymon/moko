import { useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, Trophy } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';

export const MOKO_VICTORY_ART_SRC = '/assets/moko-victory.webp';
const MOKO_VICTORY_ART_FALLBACK_SRC = '/assets/aistudio/Pantalla_de_victoria__Genial__65e4db36.png';

let preloadedVictoryImg: HTMLImageElement | null = null;
export function preloadMokoVictoryArt(): void {
  if (typeof window === 'undefined' || preloadedVictoryImg) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = MOKO_VICTORY_ART_SRC;
  preloadedVictoryImg = img;
}

interface MokoPlayAgainModalProps {
  scoreText: string;
  scoreLabel?: string;
  rightLabel?: string;
  rightValue: string;
  onYes: () => void;
  onNo: () => void;
  compact?: boolean;
}

const ART_W = 1536;
const ART_H = 1024;
const ART_RATIO = ART_W / ART_H;

function computeStageSize(compact: boolean): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return compact ? { width: 390, height: 260 } : { width: 560, height: 373 };
  }
  const vw = Math.max(240, window.innerWidth - (compact ? 24 : 40));
  const vh = Math.max(180, window.innerHeight - (compact ? 24 : 40));
  const maxW = compact ? Math.min(vw, 390) : Math.min(vw, 560);
  const maxH = vh * (compact ? 0.58 : 0.64);
  const width = Math.max(230, Math.min(maxW, maxH * ART_RATIO));
  const height = width / ART_RATIO;
  return {
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function MokoPlayAgainModal({
  scoreText,
  scoreLabel = 'Puntuación',
  rightLabel = 'Récord',
  rightValue,
  onYes,
  onNo,
  compact = false,
}: MokoPlayAgainModalProps) {
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(() =>
    computeStageSize(compact),
  );
  const [artworkSrc, setArtworkSrc] = useState(MOKO_VICTORY_ART_SRC);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    preloadMokoVictoryArt();
    soundFx.playVictoryPopup();
  }, []);

  useEffect(() => {
    const updateSize = () => setStageSize(computeStageSize(compact));
    updateSize();
    window.addEventListener('resize', updateSize);
    window.addEventListener('orientationchange', updateSize);
    document.addEventListener('fullscreenchange', updateSize);
    return () => {
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('orientationchange', updateSize);
      document.removeEventListener('fullscreenchange', updateSize);
    };
  }, [compact]);

  const isCompact = stageSize.width < 460;
  const isMedium = !isCompact && stageSize.width < 700;
  const longScore = scoreText.length > 5;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="¡Genial! ¿Jugar otra vez?"
      className="fixed inset-0 z-[90] bg-[#061529]/72 flex items-center justify-center p-2 sm:p-4 select-none animate-victory-fade"
    >
      {/* Ambient celebratory radial aura behind modal (no CSS blur filter so Smart TV WebGL layers stay intact) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute rounded-full"
        style={{
          width: `${Math.round(stageSize.width * 1.15)}px`,
          height: `${Math.round(stageSize.width * 1.15)}px`,
          background:
            'radial-gradient(circle, rgba(250,204,21,0.34) 0%, rgba(56,189,248,0.20) 45%, rgba(6,21,41,0) 72%)',
        }}
      />

      <div
        style={{
          width: `${stageSize.width}px`,
          height: `${stageSize.height}px`,
        }}
        className="relative shrink-0 animate-victory-pop"
      >
        {/* Subtle animated celebration sparkles around the crown & mascots */}
        <Sparkles
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-[14%] w-6 h-6 sm:w-8 sm:h-8 text-[#FDE047] animate-victory-sparkle"
        />
        <Sparkles
          aria-hidden="true"
          style={{ animationDelay: '-0.85s' }}
          className="pointer-events-none absolute top-[6%] right-[12%] w-5 h-5 sm:w-7 sm:h-7 text-[#38BDF8] animate-victory-sparkle"
        />

        {!imgError ? (
          <>
            <img
              src={artworkSrc}
              alt="¡Genial! ¿Jugar otra vez?"
              width={ART_W}
              height={ART_H}
              loading="eager"
              decoding="sync"
              referrerPolicy="no-referrer"
              onError={() => {
                if (artworkSrc !== MOKO_VICTORY_ART_FALLBACK_SRC) {
                  setArtworkSrc(MOKO_VICTORY_ART_FALLBACK_SRC);
                } else {
                  setImgError(true);
                }
              }}
              className="block w-full h-full object-fill pointer-events-none select-none"
              draggable={false}
            />

            {/* Left Stat Card Overlay */}
            <div
              style={{
                left: `${(255 / ART_W) * 100}%`,
                top: `${(512 / ART_H) * 100}%`,
                width: `${(506 / ART_W) * 100}%`,
                height: `${(156 / ART_H) * 100}%`,
              }}
              className={`pointer-events-none absolute ${
                isCompact
                  ? 'rounded-[11px] border-[2px] px-1.5 gap-1.5'
                  : isMedium
                    ? 'rounded-[16px] border-[2px] px-3 gap-2.5'
                    : 'rounded-[24px] border-[3px] px-4 gap-3.5'
              } bg-gradient-to-b from-[#FFFDF7] to-[#FFF6DA] border-[#F6C343] shadow-[inset_0_2px_0_rgba(255,255,255,0.9),0_3px_0_rgba(217,119,6,0.2)] flex items-center justify-center`}
            >
              <div
                className={`${
                  isCompact
                    ? 'w-6 h-6 rounded-lg'
                    : isMedium
                      ? 'w-9 h-9 rounded-xl'
                      : 'w-12 h-12 rounded-2xl'
                } bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-2 border-white shadow-[0_3px_0_#B45309] flex items-center justify-center shrink-0`}
              >
                <Trophy
                  className={
                    isCompact
                      ? 'w-3.5 h-3.5 text-[#78350F]'
                      : isMedium
                        ? 'w-5 h-5 text-[#78350F]'
                        : 'w-7 h-7 text-[#78350F]'
                  }
                />
              </div>
              <div className={`min-w-0 ${isCompact ? 'text-center' : 'text-left'}`}>
                <div
                  className={`font-cartoon ${
                    isCompact ? 'text-[9px]' : isMedium ? 'text-xs' : 'text-sm'
                  } font-bold text-[#0033AA] leading-none truncate`}
                >
                  {scoreLabel}
                </div>
                <div
                  className={`font-cartoon ${
                    isCompact
                      ? longScore
                        ? 'text-xs'
                        : 'text-sm'
                      : isMedium
                        ? longScore
                          ? 'text-base'
                          : 'text-xl'
                        : longScore
                          ? 'text-2xl'
                          : 'text-3xl'
                  } font-extrabold text-[#002277] leading-tight tabular-nums truncate`}
                >
                  {scoreText}
                </div>
              </div>
            </div>

            {/* Right Stat Card Overlay */}
            <div
              style={{
                left: `${(786 / ART_W) * 100}%`,
                top: `${(512 / ART_H) * 100}%`,
                width: `${(494 / ART_W) * 100}%`,
                height: `${(156 / ART_H) * 100}%`,
              }}
              className={`pointer-events-none absolute ${
                isCompact
                  ? 'rounded-[11px] border-[2px] px-1.5 gap-1.5'
                  : isMedium
                    ? 'rounded-[16px] border-[2px] px-3 gap-2.5'
                    : 'rounded-[24px] border-[3px] px-4 gap-3.5'
              } bg-gradient-to-b from-[#FFFDF7] to-[#FFF6DA] border-[#F6C343] shadow-[inset_0_2px_0_rgba(255,255,255,0.9),0_3px_0_rgba(217,119,6,0.2)] flex items-center justify-center`}
            >
              <div
                className={`${
                  isCompact
                    ? 'w-6 h-6 rounded-lg'
                    : isMedium
                      ? 'w-9 h-9 rounded-xl'
                      : 'w-12 h-12 rounded-2xl'
                } bg-gradient-to-b from-[#38BDF8] to-[#0284C7] border-2 border-white shadow-[0_3px_0_#0369A1] flex items-center justify-center shrink-0`}
              >
                <ShieldCheck
                  className={
                    isCompact
                      ? 'w-3.5 h-3.5 text-white'
                      : isMedium
                        ? 'w-5 h-5 text-white'
                        : 'w-7 h-7 text-white'
                  }
                />
              </div>
              <div className={`min-w-0 ${isCompact ? 'text-center' : 'text-left'}`}>
                <div
                  className={`font-cartoon ${
                    isCompact ? 'text-[9px]' : isMedium ? 'text-xs' : 'text-sm'
                  } font-bold text-[#0033AA] leading-none truncate`}
                >
                  {rightLabel}
                </div>
                <div
                  className={`font-cartoon ${
                    isCompact ? 'text-sm' : isMedium ? 'text-xl' : 'text-3xl'
                  } font-extrabold text-[#002277] leading-tight tabular-nums truncate`}
                >
                  {rightValue}
                </div>
              </div>
            </div>

            {/* Green "Sí" Button */}
            <button
              type="button"
              onClick={onYes}
              aria-label="Sí, jugar otra vez"
              style={{
                left: `${(318 / ART_W) * 100}%`,
                top: `${(805 / ART_H) * 100}%`,
                width: `${(442 / ART_W) * 100}%`,
                height: `${(145 / ART_H) * 100}%`,
              }}
              className="absolute rounded-full bg-transparent hover:bg-white/20 hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
            />

            {/* Red "No" Button */}
            <button
              type="button"
              onClick={onNo}
              aria-label="No, volver al menú"
              style={{
                left: `${(780 / ART_W) * 100}%`,
                top: `${(805 / ART_H) * 100}%`,
                width: `${(438 / ART_W) * 100}%`,
                height: `${(145 / ART_H) * 100}%`,
              }}
              className="absolute rounded-full bg-transparent hover:bg-white/20 hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
            />
          </>
        ) : (
          /* Fallback if artwork fails to load */
          <div className="w-full h-full bg-[#FFFDF8] text-slate-900 border-[6px] border-[#0055FF] rounded-[36px] p-6 sm:p-8 flex flex-col items-center justify-between text-center shadow-[0_14px_0_#002280]">
            <div className="font-cartoon text-4xl sm:text-5xl font-extrabold text-[#F97316]">
              ¡Genial!
            </div>
            <div className="grid grid-cols-2 gap-4 w-full max-w-lg">
              <div className="rounded-2xl bg-[#FFF6DA] border-2 border-[#F6C343] p-4">
                <div className="font-cartoon text-sm font-bold text-[#0033AA]">{scoreLabel}</div>
                <div className="font-cartoon text-3xl font-extrabold text-[#002277]">{scoreText}</div>
              </div>
              <div className="rounded-2xl bg-[#FFF6DA] border-2 border-[#F6C343] p-4">
                <div className="font-cartoon text-sm font-bold text-[#0033AA]">{rightLabel}</div>
                <div className="font-cartoon text-3xl font-extrabold text-[#002277]">{rightValue}</div>
              </div>
            </div>
            <div className="w-full max-w-lg space-y-3">
              <div className="font-cartoon text-2xl font-bold text-[#0033AA]">¿Jugar otra vez?</div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onYes}
                  className="h-14 rounded-full bg-gradient-to-b from-lime-400 to-green-600 text-white font-cartoon text-2xl font-bold border-4 border-white shadow-[0_5px_0_#15803D] cursor-pointer"
                >
                  Sí
                </button>
                <button
                  type="button"
                  onClick={onNo}
                  className="h-14 rounded-full bg-gradient-to-b from-rose-400 to-red-600 text-white font-cartoon text-2xl font-bold border-4 border-white shadow-[0_5px_0_#991B1B] cursor-pointer"
                >
                  No
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
