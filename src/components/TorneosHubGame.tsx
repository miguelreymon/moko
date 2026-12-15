import { useState } from 'react';
import { Award, Flame, Play, Sparkles, Trophy, Tv, X } from 'lucide-react';
import type { GameId } from '../types/game';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';

export interface TournamentCup {
  id: string;
  title: string;
  subtitle: string;
  accentClass: string;
  games: { id: GameId; label: string }[];
}

export const MOKO_CUPS: TournamentCup[] = [
  {
    id: 'copa-nubes',
    title: 'Copa de las Nubes',
    subtitle: '3 pruebas rápidas: Speed Run · Cazafrutas · Súper Portero',
    accentClass: 'from-sky-400 to-blue-600',
    games: [
      { id: 'speed-run-3d', label: 'Speed Run' },
      { id: 'fruit-catcher', label: 'Cazafrutas' },
      { id: 'super-goalkeeper', label: 'Súper Portero' },
    ],
  },
  {
    id: 'copa-aventura',
    title: 'Copa Aventura Moko',
    subtitle: '3 pruebas extremas: El Suelo es Lava 3D · Que no te pille · Moko Dance',
    accentClass: 'from-orange-400 to-red-600',
    games: [
      { id: 'floor-is-lava-3d', label: 'El Suelo es Lava 3D' },
      { id: 'dont-get-caught', label: 'Que no te pille' },
      { id: 'moko-dance', label: 'Moko Dance' },
    ],
  },
];

const EXTRA_GAMES: {
  id: GameId;
  title: string;
  subtitle: string;
  colorClass: string;
}[] = [
  {
    id: 'huida-jurasica-jungla',
    title: '🌴 Huida Jurásica · Templo Jungla',
    subtitle: 'Edición madera y templos mayas con cascadas, monedas $, barra dinosaurio cerca y T-Rex naranja.',
    colorClass: 'bg-amber-500 text-slate-950',
  },
  {
    id: 'huida-jurasica',
    title: '🦕 Huida Jurásica 3D (T-Rex)',
    subtitle: '¡Corre hacia adelante por puentes y ruinas mayas mientras un T-Rex gigante te persigue desde atrás!',
    colorClass: 'bg-emerald-500 text-slate-950',
  },
  {
    id: 'super-goalkeeper-strikers',
    title: '⚽ Súper Portero · Chutadores Moko',
    subtitle: 'Moko Azul y Moko Rojo chutan balones desde el fondo del campo con animación 3D.',
    colorClass: 'bg-amber-400 text-slate-950',
  },
  {
    id: 'limpia-pantalla',
    title: '🟢 ¡Limpia la Pantalla! (Slime)',
    subtitle: 'Mueve rápido los brazos para quitar el slime y descubrir el dibujo secreto mientras golpeas a los monstruos.',
    colorClass: 'bg-lime-400 text-slate-950',
  },
  {
    id: 'fruit-saber-libre',
    title: '⚔️ Ninja de Frutas (Sin Flechas)',
    subtitle: 'Corta frutas al vuelo en cualquier dirección sin círculos ni flechas y esquiva las bombas explosivas.',
    colorClass: 'bg-emerald-500 text-slate-950',
  },
  {
    id: 'fruit-saber',
    title: '⚔️ Ninja de Frutas (Con Flechas)',
    subtitle: 'Vuelan frutas hacia ti en el dojo: córtalas en la dirección de la flecha para encadenar combos.',
    colorClass: 'bg-[#0055FF] text-white',
  },
  {
    id: 'topo-loco',
    title: '🔨 ¡Topo Loco! (Manos 3D)',
    subtitle: 'Golpea con tus manos a los topos Moko en la pradera soleada antes de que se escondan.',
    colorClass: 'bg-amber-500 text-slate-950',
  },
  {
    id: 'pose-dojo-3d',
    title: '🥋 ¡Imita las Poses! (Dojo)',
    subtitle: 'Elige entre la versión ligera con tu imagen de fondo + personajes 3D o todo en 3D.',
    colorClass: 'bg-[#0055FF] text-white',
  },
  {
    id: 'ar-blocks',
    title: '🧱 ¡No Toques los Bloques! (Cámara AR)',
    subtitle: 'Sales tú en la TV: esquiva los 3 bloques antes de que acabe la cuenta de 3s.',
    colorClass: 'bg-[#FF3B30] text-white',
  },
  {
    id: 'fruit-catcher-3d',
    title: 'Cazafrutas 3D',
    subtitle: 'Atrapa frutas 3D en el prado al estilo Speed Run con cesta.',
    colorClass: 'bg-rose-500 text-white',
  },
  {
    id: 'floor-is-lava-3d',
    title: 'El Suelo es Lava 3D',
    subtitle: 'Plataformas sobre el volcán con el erizo azul y la nube roja.',
    colorClass: 'bg-orange-500 text-slate-950',
  },
  {
    id: 'monky-jump',
    title: 'Monkyplay Monos',
    subtitle: 'Duelo de saltos con 6 monos animados de tu marca.',
    colorClass: 'bg-[#FFD21F] text-slate-950',
  },
  {
    id: 'jump-contest',
    title: 'Concurso de Saltos 2D',
    subtitle: 'Salta sin parar frente a la cámara para sumar puntos.',
    colorClass: 'bg-sky-400 text-slate-950',
  },
  {
    id: 'cartoon-jump',
    title: '¡Salta en el charco!',
    subtitle: 'Salto divertido en el jardín para los más pequeños.',
    colorClass: 'bg-amber-400 text-slate-950',
  },
  {
    id: 'youtube-runner',
    title: 'YouTube Brain Break',
    subtitle: 'Retos corporales sincronizados con vídeos de YouTube.',
    colorClass: 'bg-emerald-400 text-slate-950',
  },
];

