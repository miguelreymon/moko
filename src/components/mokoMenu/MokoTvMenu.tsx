import { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Gamepad2,
  Maximize2,
  Minimize2,
  Play,
  QrCode,
  RefreshCw,
  Settings,
  Star,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { GameId, RoomPresence } from '../../types/game';
import {
  clearMokoProgress,
  loadMokoProgress,
  MOKO_ACHIEVEMENTS,
  MOKO_GAME_LABELS,
  type MokoProgressState,
} from '../../utils/mokoProgress';
import {
  MokoBrandLogo,
  MokoCardIllustration,
  MokoMascotsPeeking,
} from './MokoMenuArt';

interface MokoMenuCard {
  gameId: GameId;
  title: string;
  ribbon: 'blue' | 'red';
}

const MENU_CARDS: MokoMenuCard[] = [
  { gameId: 'speed-run-3d', title: 'SPEED RUN', ribbon: 'blue' },
  { gameId: 'fruit-catcher', title: 'CAZAFRUTAS', ribbon: 'red' },
  { gameId: 'super-goalkeeper', title: 'SÚPER PORTERO', ribbon: 'blue' },
  { gameId: 'dont-get-caught', title: 'QUE NO TE PILLE', ribbon: 'red' },
  { gameId: 'moko-dance', title: 'MOKO DANCE', ribbon: 'blue' },
  { gameId: 'tournaments', title: 'TORNEOS', ribbon: 'red' },
];

type ActiveModal = 'none' | 'settings' | 'records' | 'achievements';

interface MokoTvMenuProps {
  roomCode: string;
  transport: 'ws' | 'p2p';
  presence: RoomPresence;
  qrDataUrl: string;
  mobileJoinUrl: string;
  playerCount: 1 | 2;
  muted: boolean;
  isFullscreen: boolean;
  onPlayerCountChange: (count: 1 | 2) => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
  onRecalibrateMobile: () => void;
  onLaunchGame: (gameId: GameId) => void;
  onBackHome: () => void;
}

export function MokoTvMenu({
  roomCode,
  transport,
  presence,
  qrDataUrl,
  mobileJoinUrl,
  playerCount,
  muted,
  isFullscreen,
  onPlayerCountChange,
  onToggleMute,
  onToggleFullscreen,
  onRecalibrateMobile,
  onLaunchGame,
  onBackHome,
}: MokoTvMenuProps) {
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [modal, setModal] = useState<ActiveModal>('none');
  const [progress, setProgress] = useState<MokoProgressState>(() => loadMokoProgress());

  // Refresh progress whenever opening records/achievements modals
  useEffect(() => {
    if (modal === 'records' || modal === 'achievements') {
      setProgress(loadMokoProgress());
    }
  }, [modal]);

  // Smart TV D-Pad & Keyboard arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modal !== 'none') {
        if (e.code === 'Escape' || e.code === 'Backspace') {
          setModal('none');
        }
        return;
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev + 1) % MENU_CARDS.length);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev - 1 + MENU_CARDS.length) % MENU_CARDS.length);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev + 3) % MENU_CARDS.length);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        setFocusedIdx((prev) => (prev - 3 + MENU_CARDS.length) % MENU_CARDS.length);
      } else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onLaunchGame(MENU_CARDS[focusedIdx].gameId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusedIdx, modal, onLaunchGame]);

  const unlockedCount = progress.unlockedAchievementIds.length;

  return (
    <div
      className="relative w-screen min-h-screen lg:h-screen overflow-x-hidden lg:overflow-hidden select-none flex flex-col justify-between"
      style={{
        background: 'linear-gradient(180deg, #1E96FF 0%, #5AC8FA 48%, #9DE0FF 78%, #65C41D 100%)',
      }}
    >
      {/* Sunny Cartoon World Backdrop */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Soft Sun Rays & Clouds */}
        <div
          className="absolute -top-20 left-1/4 w-96 h-96 rounded-full opacity-35"
          style={{
            background: 'radial-gradient(circle, #FEF08A 0%, transparent 70%)',
          }}
        />
        <div className="absolute top-12 left-[34%] w-36 h-12 rounded-full bg-white/55" />
        <div className="absolute top-6 right-[22%] w-44 h-14 rounded-full bg-white/55" />

        {/* Left Floating Island */}
        <svg
          viewBox="0 0 180 180"
          className="hidden md:block absolute left-0 top-[24%] w-32 lg:w-44 opacity-95"
          aria-hidden="true"
        >
          <path d="M12,72 L150,72 L124,148 L72,165 L24,126 Z" fill="#C26D2D" />
          <path d="M12,72 L78,72 L72,165 L24,126 Z" fill="#9A4E1A" />
          <rect x="6" y="54" width="152" height="26" rx="13" fill="#65C41D" />
          <circle cx="52" cy="40" r="22" fill="#22C55E" />
          <rect x="48" y="42" width="8" height="20" fill="#78350F" />
        </svg>

        {/* Right Floating Island + Fairytale Castle */}
        <svg
          viewBox="0 0 240 240"
          className="hidden md:block absolute right-0 top-[18%] w-40 lg:w-56 opacity-95"
          aria-hidden="true"
        >
          {/* Castle */}
          <rect x="76" y="64" width="88" height="62" fill="#E2E8F0" />
          <rect x="64" y="48" width="24" height="78" fill="#F1F5F9" />
          <rect x="152" y="48" width="24" height="78" fill="#F1F5F9" />
          <rect x="108" y="34" width="26" height="92" fill="#F8FAFC" />
          <polygon points="60,48 76,20 92,48" fill="#EC4899" />
          <polygon points="148,48 164,20 180,48" fill="#EC4899" />
          <polygon points="103,34 121,4 139,34" fill="#3B82F6" />
          <rect x="112" y="96" width="18" height="30" rx="9" fill="#92400E" />
          {/* Island base */}
          <path d="M36,126 L216,126 L188,205 L120,224 L58,185 Z" fill="#C26D2D" />
          <rect x="26" y="114" width="198" height="24" rx="12" fill="#65C41D" />
        </svg>

        {/* Bottom Fence & Lush Meadow */}
        <div
          className="absolute bottom-0 left-0 right-0 h-28"
          style={{
            background: 'linear-gradient(180deg, #84CC16 0%, #4D9C0E 100%)',
          }}
        />
        <div
          className="absolute bottom-24 left-0 right-0 h-8 opacity-90"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, #D97706 0px, #D97706 16px, transparent 16px, transparent 42px)',
          }}
        />
        <div className="absolute bottom-22 left-0 right-0 h-2 bg-[#B45309]" />
      </div>

      {/* Main Content Wrapper */}
      <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 pt-3 pb-5 flex-1 flex flex-col justify-between gap-3">
        {/* TOP HEADER ROW: MOKO Logo · Peeking Mascots · Speech Bubble */}
        <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-2">
          {/* Left: MOKO Brand Logo */}
          <div className="lg:col-span-4 flex justify-center lg:justify-start">
            <MokoBrandLogo className="w-[260px] sm:w-[320px] lg:w-[350px] h-auto" />
          </div>

          {/* Center: Blue & Red Mascots Peeking */}
          <div className="lg:col-span-5 flex justify-center -mb-6 sm:-mb-8 z-20 pointer-events-none">
            <MokoMascotsPeeking className="w-[250px] sm:w-[310px] lg:w-[340px] h-auto" />
          </div>

          {/* Right: Speech Bubble */}
          <div className="lg:col-span-3 flex justify-center lg:justify-end pb-2">
            <div className="relative bg-[#FFFBF0] border-4 border-white rounded-[28px] px-5 py-3 shadow-xl max-w-[290px] text-center">
              <p className="font-display font-extrabold text-[#0284C7] text-lg sm:text-xl leading-tight">
                ¡Hola peques!
                <br />
                ¿A qué jugamos hoy?
              </p>
              <div
                className="hidden lg:block absolute -left-3 bottom-3 w-5 h-5 bg-[#FFFBF0] rotate-45"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        {/* MAIN STAGE ROW: Green 3x2 Game Board (Left) + Right Glossy Sidebar Buttons */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center flex-1 min-h-0">
          {/* Green Board Frame (9 columns) */}
          <div className="lg:col-span-9 relative z-10 bg-gradient-to-b from-[#9AE629] via-[#76C817] to-[#4E9A0A] p-3 sm:p-4 rounded-[34px] border-4 border-[#BEF264] shadow-[0_14px_0_#3B7A07,0_22px_36px_rgba(15,23,42,0.35)]">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
              {MENU_CARDS.map((card, idx) => {
                const isFocused = focusedIdx === idx;
                const best = progress.records[card.gameId]?.bestScore ?? 0;

                return (
                  <button
                    key={card.gameId}
                    type="button"
                    onMouseEnter={() => setFocusedIdx(idx)}
                    onFocus={() => setFocusedIdx(idx)}
                    onClick={() => onLaunchGame(card.gameId)}
                    className={`group relative rounded-[24px] overflow-visible text-left transition-transform duration-150 cursor-pointer focus:outline-none ${
                      isFocused ? 'scale-[1.03] z-20' : 'hover:scale-[1.02]'
                    }`}
                  >
                    {/* Card Picture Box */}
                    <div
                      className={`relative aspect-[16/10] w-full rounded-[22px] overflow-hidden bg-sky-200 border-4 transition-all ${
                        isFocused
                          ? 'border-[#FEF08A] shadow-[0_0_24px_rgba(254,240,138,0.95)]'
                          : 'border-white shadow-lg'
                      }`}
                    >
                      <MokoCardIllustration gameId={card.gameId} />

                      {/* Optional quiet best score sticker in top-right if > 0 */}
                      {best > 0 && (
                        <span className="absolute top-2 right-2 bg-slate-950/75 text-amber-300 font-mono tabular-nums text-[11px] font-bold px-2 py-0.5 rounded-lg">
                          ★ {best}
                        </span>
                      )}

                      {/* Angled Colored Ribbon Banner */}
                      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 -rotate-2 w-[82%] pointer-events-none">
                        <div
                          className={`py-1.5 px-3 rounded-xl border-2 border-white/80 shadow-lg text-center ${
                            card.ribbon === 'blue'
                              ? 'bg-gradient-to-b from-[#2563EB] to-[#1D4ED8]'
                              : 'bg-gradient-to-b from-[#EF4444] to-[#B91C1C]'
                          }`}
                        >
                          <span className="font-display font-extrabold text-white text-sm sm:text-base tracking-wide drop-shadow whitespace-nowrap">
                            {card.title}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Bottom Glossy Circular Play Button */}
                    <div className="relative -mt-5 flex justify-center pointer-events-none">
                      <span
                        className={`w-10 h-10 rounded-full border-3 border-white shadow-lg flex items-center justify-center transition-transform group-hover:scale-110 ${
                          isFocused
                            ? 'bg-gradient-to-b from-[#38BDF8] to-[#0284C7]'
                            : 'bg-gradient-to-b from-[#2563EB] to-[#1E40AF]'
                        }`}
                      >
                        <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Sidebar Action Pills + Bottom Yellow Mascot Badge (3 columns) */}
          <div className="lg:col-span-3 flex flex-col justify-between gap-4 h-full py-1">
            <div className="space-y-3.5">
              {/* AJUSTES (Opens Room Code + Mobile Pairing + Settings) */}
              <button
                type="button"
                onClick={() => setModal('settings')}
                className="w-full h-16 px-5 rounded-full border-4 border-white bg-gradient-to-b from-[#C084FC] via-[#9333EA] to-[#6B21A8] shadow-[0_7px_0_#4C1D95,0_12px_20px_rgba(15,23,42,0.3)] hover:brightness-105 active:translate-y-1 transition-all flex items-center gap-3.5 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <Settings className="w-6 h-6 text-white" />
                </span>
                <div className="text-left min-w-0 flex-1">
                  <div className="font-display font-extrabold text-white text-xl leading-none tracking-wide">
                    AJUSTES
                  </div>
                  <div className="text-[11px] font-bold text-purple-100 mt-1 truncate">
                    {presence.mobileConnected
                      ? `Móvil vinculado (${roomCode})`
                      : `Código móvil: ${roomCode}`}
                  </div>
                </div>
              </button>

              {/* RÉCORDS */}
              <button
                type="button"
                onClick={() => setModal('records')}
                className="w-full h-16 px-5 rounded-full border-4 border-white bg-gradient-to-b from-[#4ADE80] via-[#22C55E] to-[#15803D] shadow-[0_7px_0_#14532D,0_12px_20px_rgba(15,23,42,0.3)] hover:brightness-105 active:translate-y-1 transition-all flex items-center gap-3.5 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-6 h-6 text-white" />
                </span>
                <div className="text-left min-w-0 flex-1">
                  <div className="font-display font-extrabold text-white text-xl leading-none tracking-wide">
                    RÉCORDS
                  </div>
                  <div className="text-[11px] font-bold text-emerald-50 mt-1">
                    {progress.totalGamesPlayed} partidas jugadas
                  </div>
                </div>
              </button>

              {/* LOGROS */}
              <button
                type="button"
                onClick={() => setModal('achievements')}
                className="w-full h-16 px-5 rounded-full border-4 border-white bg-gradient-to-b from-[#FDBA74] via-[#F97316] to-[#C2410C] shadow-[0_7px_0_#7C2D12,0_12px_20px_rgba(15,23,42,0.3)] hover:brightness-105 active:translate-y-1 transition-all flex items-center gap-3.5 cursor-pointer"
              >
                <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <Star className="w-6 h-6 text-white fill-white" />
                </span>
                <div className="text-left min-w-0 flex-1">
                  <div className="font-display font-extrabold text-white text-xl leading-none tracking-wide">
                    LOGROS
                  </div>
                  <div className="text-[11px] font-bold text-orange-50 mt-1">
                    {unlockedCount} / {MOKO_ACHIEVEMENTS.length} desbloqueados
                  </div>
                </div>
              </button>
            </div>

            {/* Bottom-Right Yellow Splash Badge: ¡DISFRUTA DE MOKO! */}
            <button
              type="button"
              onClick={() => onLaunchGame(MENU_CARDS[focusedIdx].gameId)}
              className="mx-auto w-full max-w-[260px] rounded-[32px] border-4 border-white bg-gradient-to-b from-[#FEF08A] via-[#FACC15] to-[#EAB308] p-3.5 shadow-[0_8px_0_#CA8A04,0_14px_24px_rgba(15,23,42,0.3)] hover:scale-[1.03] active:translate-y-1 transition-all text-center cursor-pointer"
            >
              <div className="flex items-center justify-center gap-2 text-[#0044CC]">
                <Gamepad2 className="w-8 h-8" />
              </div>
              <div className="font-display font-extrabold text-[#0044CC] text-xl leading-tight mt-0.5">
                ¡DISFRUTA
                <br />
                DE MOKO!
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* AJUSTES MODAL (Código para el móvil + QR + Calibración + 1P/2P + Sonido + Más) */}
      {modal === 'settings' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-purple-500 rounded-[32px] p-6 sm:p-8 max-w-2xl w-full shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-purple-600 text-white flex items-center justify-center">
                  <Settings className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Ajustes y Código Móvil
                  </h2>
                  <p className="text-xs text-slate-500 font-semibold">
                    Vincula tu móvil como cámara para jugar en la Smart TV ({transport === 'p2p' ? 'WebRTC P2P' : 'Wi-Fi WebSocket'})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar ajustes"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Pairing Box */}
            <div className="bg-gradient-to-br from-purple-50 to-sky-50 border-2 border-purple-200 rounded-3xl p-5 flex flex-col sm:flex-row items-center gap-6">
              {qrDataUrl && (
                <div className="bg-white p-3 rounded-2xl border-2 border-slate-200 shrink-0 shadow-sm">
                  <img
                    src={qrDataUrl}
                    alt="Código QR para vincular el móvil"
                    className="w-36 h-36 block"
                  />
                </div>
              )}

              <div className="flex-1 text-center sm:text-left space-y-2">
                <div className="text-xs font-extrabold text-purple-700 uppercase tracking-wide">
                  Código de sala para el móvil
                </div>
                <div className="font-mono tabular-nums text-5xl sm:text-6xl font-extrabold tracking-widest text-purple-950">
                  {roomCode}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  En tu móvil abre esta web en horizontal, pulsa <strong>Cámara Móvil</strong> e
                  introduce este código de 4 dígitos o escanea el QR.
                </p>

                <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  {presence.mobileConnected ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                      <CheckCircle2 className="w-4 h-4" />
                      Móvil vinculado y listo
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold">
                      <QrCode className="w-4 h-4" />
                      Esperando cámara del móvil...
                    </span>
                  )}

                  {presence.mobileConnected && (
                    <button
                      type="button"
                      onClick={onRecalibrateMobile}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Recalibrar móvil
                    </button>
                  )}
                </div>
              </div>
            </div>

            {mobileJoinUrl && (
              <div className="text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 break-all text-center">
                {mobileJoinUrl}
              </div>
            )}

            {/* Quick TV Options */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => onPlayerCountChange(playerCount === 1 ? 2 : 1)}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-blue-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-blue-600" />
                {playerCount === 1 ? '1 Jugador (+CPU)' : '2 Jugadores'}
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-purple-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {muted ? (
                  <>
                    <VolumeX className="w-4 h-4 text-red-500" />
                    Sonido: Silencio
                  </>
                ) : (
                  <>
                    <Volume2 className="w-4 h-4 text-emerald-600" />
                    Sonido: Activado
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleFullscreen}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-sky-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-4 h-4 text-sky-600" />
                    Salir pantalla TV
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-4 h-4 text-sky-600" />
                    Pantalla completa
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={onBackHome}
                className="h-11 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm cursor-pointer"
              >
                Cambiar modo (Inicio)
              </button>
              <button
                type="button"
                onClick={() => setModal('none')}
                className="h-11 px-6 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-display font-extrabold text-sm cursor-pointer"
              >
                ¡Listo para jugar!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RÉCORDS MODAL */}
      {modal === 'records' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-emerald-500 rounded-[32px] p-6 sm:p-8 max-w-xl w-full shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                  <BarChart3 className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Récords de Moko
                  </h2>
                  <p className="text-xs text-slate-500 font-semibold">
                    Total acumulado: {progress.totalPointsEarned} pts en {progress.totalGamesPlayed} partidas
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar récords"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {(Object.keys(MOKO_GAME_LABELS) as GameId[]).map((gId) => {
                const meta = MOKO_GAME_LABELS[gId];
                const rec = progress.records[gId];
                return (
                  <div
                    key={gId}
                    className="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3"
                  >
                    <div>
                      <div className="font-display font-bold text-slate-900 text-sm">
                        {meta.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        {rec ? `${rec.plays} partidas · Última: ${rec.lastScore} ${meta.unit}` : 'Sin partidas aún'}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-mono tabular-nums font-extrabold text-lg text-emerald-700">
                        {rec ? rec.bestScore : 0}
                      </span>
                      <span className="text-xs text-slate-500 ml-1">{meta.unit}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setProgress(clearMokoProgress())}
                className="h-10 px-3 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Reiniciar récords
              </button>
              <button
                type="button"
                onClick={() => setModal('none')}
                className="h-11 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-extrabold text-sm cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LOGROS MODAL */}
      {modal === 'achievements' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 border-4 border-orange-500 rounded-[32px] p-6 sm:p-8 max-w-2xl w-full shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-orange-500 text-white flex items-center justify-center">
                  <Star className="w-6 h-6 fill-white" />
                </div>
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-slate-900">
                    Logros de Moko
                  </h2>
                  <p className="text-xs text-slate-500 font-semibold">
                    {unlockedCount} de {MOKO_ACHIEVEMENTS.length} medallas conseguidas
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar logros"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {MOKO_ACHIEVEMENTS.map((ach) => {
                const unlocked = progress.unlockedAchievementIds.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`rounded-2xl border-2 p-4 flex items-start gap-3 ${
                      unlocked
                        ? 'bg-amber-50 border-amber-400'
                        : 'bg-slate-50 border-slate-200 opacity-75'
                    }`}
                  >
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-white font-bold"
                      style={{
                        backgroundColor: unlocked ? ach.badgeColor : '#94A3B8',
                      }}
                    >
                      <Star className={`w-6 h-6 ${unlocked ? 'fill-white' : ''}`} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-extrabold text-sm text-slate-900">
                        {ach.title}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                        {ach.description}
                      </p>
                      <div className="mt-1.5 text-[11px] font-extrabold">
                        {unlocked ? (
                          <span className="text-emerald-700">Desbloqueado ✅</span>
                        ) : (
                          <span className="text-slate-500">Meta: {ach.targetText}</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setModal('none')}
                className="h-11 px-6 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-display font-extrabold text-sm cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
