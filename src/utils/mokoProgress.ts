import type { GameId } from '../types/game';

export interface GameRecordSummary {
  bestScore: number;
  plays: number;
  lastScore: number;
  updatedAt: number;
}

export interface MokoProgressState {
  records: Partial<Record<GameId, GameRecordSummary>>;
  totalGamesPlayed: number;
  totalPointsEarned: number;
  totalTournamentsWon: number;
  twoPlayerMatches: number;
  unlockedAchievementIds: string[];
}

export interface MokoAchievementDef {
  id: string;
  title: string;
  description: string;
  badgeColor: string;
  targetText: string;
  isUnlocked: (state: MokoProgressState) => boolean;
}

const STORAGE_KEY = 'moko_tv_progress_v1';

export const MOKO_GAME_LABELS: Record<GameId, { title: string; unit: string }> = {
  'speed-run-3d': { title: 'Speed Run', unit: 'pts' },
  'speed-run-ciudad': { title: 'Speed Run Ciudad 3D', unit: 'pts' },
  'wild-west-run-3d': { title: 'Lejano Oeste 3D', unit: 'estrellas' },
  'action-fit-city': { title: 'Action Fit · Misión Ciudad HIIT', unit: 'pts' },
  'circus-run-3d': { title: 'El Gran Circo Loco 3D', unit: 'pts' },
  'circus-bizarre-3d': { title: 'Circo Bizarro 3D · Recorrido', unit: 'pts' },
  'huida-jurasica': { title: 'Huida Jurásica 3D', unit: 'huevos' },
  'huida-jurasica-jungla': { title: 'Huida Jurásica · Templo Jungla', unit: 'pts' },
  'pose-dojo-3d': { title: '¡Imita las Poses! (Dojo 3D)', unit: 'pts' },
  'pose-dojo-2d': { title: '¡Imita las Poses! (Fondo + 3D)', unit: 'pts' },
  'ar-blocks': { title: '¡No Toques los Bloques! (Cámara)', unit: 'rondas' },
  'fruit-catcher': { title: 'Cazafrutas 2D', unit: 'pts' },
  'fruit-catcher-3d': { title: 'Cazafrutas 3D', unit: 'pts' },
  'fruit-saber': { title: 'Ninja de Frutas · Con Flechas', unit: 'pts' },
  'fruit-saber-libre': { title: 'Ninja de Frutas · Sin Flechas', unit: 'pts' },
  'super-goalkeeper': { title: 'Súper Portero 3D', unit: 'paradas' },
  'super-goalkeeper-2d': { title: 'Súper Portero (Estadio + Público)', unit: 'paradas' },
  'super-goalkeeper-strikers': { title: 'Súper Portero (Chutadores Moko)', unit: 'paradas' },
  'moko-basket': { title: 'Moko Basket 3D', unit: 'pts' },
  'moko-laberinto': { title: 'Laberinto Moko 3D', unit: 'pts' },
  'topo-loco': { title: '¡Topo Loco!', unit: 'topos' },
  'limpia-pantalla': { title: 'Limpia la Pantalla', unit: 'pts' },
  'dont-get-caught': { title: 'Que no te pille', unit: 'pts' },
  'moko-dance': { title: 'Moko Dance 3D', unit: 'pts' },
  'moko-disco': { title: 'Moko Disco 2D', unit: 'pts' },
  'moko-remo': { title: 'Moko Remo 3D · Río', unit: 'm' },
  'espejo-loco': { title: 'Espejo Loco · Siluetas', unit: 'pts' },
  tournaments: { title: 'Torneos Moko', unit: 'copas' },
  'floor-is-lava-3d': { title: 'El Suelo es Lava 3D', unit: 'pts' },
  'monky-jump': { title: 'Monkyplay Monos', unit: 'saltos' },
  'jump-contest': { title: 'Concurso Saltos 2D', unit: 'saltos' },
  'cartoon-jump': { title: '¡Salta en el charco!', unit: 'saltos' },
  'youtube-runner': { title: 'YouTube Brain Break', unit: 'pts' },
};

