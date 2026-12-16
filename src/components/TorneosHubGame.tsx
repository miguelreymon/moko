import { useMemo, useState } from 'react';
import { Award, Play, Sparkles, Trophy, Tv, Users } from 'lucide-react';
import {
  MOKO_CATEGORY_TABS,
  MOKO_GAMES_CATALOG,
  type GameCategory,
  type MokoGameCatalogEntry,
} from '../data/mokoGamesCatalog';
import type { GameId } from '../types/game';
import { loadMokoProgress } from '../utils/mokoProgress';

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
      { id: 'fruit-catcher-3d', label: 'Cazafrutas 3D' },
      { id: 'super-goalkeeper-strikers', label: 'Chutadores' },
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

function GameFallbackArtwork({ entry }: { entry: MokoGameCatalogEntry }) {
  if (entry.id === 'ar-blocks') {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#DC2626] flex items-center justify-center relative overflow-hidden">
        <svg viewBox="0 0 320 180" className="w-full h-full" aria-hidden="true">
          <rect x="24" y="24" width="66" height="66" rx="14" fill="#EF4444" stroke="#FFFFFF" strokeWidth="5" />
          <rect x="230" y="26" width="66" height="66" rx="14" fill="#EF4444" stroke="#FFFFFF" strokeWidth="5" />
          <rect x="128" y="96" width="64" height="58" rx="14" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="5" />
          <circle cx="160" cy="48" r="18" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="4" />
          <path d="M132,96 C132,74 188,74 188,96" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="4" />
          <rect x="108" y="18" width="104" height="144" rx="18" fill="none" stroke="#4ADE80" strokeWidth="3" strokeDasharray="8 6" />
        </svg>
      </div>
    );
  }

  if (entry.id === 'youtube-runner') {
    return (
      <div className="w-full h-full bg-gradient-to-br from-[#DC2626] via-[#991B1B] to-[#0F172A] flex items-center justify-center relative overflow-hidden">
        <svg viewBox="0 0 320 180" className="w-full h-full" aria-hidden="true">
          <circle cx="65" cy="45" r="34" fill="rgba(255,255,255,0.12)" />
          <circle cx="265" cy="145" r="46" fill="rgba(250,204,21,0.18)" />
          <rect x="86" y="42" width="148" height="96" rx="22" fill="#EF4444" stroke="#FFFFFF" strokeWidth="6" />
          <polygon points="145,68 145,112 186,90" fill="#FFFFFF" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`w-full h-full bg-gradient-to-br ${entry.accentGradient} flex items-center justify-center`}
    >
      <Play className="w-12 h-12 text-white fill-white/80 drop-shadow" />
    </div>
  );
}

