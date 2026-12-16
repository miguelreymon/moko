import { ShieldCheck, Trophy } from 'lucide-react';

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

export function MokoPlayAgainModal({
  scoreText,
  scoreLabel = 'Puntuación',
  rightLabel = 'Récord',
  rightValue,
  onYes,
  onNo,
  compact = false,
}: MokoPlayAgainModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-[#061529]/80 flex flex-col items-center justify-center p-2 sm:p-4 select-none">
      <div
        className={`relative w-full ${
          compact ? 'max-w-xl' : 'max-w-4xl'
        } max-h-[92dvh] aspect-[1536/1024]`}
      >
        <img
          src="/assets/aistudio/Pantalla_de_victoria__Genial__65e4db36.png"
          alt="¡Genial! ¿Jugar otra vez?"
          className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none drop-shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
          draggable={false}
        />

        {/* Left Stat Card Overlay (replaces static Trophy / Puntuación inside orange frame) */}
        <div
          style={{
            left: `${(255 / ART_W) * 100}%`,
            top: `${(512 / ART_H) * 100}%`,
            width: `${(506 / ART_W) * 100}%`,
            height: `${(156 / ART_H) * 100}%`,
          }}
          className="pointer-events-none absolute rounded-[14px] sm:rounded-[26px] bg-gradient-to-b from-[#FFFDF7] to-[#FFF6DA] border-[2px] sm:border-[3px] border-[#F6C343] shadow-[inset_0_2px_0_rgba(255,255,255,0.9),0_3px_0_rgba(217,119,6,0.2)] px-2 sm:px-5 flex items-center justify-center gap-2 sm:gap-4"
        >
          <div className="w-8 h-8 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-2 border-white shadow-[0_3px_0_#B45309] flex items-center justify-center shrink-0">
            <Trophy className="w-4 h-4 sm:w-8 sm:h-8 text-[#78350F]" />
          </div>
          <div className="min-w-0 text-center sm:text-left">
            <div className="font-cartoon text-[10px] sm:text-base font-bold text-[#0033AA] leading-none truncate">
              {scoreLabel}
            </div>
            <div className="font-cartoon text-base sm:text-4xl font-extrabold text-[#002277] leading-tight tabular-nums truncate">
              {scoreText}
            </div>
          </div>
        </div>

        {/* Right Stat Card Overlay (replaces static Coin / Monedas inside orange frame) */}
        <div
          style={{
            left: `${(786 / ART_W) * 100}%`,
            top: `${(512 / ART_H) * 100}%`,
            width: `${(494 / ART_W) * 100}%`,
            height: `${(156 / ART_H) * 100}%`,
          }}
          className="pointer-events-none absolute rounded-[14px] sm:rounded-[26px] bg-gradient-to-b from-[#FFFDF7] to-[#FFF6DA] border-[2px] sm:border-[3px] border-[#F6C343] shadow-[inset_0_2px_0_rgba(255,255,255,0.9),0_3px_0_rgba(217,119,6,0.2)] px-2 sm:px-5 flex items-center justify-center gap-2 sm:gap-4"
        >
          <div className="w-8 h-8 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] border-2 border-white shadow-[0_3px_0_#0369A1] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 sm:w-8 sm:h-8 text-white" />
          </div>
          <div className="min-w-0 text-center sm:text-left">
            <div className="font-cartoon text-[10px] sm:text-base font-bold text-[#0033AA] leading-none truncate">
              {rightLabel}
            </div>
            <div className="font-cartoon text-base sm:text-4xl font-extrabold text-[#002277] leading-tight tabular-nums truncate">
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
          className="absolute rounded-full bg-transparent hover:bg-white/15 active:translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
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
          className="absolute rounded-full bg-transparent hover:bg-white/15 active:translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
        />
      </div>
    </div>
  );
}
