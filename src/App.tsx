import { lazy, Suspense, useState } from 'react';
import { MonitorPlay, Smartphone, Tv } from 'lucide-react';
import type { GameId } from './types/game';
import {
  buildHomeUrl,
  buildSingleUrl,
  buildTvUrl,
  cleanNavigateTo,
  getStoredMuted,
  getStoredPlayerCount,
  getStoredRoomCode,
} from './utils/memoryCleanup';

const TvScreenMode = lazy(() =>
  import('./components/TvScreenMode').then((m) => ({ default: m.TvScreenMode })),
);
const MobileControllerMode = lazy(() =>
  import('./components/MobileControllerMode').then((m) => ({ default: m.MobileControllerMode })),
);
const SingleScreenMode = lazy(() =>
  import('./components/SingleScreenMode').then((m) => ({ default: m.SingleScreenMode })),
);

type AppMode = 'home' | 'tv' | 'mobile' | 'single';

function readInitialRoute(): {
  mode: AppMode;
  room: string;
  game: GameId;
  tvView: 'menu' | 'playing';
  players: 1 | 2;
  muted: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      mode: 'home',
      room: '',
      game: 'monky-jump',
      tvView: 'menu',
      players: 1,
      muted: false,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const m = params.get('mode');
  const room = params.get('room') ?? getStoredRoomCode();
  const tvView = params.get('view') === 'play' ? 'playing' : 'menu';
  const players: 1 | 2 =
    params.get('players') === '2'
      ? 2
      : params.get('players') === '1'
        ? 1
        : getStoredPlayerCount();
  const muted =
    params.get('muted') === '1'
      ? true
      : params.get('muted') === '0'
        ? false
        : getStoredMuted();
  const g = params.get('game');
  const game: GameId =
    g === 'youtube-runner'
      ? 'youtube-runner'
      : g === 'cartoon-jump'
        ? 'cartoon-jump'
        : g === 'floor-is-lava-3d'
          ? 'floor-is-lava-3d'
          : g === 'fruit-catcher'
            ? 'fruit-catcher'
            : g === 'fruit-catcher-3d'
              ? 'fruit-catcher-3d'
              : g === 'super-goalkeeper'
                ? 'super-goalkeeper'
                : g === 'topo-loco'
                  ? 'topo-loco'
                  : g === 'dont-get-caught'
                    ? 'dont-get-caught'
                  : g === 'moko-dance'
                    ? 'moko-dance'
                    : g === 'tournaments'
                      ? 'tournaments'
                      : g === 'speed-run-3d'
                        ? 'speed-run-3d'
                        : g === 'pose-dojo-3d'
                          ? 'pose-dojo-3d'
                          : g === 'ar-blocks'
                            ? 'ar-blocks'
                            : g === 'jump-contest'
                              ? 'jump-contest'
                              : g === 'monky-jump'
                                ? 'monky-jump'
                                : 'speed-run-3d';
  if (m === 'tv' || m === 'mobile' || m === 'single') {
    return { mode: m, room, game, tvView, players, muted };
  }
  return { mode: 'home', room, game, tvView, players, muted };
}

