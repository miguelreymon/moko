interface GameCountdownOverlayProps {
  seconds: number | null;
  title?: string;
}

export function GameCountdownOverlay({
  seconds,
  title = '¡Prepárate frente a la cámara!',
}: GameCountdownOverlayProps) {
  if (seconds === null) return null;

  return (
    <div className="fixed inset-0 z-40 pointer-events-none flex flex-col items-center justify-center bg-[#061529]/55 p-4">
      <div className="bg-white/95 border-[5px] border-[#0055FF] rounded-3xl px-6 py-2.5 shadow-[0_8px_0_#002B80] mb-5">
        <p className="font-cartoon text-lg sm:text-2xl font-extrabold text-[#0033AA] tracking-wide text-center">
          {title}
        </p>
      </div>
      <div
        key={seconds}
        className="w-32 h-32 sm:w-44 sm:h-44 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[6px] border-white shadow-[0_14px_0_#B45309,0_22px_40px_rgba(0,0,0,0.45)] flex items-center justify-center animate-[pulse_0.65s_ease-in-out_infinite]"
      >
        <span className="font-cartoon text-7xl sm:text-8xl font-black text-[#0033AA] tabular-nums drop-shadow-[0_3px_0_#FFFFFF]">
          {seconds}
        </span>
      </div>
    </div>
  );
}