export const MOKO_ACHIEVEMENTS: MokoAchievementDef[] = [
  {
    id: 'first-play',
    title: '¡Hola Moko!',
    description: 'Completa tu primera partida en cualquier juego de Moko TV.',
    badgeColor: '#38BDF8',
    targetText: '1 partida',
    isUnlocked: (s) => s.totalGamesPlayed >= 1,
  },
  {
    id: 'speed-runner',
    title: 'Rayo de las Nubes',
    description: 'Consigue al menos 15 puntos en Speed Run.',
    badgeColor: '#0055FF',
    targetText: '15 pts en Speed Run',
    isUnlocked: (s) => (s.records['speed-run-3d']?.bestScore ?? 0) >= 15,
  },
  {
    id: 'dino-escaper',
    title: '¡Más Rápido que el T-Rex!',
    description: 'Escapa del dinosaurio en Huida Jurásica 3D o Templo de la Jungla.',
    badgeColor: '#16A34A',
    targetText: '12 huevos o 900 pts en Huida',
    isUnlocked: (s) =>
      (s.records['huida-jurasica']?.bestScore ?? 0) >= 12 ||
      (s.records['huida-jurasica-jungla']?.bestScore ?? 0) >= 900,
  },
  {
    id: 'fruit-master',
    title: 'Cesta Llena',
    description: 'Alcanza 20 puntos o más en Cazafrutas.',
    badgeColor: '#EF4444',
    targetText: '20 pts en Cazafrutas',
    isUnlocked: (s) =>
      Math.max(
        s.records['fruit-catcher']?.bestScore ?? 0,
        s.records['fruit-catcher-3d']?.bestScore ?? 0,
      ) >= 20,
  },
  {
    id: 'wall-keeper',
    title: 'Guantes de Oro',
    description: 'Consigue 8 o más paradas en Súper Portero.',
    badgeColor: '#22C55E',
    targetText: '8 paradas en Portero',
    isUnlocked: (s) =>
      Math.max(
        s.records['super-goalkeeper']?.bestScore ?? 0,
        s.records['super-goalkeeper-2d']?.bestScore ?? 0,
        s.records['super-goalkeeper-strikers']?.bestScore ?? 0,
      ) >= 8,
  },
  {
    id: 'boulder-dodger',
    title: '¡Ni Me Rozas!',
    description: 'Suma 25 puntos o más en Que no te pille.',
    badgeColor: '#F97316',
    targetText: '25 pts en Que no te pille',
    isUnlocked: (s) => (s.records['dont-get-caught']?.bestScore ?? 0) >= 25,
  },
  {
    id: 'dance-star',
    title: 'Estrella del Baile',
    description: 'Logra 18 puntos o más en Moko Dance.',
    badgeColor: '#A855F7',
    targetText: '18 pts en Moko Dance',
    isUnlocked: (s) =>
      Math.max(
        s.records['moko-dance']?.bestScore ?? 0,
        s.records['moko-disco']?.bestScore ?? 0,
      ) >= 18,
  },
  {
    id: 'tournament-champ',
    title: 'Campeón del Torneo',
    description: 'Completa una copa en el modo Torneos Moko.',
    badgeColor: '#EAB308',
    targetText: '1 torneo completado',
    isUnlocked: (s) => s.totalTournamentsWon >= 1,
  },
  {
    id: 'dojo-master',
    title: 'Maestro del Dojo',
    description: 'Consigue 16 puntos o más imitando poses en el Dojo Moko.',
    badgeColor: '#2563EB',
    targetText: '16 pts en ¡Imita las Poses!',
    isUnlocked: (s) =>
      Math.max(
        s.records['pose-dojo-3d']?.bestScore ?? 0,
        s.records['pose-dojo-2d']?.bestScore ?? 0,
      ) >= 16,
  },
  {
    id: 'block-dodger',
    title: '¡Intocable!',
    description: 'Supera 5 rondas o más esquivando los bloques con la cámara.',
    badgeColor: '#EF4444',
    targetText: '5 rondas en Bloques AR',
    isUnlocked: (s) => (s.records['ar-blocks']?.bestScore ?? 0) >= 5,
  },
  {
    id: 'topo-whacker',
    title: '¡Manos Rápidas!',
    description: 'Consigue 15 puntos o más golpeando topos en ¡Topo Loco!.',
    badgeColor: '#D97706',
    targetText: '15 pts en ¡Topo Loco!',
    isUnlocked: (s) => (s.records['topo-loco']?.bestScore ?? 0) >= 15,
  },
  {
    id: 'slime-cleaner',
    title: '¡Pantalla Reluciente!',
    description: 'Consigue 1200 puntos o más limpiando slime en Limpia la Pantalla.',
    badgeColor: '#22C55E',
    targetText: '1200 pts en Limpia la Pantalla',
    isUnlocked: (s) => (s.records['limpia-pantalla']?.bestScore ?? 0) >= 1200,
  },
  {
    id: 'saber-master',
    title: 'Maestro del Sable Mágico',
    description: 'Consigue 25 puntos o más cortando frutas en Ninja de Frutas / Sable Mágico.',
    badgeColor: '#0EA5E9',
    targetText: '25 pts en Sable Mágico',
    isUnlocked: (s) =>
      Math.max(
        s.records['fruit-saber']?.bestScore ?? 0,
        s.records['fruit-saber-libre']?.bestScore ?? 0,
      ) >= 25,
  },
  {
    id: 'basket-star',
    title: 'Estrella de la Canasta',
    description: 'Suma 15 puntos o más encestando en Moko Basket 3D.',
    badgeColor: '#EA580C',
    targetText: '15 pts en Moko Basket 3D',
    isUnlocked: (s) => (s.records['moko-basket']?.bestScore ?? 0) >= 15,
  },
  {
    id: 'maze-explorer',
    title: 'Explorador del Laberinto',
    description: 'Consigue 60 puntos o más recorriendo el Laberinto Moko 3D.',
    badgeColor: '#16A34A',
    targetText: '60 pts en Laberinto Moko',
    isUnlocked: (s) => (s.records['moko-laberinto']?.bestScore ?? 0) >= 60,
  },
  {
    id: 'canoa-pro',
    title: '¡Capitán del Río!',
    description: 'Recorre 250 metros o más remando en Moko Remo 3D.',
    badgeColor: '#0284C7',
    targetText: '250 m en Moko Remo 3D',
    isUnlocked: (s) => (s.records['moko-remo']?.bestScore ?? 0) >= 250,
  },
  {
    id: 'espejo-estrella',
    title: 'Estrella de las Siluetas',
    description: 'Supera muros y alcanza 600 puntos o más en Espejo Loco.',
    badgeColor: '#DB2777',
    targetText: '600 pts en Espejo Loco',
    isUnlocked: (s) => (s.records['espejo-loco']?.bestScore ?? 0) >= 600,
  },
  {
    id: 'duo-party',
    title: '¡Mejor Juntos!',
    description: 'Juega una partida en modo 2 Jugadores con amigos o familia.',
    badgeColor: '#EC4899',
    targetText: '1 partida 2P',
    isUnlocked: (s) => s.twoPlayerMatches >= 1,
  },
];