export default function App() {
  const initial = readInitialRoute();
  const [selectedGame, setSelectedGame] = useState<GameId>(initial.game);

  const goHome = () => {
    cleanNavigateTo(buildHomeUrl());
  };

  const openModeClean = (target: 'tv' | 'mobile' | 'single') => {
    if (target === 'tv') {
      cleanNavigateTo(buildTvUrl({ view: 'menu', room: initial.room }));
    } else if (target === 'mobile') {
      cleanNavigateTo(`${window.location.pathname}?mode=mobile`);
    } else {
      cleanNavigateTo(buildSingleUrl({ game: selectedGame }));
    }
  };

  const suspenseFallback = (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: '#090d16',
        color: '#f8fafc',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      Cargando modo de juego...
    </div>
  );

  if (initial.mode === 'tv') {
    return (
      <Suspense fallback={suspenseFallback}>
        <TvScreenMode
          initialGame={initial.game}
          initialRoom={initial.room}
          initialPlayers={initial.players}
          initialMuted={initial.muted}
          startInMenu={initial.tvView !== 'playing'}
          onBack={goHome}
        />
      </Suspense>
    );
  }

  if (initial.mode === 'mobile') {
    return (
      <Suspense fallback={suspenseFallback}>
        <MobileControllerMode initialRoomCode={initial.room} onBack={goHome} />
      </Suspense>
    );
  }

  if (initial.mode === 'single') {
    return (
      <Suspense fallback={suspenseFallback}>
        <SingleScreenMode
          initialGame={initial.game}
          initialPlayers={initial.players}
          initialMuted={initial.muted}
          onBack={goHome}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between gap-8 max-w-[1200px] w-full mx-auto">
        <span className="font-display text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
          SaltaPlay
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
          <button
            type="button"
            onClick={() => openModeClean('tv')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Pantalla TV
          </button>
          <button
            type="button"
            onClick={() => openModeClean('mobile')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cámara Móvil
          </button>
          <button
            type="button"
            onClick={() => openModeClean('single')}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Modo 1 Pantalla
          </button>
        </nav>

        <button
          type="button"
          onClick={() => openModeClean('single')}
          className="px-4 py-2 text-xs font-bold text-slate-950 bg-emerald-400 hover:bg-emerald-300 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Probar ahora
        </button>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-6 py-8 sm:py-12 flex flex-col justify-center gap-8">
        <section className="max-w-3xl space-y-4">
          <p className="text-xs font-semibold text-emerald-400">
            Juegos de movimiento en el navegador · TV + Móvil en tiempo real
          </p>
          <h1
            className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08]"
            style={{ textWrap: 'balance' }}
          >
            Salta frente a la cámara y controla la aventura en la TV
          </h1>
          <p className="text-base text-slate-300 leading-relaxed">
            Elige el juego para 1 o 2 niños y decide cómo jugar: conecta el móvil como cámara
            para verlo en la Smart TV o pruébalo todo directamente en una sola pantalla.
          </p>

          {/* Active Game Picker */}
          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedGame('monky-jump')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'monky-jump'
                  ? 'bg-[#FFD21F] text-[#18181B] border-amber-300 shadow-[0_0_20px_rgba(255,210,31,0.4)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              1. Monkyplay Saltos (Monos)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('jump-contest')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'jump-contest'
                  ? 'bg-sky-400 text-slate-950 border-sky-300'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              2. Concurso de Saltos (2D)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('floor-is-lava-3d')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'floor-is-lava-3d'
                  ? 'bg-orange-500 text-slate-950 border-amber-300 shadow-[0_0_20px_rgba(249,115,22,0.45)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              3. El Suelo es Lava (3D)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('speed-run-3d')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'speed-run-3d'
                  ? 'bg-[#0055FF] text-white border-sky-300 shadow-[0_0_20px_rgba(0,85,255,0.45)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              4. Speed Run 3D (Fall Guys)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('cartoon-jump')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'cartoon-jump'
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              5. ¡Salta en el charco!
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('fruit-catcher')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'fruit-catcher'
                  ? 'bg-red-500 text-white border-red-300 shadow-[0_0_20px_rgba(239,68,68,0.45)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              6. Cazafrutas 2D (Cartoon)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('fruit-catcher-3d')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'fruit-catcher-3d'
                  ? 'bg-rose-500 text-white border-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.45)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              7. Cazafrutas 3D (Speed Run)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('youtube-runner')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'youtube-runner'
                  ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              8. Brain Break con YouTube
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('pose-dojo-3d')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'pose-dojo-3d'
                  ? 'bg-[#0055FF] text-white border-amber-300 shadow-[0_0_20px_rgba(0,85,255,0.5)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              9. ¡Imita las Poses! (Dojo 3D)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('ar-blocks')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'ar-blocks'
                  ? 'bg-[#FF3B30] text-white border-amber-300 shadow-[0_0_20px_rgba(255,59,48,0.5)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              10. ¡No Toques los Bloques! (Cámara AR)
            </button>
            <button
              type="button"
              onClick={() => setSelectedGame('topo-loco')}
              className={`px-4 py-2.5 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                selectedGame === 'topo-loco'
                  ? 'bg-amber-500 text-slate-950 border-yellow-200 shadow-[0_0_20px_rgba(245,158,11,0.5)]'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:text-white'
              }`}
            >
              11. ¡Topo Loco! (Manos 3D)
            </button>
          </div>
        </section>

        {/* 3 Mode Selection Cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          <button
            type="button"
            onClick={() => openModeClean('tv')}
            className="group text-left bg-slate-900 hover:bg-slate-800/90 border border-slate-800 hover:border-emerald-400/60 rounded-3xl p-6 flex flex-col justify-between gap-6 transition-all cursor-pointer"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Tv className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-semibold text-emerald-400">
                  Opción 1 · Salón o aula
                </div>
                <h2 className="font-display text-2xl font-bold text-white mt-1">
                  Pantalla TV
                </h2>
                <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                  Abre este modo en la Smart TV o portátil. Muestra el concurso animado o el
                  vídeo de YouTube y genera el QR para conectar la cámara del móvil.
                </p>
              </div>
            </div>

            <div className="text-sm font-bold text-emerald-400 group-hover:translate-x-1 transition-transform">
              Abrir en la TV →
            </div>
          </button>

          <button
            type="button"
            onClick={() => openModeClean('mobile')}
            className="group text-left bg-slate-900 hover:bg-slate-800/90 border border-slate-800 hover:border-amber-400/60 rounded-3xl p-6 flex flex-col justify-between gap-6 transition-all cursor-pointer"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
                <Smartphone className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-semibold text-amber-300">
                  Opción 2 · Controlador WASM
                </div>
                <h2 className="font-display text-2xl font-bold text-white mt-1">
                  Cámara Móvil
                </h2>
                <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                  Abre este modo con el móvil en horizontal frente a 1 o 2 niños. Detecta sus
                  movimientos en tiempo real y los envía a la TV al instante.
                </p>
              </div>
            </div>

            <div className="text-sm font-bold text-amber-300 group-hover:translate-x-1 transition-transform">
              Conectar cámara móvil →
            </div>
          </button>

          <button
            type="button"
            onClick={() => openModeClean('single')}
            className="group text-left bg-slate-900 hover:bg-slate-800/90 border border-slate-800 hover:border-sky-400/60 rounded-3xl p-6 flex flex-col justify-between gap-6 transition-all cursor-pointer"
          >
            <div className="space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-sky-400/15 border border-sky-400/30 flex items-center justify-center text-sky-300">
                <MonitorPlay className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-semibold text-sky-300">
                  Opción 3 · Móvil o PC directo
                </div>
                <h2 className="font-display text-2xl font-bold text-white mt-1">
                  Jugar en 1 Pantalla
                </h2>
                <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                  Juego a pantalla completa con calibración vertical sencilla y tu cámara en un
                  recuadro pequeño en la esquina.
                </p>
              </div>
            </div>

            <div className="text-sm font-bold text-sky-300 group-hover:translate-x-1 transition-transform">
              Jugar en 1 pantalla →
            </div>
          </button>
        </section>
      </main>
    </div>
  );
}