interface TorneosHubGameProps {
  onLaunchGame: (game: GameId) => void;
  onStartCup: (cup: TournamentCup) => void;
  onBackToMenu: () => void;
}

export function TorneosHubGame({
  onLaunchGame,
  onStartCup,
  onBackToMenu,
}: TorneosHubGameProps) {
  const [progress, setProgress] = useState(() => loadMokoProgress());
  const [quickSpinGame, setQuickSpinGame] = useState<string | null>(null);
  const [showDojoPicker, setShowDojoPicker] = useState(false);

  const handleRandomPlay = () => {
    const pool: GameId[] = [
      'limpia-pantalla',
      'fruit-saber-libre',
      'fruit-saber',
      'topo-loco',
      'pose-dojo-3d',
      'ar-blocks',
      'speed-run-3d',
      'huida-jurasica',
      'huida-jurasica-jungla',
      'fruit-catcher',
      'fruit-catcher-3d',
      'super-goalkeeper',
      'super-goalkeeper-strikers',
      'dont-get-caught',
      'moko-dance',
      'floor-is-lava-3d',
      'monky-jump',
    ];
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setQuickSpinGame(picked);
    window.setTimeout(() => onLaunchGame(picked), 350);
  };

  const handlePracticeWin = () => {
    const res = recordMokoGameResult({
      game: 'tournaments',
      score: 1,
      tournamentCompleted: true,
    });
    setProgress(res.progress);
  };

  return (
    <div className="w-full h-full overflow-y-auto bg-gradient-to-b from-sky-400 via-sky-200 to-lime-200 text-slate-900 p-4 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-20">
        {/* Header */}
        <div className="bg-white/95 border-4 border-amber-400 rounded-3xl p-5 sm:p-6 pr-40 sm:pr-44 shadow-xl flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 flex items-center justify-center text-white shadow">
              <Trophy className="w-8 h-8" />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                Torneos y Juegos Extra Moko
              </h1>
              <p className="text-sm text-slate-600">
                Copas completadas:{' '}
                <strong className="font-mono tabular-nums text-amber-600">
                  {progress.totalTournamentsWon}
                </strong>{' '}
                · Partidas totales:{' '}
                <strong className="font-mono tabular-nums text-blue-600">
                  {progress.totalGamesPlayed}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRandomPlay}
              className="h-11 px-4 rounded-2xl bg-gradient-to-b from-purple-500 to-purple-700 text-white font-display font-bold text-sm shadow inline-flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {quickSpinGame ? 'Abriendo...' : 'Juego Sorpresa'}
            </button>
            <button
              type="button"
              onClick={onBackToMenu}
              className="h-11 px-4 rounded-2xl bg-slate-900 text-white font-display font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <Tv className="w-4 h-4" />
              Menú Moko
            </button>
          </div>
        </div>

        {/* Tournament Cups */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {MOKO_CUPS.map((cup) => (
            <div
              key={cup.id}
              className="bg-white border-4 border-lime-400 rounded-3xl p-5 shadow-lg flex flex-col justify-between gap-4"
            >
              <div>
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold text-white bg-gradient-to-r ${cup.accentClass}`}
                >
                  <Award className="w-3.5 h-3.5" />
                  TORNEO DE 3 PRUEBAS
                </div>
                <h2 className="font-display text-2xl font-extrabold text-slate-900 mt-2">
                  {cup.title}
                </h2>
                <p className="text-sm text-slate-600 mt-1">{cup.subtitle}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                {cup.games.map((g, i) => (
                  <span
                    key={g.id}
                    className="text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-xl px-2.5 py-1"
                  >
                    {i + 1}. {g.label}
                  </span>
                ))}
              </div>

              <button
                type="button"
                onClick={() => onStartCup(cup)}
                className="w-full h-12 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-display font-extrabold text-base shadow inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-5 h-5 fill-current" />
                ¡EMPEZAR COPA!
              </button>
            </div>
          ))}
        </section>

        {/* Extra Moko Worlds */}
        <section className="bg-white/95 border-4 border-sky-400 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 inline-flex items-center gap-2">
              <Flame className="w-6 h-6 text-orange-500" />
              Más Aventuras Moko
            </h2>
            <button
              type="button"
              onClick={handlePracticeWin}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Registrar visita torneo
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {EXTRA_GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  if (g.id === 'pose-dojo-3d') {
                    setShowDojoPicker(true);
                  } else {
                    onLaunchGame(g.id);
                  }
                }}
                className="text-left bg-slate-50 hover:bg-amber-50 border-2 border-slate-200 hover:border-amber-400 rounded-2xl p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer"
              >
                <div>
                  <span
                    className={`inline-block text-xs font-extrabold px-2.5 py-1 rounded-xl ${g.colorClass}`}
                  >
                    {g.title}
                  </span>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">{g.subtitle}</p>
                </div>
                <div className="text-xs font-extrabold text-blue-600">
                  {g.id === 'pose-dojo-3d' ? 'Elegir versión 2D / 3D →' : 'Jugar ahora →'}
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {showDojoPicker && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-xl w-full shadow-[0_12px_0_#002B80] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  🥋 Elige versión del Dojo
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 font-semibold mt-0.5">
                  Compara la nueva versión 2D ligera con tu fondo frente a la 3D
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDojoPicker(false)}
                aria-label="Cerrar selector de Dojo"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => {
                  setShowDojoPicker(false);
                  onLaunchGame('pose-dojo-2d');
                }}
                className="text-left rounded-3xl border-4 border-[#0055FF] bg-gradient-to-b from-sky-100 to-amber-100 hover:brightness-105 p-5 shadow-[0_6px_0_#002B80] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  FONDO WEBP + PERSONAJES 3D
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Dojo Fondo Imagen + 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Tu imagen de fondo optimizada (113 KB) con los mismos personajes y holograma 3D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Probar esta versión →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowDojoPicker(false);
                  onLaunchGame('pose-dojo-3d');
                }}
                className="text-left rounded-3xl border-4 border-indigo-600 bg-gradient-to-b from-indigo-100 to-slate-100 hover:brightness-105 p-5 shadow-[0_6px_0_#312E81] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-indigo-600 text-white text-[11px] font-extrabold">
                  ESCENARIO 100% 3D
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Dojo Poses 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Escenario completo modelado en Three.js (pagodas, árboles, suelo y personajes 3D).
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-indigo-700">
                  Jugar en 3D →
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
