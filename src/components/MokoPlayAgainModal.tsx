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

const ART_W = 1672;
const ART_H = 941;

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
          compact ? 'max-w-3xl' : 'max-w-5xl'
        } aspect-[1672/941] rounded-[24px] sm:rounded-[36px] overflow-hidden border-[3px] sm:border-4 border-white/85 shadow-[0_20px_60px_rgba(0,0,0,0.65)] bg-[#0E74E8]`}
      >
        <img
          src="/assets/aistudio/Ventana_de_victoria_colorida_de_MOKO_8ca5f396.png"
          alt="¡Genial! ¿Jugar otra vez?"
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
          draggable={false}
        />

        {/* Left Stat Card Overlay (replaces static "1250" with real score) */}
        <div
          style={{
            left: `${(348 / ART_W) * 100}%`,
            top: `${(415 / ART_H) * 100}%`,
            width: `${(478 / ART_W) * 100}%`,
            height: `${(144 / ART_H) * 100}%`,
          }}
          className="pointer-events-none absolute rounded-[14px] sm:rounded-[26px] bg-gradient-to-b from-[#FFFDF7] to-[#FFF6DA] border-[2px] sm:border-[3px] border-[#F6C343] shadow-[inset_0_2px_0_rgba(255,255,255,0.9),0_3px_0_rgba(217,119,6,0.22)] px-2 sm:px-5 flex items-center justify-center gap-2 sm:gap-4"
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

        {/* Right Stat Card Overlay (replaces static "Monedas +50" with Goalkeeper Record / Saves stat) */}
        <div
          style={{
            left: `${(846 / ART_W) * 100}%`,
            top: `${(415 / ART_H) * 100}%`,
            width: `${(478 / ART_W) * 100}%`,
            height: `${(144 / ART_H) * 100}%`,
          }}
          className="pointer-events-none absolute rounded-[14px] sm:rounded-[26px] bg-gradient-to-b from-[#FFFDF7] to-[#FFF6DA] border-[2px] sm:border-[3px] border-[#F6C343] shadow-[inset_0_2px_0_rgba(255,255,255,0.9),0_3px_0_rgba(217,119,6,0.22)] px-2 sm:px-5 flex items-center justify-center gap-2 sm:gap-4"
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

        {/* Top-Right Close (X) Button */}
        <button
          type="button"
          onClick={onNo}
          aria-label="Cerrar y volver al menú"
          style={{
            left: `${(1394 / ART_W) * 100}%`,
            top: `${(64 / ART_H) * 100}%`,
            width: `${(124 / ART_W) * 100}%`,
            height: `${(124 / ART_H) * 100}%`,
          }}
          className="absolute rounded-full bg-transparent hover:bg-white/15 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
        />

        {/* Green "Sí" Button */}
        <button
          type="button"
          onClick={onYes}
          aria-label="Sí, jugar otra vez"
          style={{
            left: `${(398 / ART_W) * 100}%`,
            top: `${(716 / ART_H) * 100}%`,
            width: `${(422 / ART_W) * 100}%`,
            height: `${(122 / ART_H) * 100}%`,
          }}
          className="absolute rounded-full bg-transparent hover:bg-white/15 active:translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
        />

        {/* Red "No" Button */}
        <button
          type="button"
          onClick={onNo}
          aria-label="No, volver al menú"
          style={{
            left: `${(852 / ART_W) * 100}%`,
            top: `${(716 / ART_H) * 100}%`,
            width: `${(420 / ART_W) * 100}%`,
            height: `${(122 / ART_H) * 100}%`,
          }}
          className="absolute rounded-full bg-transparent hover:bg-white/15 active:translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#FDE047] transition-all cursor-pointer"
        />
      </div>

      <div className="mt-2 sm:mt-3 bg-[#061529]/85 border border-white/25 rounded-full px-4 py-1.5 text-[11px] sm:text-xs font-bold text-sky-100 shadow-lg text-center">
        🎤 Di <strong>«Sí»</strong> para volver a jugar o <strong>«No»</strong> para salir al menú
      </div>
    </div>
  );
}
