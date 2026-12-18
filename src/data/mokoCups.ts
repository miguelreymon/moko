import type { GameId } from '../types/game';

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
  {
    id: 'copa-novedades',
    title: 'Copa Paper & Show',
    subtitle: '3 pruebas nuevas para TV: Moko Remo · Espejo Loco · Laberinto Moko',
    accentClass: 'from-fuchsia-500 to-sky-500',
    games: [
      { id: 'moko-remo', label: 'Moko Remo' },
      { id: 'espejo-loco', label: 'Espejo Loco' },
      { id: 'moko-laberinto', label: 'Laberinto Moko' },
    ],
  },
];