function GameCoverThumb({ entry }: { entry: MokoGameCatalogEntry }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!entry.imageUrl || imgFailed) {
    return <GameFallbackArtwork entry={entry} />;
  }

  return (
    <img
      src={entry.imageUrl}
      alt={entry.title}
      loading="lazy"
      onError={() => setImgFailed(true)}
      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
    />
  );
}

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
  const [progress] = useState(() => loadMokoProgress());
  const [selectedCategory, setSelectedCategory] = useState<GameCategory>('todos');
  const [quickSpinGame, setQuickSpinGame] = useState<string | null>(null);

  const visibleGames = useMemo(() => {
    if (selectedCategory === 'todos') return MOKO_GAMES_CATALOG;
    return MOKO_GAMES_CATALOG.filter((g) => g.category === selectedCategory);
  }, [selectedCategory]);

  const handleRandomPlay = () => {
    const picked =
      MOKO_GAMES_CATALOG[Math.floor(Math.random() * MOKO_GAMES_CATALOG.length)];
    setQuickSpinGame(picked.id);
    window.setTimeout(() => onLaunchGame(picked.id), 300);
  };

  return (
    <div
      className="w-full h-full overflow-y-auto select-none relative"
      style={{
        background:
          'linear-gradient(180deg, #1E90FF 0%, #56CCF2 42%, #BEE9FF 78%, #65D46E 100%)',
      }}
    >
      {/* Decorative cartoon clouds matching Moko TV Main Menu */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-56 overflow-hidden opacity-75">
        <div className="absolute -top-6 left-8 w-52 h-20 rounded-full bg-white/80" />
        <div className="absolute top-6 left-20 w-36 h-20 rounded-full bg-white/85" />
        <div className="absolute -top-4 right-24 w-64 h-24 rounded-full bg-white/75" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-6 pb-20">
        {/* Top Moko Header matching Main Menu blue/yellow border aesthetic (leaves space top-right for TV controls) */}
        <header className="bg-[#FFFDF5] border-[5px] border-[#0044CC] rounded-[30px] p-4 sm:p-5 pr-40 sm:pr-44 shadow-[0_10px_0_#002B80] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_5px_0_#B45309] flex items-center justify-center text-[#0033AA] shrink-0">
              <Trophy className="w-8 h-8 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-cartoon text-2xl sm:text-3xl font-black text-[#0033AA] tracking-tight">
                  Todos los Juegos y Torneos Moko
                </h1>
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-600 mt-0.5">
                {MOKO_GAMES_CATALOG.length} modos listos para jugar · Copas ganadas:{' '}
                <span className="font-mono tabular-nums text-amber-600">
                  {progress.totalTournamentsWon}
                </span>{' '}
                · Partidas:{' '}
                <span className="font-mono tabular-nums text-[#0055FF]">
                  {progress.totalGamesPlayed}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleRandomPlay}
              className="h-11 px-4 rounded-2xl bg-gradient-to-b from-[#A855F7] to-[#7E22CE] hover:brightness-110 text-white font-cartoon font-bold text-sm border-[3px] border-white shadow-[0_4px_0_#4C1D95] inline-flex items-center gap-2 cursor-pointer active:translate-y-0.5"
            >
              <Sparkles className="w-4 h-4" />
              {quickSpinGame ? 'Abriendo...' : 'Juego Sorpresa'}
            </button>
            <button
              type="button"
              onClick={onBackToMenu}
              className="h-11 px-4 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white font-cartoon font-bold text-sm border-[3px] border-white shadow-[0_4px_0_#002280] inline-flex items-center gap-2 cursor-pointer active:translate-y-0.5"
            >
              <Tv className="w-4 h-4" />
              Menú Principal
            </button>
          </div>
        </header>

        {/* Category Filter Tabs (Direct & Clear) */}
        <nav
          aria-label="Filtrar juegos por categoría"
          className="flex flex-wrap items-center gap-2.5"
        >
          {MOKO_CATEGORY_TABS.map((tab) => {
            const active = selectedCategory === tab.id;
            const count =
              tab.id === 'todos'
                ? MOKO_GAMES_CATALOG.length
                : MOKO_GAMES_CATALOG.filter((g) => g.category === tab.id).length;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                className={`h-11 px-4 sm:px-5 rounded-2xl font-cartoon font-extrabold text-sm sm:text-base border-[3px] transition-all cursor-pointer active:translate-y-0.5 ${
                  active
                    ? 'bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0033AA] border-white shadow-[0_5px_0_#B45309]'
                    : 'bg-white/95 hover:bg-white text-[#0044CC] border-[#93C5FD] shadow-[0_4px_0_#1D4ED8]'
                }`}
              >
                {tab.label}{' '}
                <span className="font-mono text-xs opacity-80">({count})</span>
              </button>
            );
          })}
        </nav>

        {/* Direct Visual All-Games Grid with Big Covers */}
        <section aria-label="Catálogo visual de juegos" className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {visibleGames.map((game) => (
              <button
                key={game.id}
                type="button"
                onClick={() => onLaunchGame(game.id)}
                className="group text-left bg-[#FFFDF5] rounded-[26px] border-[4px] border-[#0044CC] hover:border-[#F59E0B] shadow-[0_8px_0_#002B80] hover:shadow-[0_10px_0_#B45309] overflow-hidden flex flex-col justify-between transition-all duration-150 hover:-translate-y-1 active:translate-y-0.5 cursor-pointer"
              >
                {/* 16:9 Cover Image */}
                <div className="relative aspect-video w-full bg-slate-900 overflow-hidden border-b-[4px] border-[#0044CC]/20">
                  <GameCoverThumb entry={game} />

                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold shadow border border-white/60 ${game.badgeColor}`}
                    >
                      {game.categoryLabel}
                    </span>
                  </div>

                  <div className="absolute top-2.5 right-2.5 bg-slate-950/80 text-white px-2 py-0.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1">
                    <Users className="w-3 h-3 text-amber-300" />
                    {game.playersText}
                  </div>
                </div>

                {/* Title + Short Description + CTA */}
                <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between gap-2.5 w-full">
                  <div>
                    <h2 className="font-cartoon text-lg sm:text-xl font-black text-[#0033AA] leading-tight group-hover:text-[#0055FF]">
                      {game.title}
                    </h2>
                    <p className="text-xs font-semibold text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                      {game.subtitle}
                    </p>
                  </div>

                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-extrabold text-slate-500">
                      {game.supportsLevels ? '3 Niveles · Cuenta atrás 3-2-1' : 'Cuenta atrás 3-2-1'}
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-gradient-to-b from-lime-400 to-green-600 text-white font-cartoon font-extrabold text-xs border-2 border-white shadow-[0_3px_0_#15803D] inline-flex items-center gap-1 group-hover:brightness-110">
                      <Play className="w-3.5 h-3.5 fill-white" />
                      Jugar
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Tournament Cups Section */}
        <section className="space-y-3 pt-2">
          <div className="inline-flex items-center gap-2 bg-[#FFFDF5] border-[3px] border-[#0044CC] rounded-2xl px-4 py-1.5 shadow-[0_4px_0_#002B80]">
            <Award className="w-5 h-5 text-amber-500" />
            <h2 className="font-cartoon text-xl font-black text-[#0033AA]">
              Copas Torneo (3 Pruebas Seguidas)
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {MOKO_CUPS.map((cup) => (
              <div
                key={cup.id}
                className="bg-[#FFFDF5] border-[5px] border-[#0044CC] rounded-[28px] p-5 shadow-[0_8px_0_#002B80] flex flex-col justify-between gap-4"
              >
                <div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r ${cup.accentClass}`}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    COPA DE 3 PRUEBAS
                  </span>
                  <h3 className="font-cartoon text-2xl font-black text-[#0033AA] mt-2">
                    {cup.title}
                  </h3>
                  <p className="text-sm font-semibold text-slate-600 mt-1">{cup.subtitle}</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {cup.games.map((g, i) => (
                    <span
                      key={g.id}
                      className="text-xs font-extrabold text-[#0033AA] bg-sky-100 border-2 border-[#93C5FD] rounded-xl px-2.5 py-1"
                    >
                      {i + 1}. {g.label}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => onStartCup(cup)}
                  className="w-full h-12 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] hover:brightness-105 text-[#0033AA] font-cartoon font-black text-lg border-[3px] border-white shadow-[0_5px_0_#B45309] inline-flex items-center justify-center gap-2 cursor-pointer active:translate-y-0.5"
                >
                  <Play className="w-5 h-5 fill-[#0033AA]" />
                  ¡EMPEZAR COPA!
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