const EMPTY_PROGRESS: MokoProgressState = {
  records: {},
  totalGamesPlayed: 0,
  totalPointsEarned: 0,
  totalTournamentsWon: 0,
  twoPlayerMatches: 0,
  unlockedAchievementIds: [],
};

export function loadMokoProgress(): MokoProgressState {
  if (typeof window === 'undefined') return EMPTY_PROGRESS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<MokoProgressState>;
    return {
      records: parsed.records ?? {},
      totalGamesPlayed: parsed.totalGamesPlayed ?? 0,
      totalPointsEarned: parsed.totalPointsEarned ?? 0,
      totalTournamentsWon: parsed.totalTournamentsWon ?? 0,
      twoPlayerMatches: parsed.twoPlayerMatches ?? 0,
      unlockedAchievementIds: Array.isArray(parsed.unlockedAchievementIds)
        ? parsed.unlockedAchievementIds
        : [],
    };
  } catch {
    return EMPTY_PROGRESS;
  }
}

export function saveMokoProgress(state: MokoProgressState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function recordMokoGameResult(params: {
  game: GameId;
  score: number;
  playerCount?: 1 | 2;
  tournamentCompleted?: boolean;
}): { progress: MokoProgressState; newlyUnlocked: MokoAchievementDef[] } {
  const prev = loadMokoProgress();
  const prevRec = prev.records[params.game];
  const score = Math.max(0, Math.round(params.score));

  const nextState: MokoProgressState = {
    records: {
      ...prev.records,
      [params.game]: {
        bestScore: Math.max(prevRec?.bestScore ?? 0, score),
        plays: (prevRec?.plays ?? 0) + 1,
        lastScore: score,
        updatedAt: Date.now(),
      },
    },
    totalGamesPlayed: prev.totalGamesPlayed + 1,
    totalPointsEarned: prev.totalPointsEarned + score,
    totalTournamentsWon: prev.totalTournamentsWon + (params.tournamentCompleted ? 1 : 0),
    twoPlayerMatches: prev.twoPlayerMatches + (params.playerCount === 2 ? 1 : 0),
    unlockedAchievementIds: [...prev.unlockedAchievementIds],
  };

  const newlyUnlocked: MokoAchievementDef[] = [];
  for (const ach of MOKO_ACHIEVEMENTS) {
    if (!nextState.unlockedAchievementIds.includes(ach.id) && ach.isUnlocked(nextState)) {
      nextState.unlockedAchievementIds.push(ach.id);
      newlyUnlocked.push(ach);
    }
  }

  saveMokoProgress(nextState);
  return { progress: nextState, newlyUnlocked };
}

export function clearMokoProgress(): MokoProgressState {
  saveMokoProgress(EMPTY_PROGRESS);
  return EMPTY_PROGRESS;
}
