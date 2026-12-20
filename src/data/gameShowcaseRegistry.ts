import type { GameId } from '../types/game';
import { MOKO_GAMES_CATALOG, type MokoGameCatalogEntry } from './mokoGamesCatalog';

export type ShowcaseMechanicArchetype =
  | 'runner-clouds'
  | 'runner-jungle-trex'
  | 'runner-boulder'
  | 'basket-3d'
  | 'goalkeeper'
  | 'maze'
  | 'fruit-catcher'
  | 'fruit-saber'
  | 'topo-loco'
  | 'limpia-slime'
  | 'dance-stage'
  | 'lava-jump';

export interface ShowcaseGamePreset {
  id: GameId;
  title: string;
  shortTitle: string;
  categoryLabel: string;
  archetype: ShowcaseMechanicArchetype;
  primaryHex: string;
  secondaryHex: string;
  skyHex: string;
  floorHex: string;
  accentHex: string;
  actionLabel: string;
  secondaryActionLabel: string;
  summary: string;
}

const ARCHETYPE_BY_GAME: Partial<Record<GameId, Omit<ShowcaseGamePreset, 'id' | 'title' | 'shortTitle' | 'categoryLabel'>>> = {
  'speed-run-3d': {
    archetype: 'runner-clouds',
    primaryHex: '#0EA5E9',
    secondaryHex: '#FACC15',
    skyHex: '#60A5FA',
    floorHex: '#FEF08A',
    accentHex: '#EF4444',
    actionLabel: '⬆️ ¡Saltar Valla!',
    secondaryActionLabel: '⬇️ Deslizarse',
    summary: 'Carrera infinita sobre pasarelas doradas entre nubes y monedas giratorias.',
  },
  'wild-west-run-3d': {
    archetype: 'runner-clouds',
    primaryHex: '#B45309',
    secondaryHex: '#FACC15',
    skyHex: '#ECA86B',
    floorHex: '#C88A4B',
    accentHex: '#DC2626',
    actionLabel: '⬆️ ¡Saltar Cactus / TNT!',
    secondaryActionLabel: '⬇️ Cartel Saloon',
    summary: 'Carrera en línea recta de 1 minuto por el Lejano Oeste en 1ª y 3ª persona esquivando carretas, cactus y barriles TNT.',
  },
  'speed-run-ciudad': {
    archetype: 'runner-clouds',
    primaryHex: '#0284C7',
    secondaryHex: '#FACC15',
    skyHex: '#60A5FA',
    floorHex: '#334155',
    accentHex: '#EF4444',
    actionLabel: '⬆️ ¡Saltar Contenedor!',
    secondaryActionLabel: '⬇️ Pasar Semáforo',
    summary: 'Sprint urbano de 30 segundos por la avenida esquivando coches, furgonetas y semáforos.',
  },
  'action-fit-city': {
    archetype: 'runner-clouds',
    primaryHex: '#F59E0B',
    secondaryHex: '#06B6D4',
    skyHex: '#1E293B',
    floorHex: '#0F172A',
    accentHex: '#EF4444',
    actionLabel: '⚡ ¡Pies Rápidos!',
    secondaryActionLabel: '⬇️ Sentadilla Láser',
    summary: 'Cardio HIIT cinematográfico en 1ª persona con emboscada en ventana, láseres de drones y boxeo.',
  },
  'circus-run-3d': {
    archetype: 'runner-clouds',
    primaryHex: '#EF4444',
    secondaryHex: '#FACC15',
    skyHex: '#38BDF8',
    floorHex: '#FDE68A',
    accentHex: '#9333EA',
    actionLabel: '⬆️ ¡Saltar Aro!',
    secondaryActionLabel: '⬇️ Trapecio',
    summary: 'Carrera en 1ª persona por el Gran Circo con Payaso Gigante delante y giros 180° sorpresa atrás.',
  },
  'circus-bizarre-3d': {
    archetype: 'runner-clouds',
    primaryHex: '#C026D3',
    secondaryHex: '#FACC15',
    skyHex: '#160D2B',
    floorHex: '#7E1037',
    accentHex: '#22D3EE',
    actionLabel: '⬆️ ¡Saltar Aro!',
    secondaryActionLabel: '🌀 Recorrido 3D',
    summary: 'Recorrido de 1:30 por dentro del Circo Bizarro clonado con bombillas parpadeantes, Pomni gigante y cañón.',
  },
  'huida-jurasica-jungla': {
    archetype: 'runner-jungle-trex',
    primaryHex: '#0EA5E9',
    secondaryHex: '#F59E0B',
    skyHex: '#34D399',
    floorHex: '#92400E',
    accentHex: '#EA580C',
    actionLabel: '⬆️ ¡Saltar Tronco!',
    secondaryActionLabel: '⬇️ Agacharse',
    summary: 'Puentes de madera maya, cascadas y un T-Rex naranja persiguiendo a Moko.',
  },
  'huida-jurasica': {
    archetype: 'runner-jungle-trex',
    primaryHex: '#0EA5E9',
    secondaryHex: '#FACC15',
    skyHex: '#4ADE80',
    floorHex: '#78350F',
    accentHex: '#16A34A',
    actionLabel: '⬆️ ¡Saltar Cráter!',
    secondaryActionLabel: '⬇️ Esquivar',
    summary: 'Persecución jurásica con huevos dorados y T-Rex verde gigante detrás.',
  },
  'dont-get-caught': {
    archetype: 'runner-boulder',
    primaryHex: '#0EA5E9',
    secondaryHex: '#F97316',
    skyHex: '#38BDF8',
    floorHex: '#15803D',
    accentHex: '#78716C',
    actionLabel: '⬆️ ¡Saltar Tronco!',
    secondaryActionLabel: '⬇️ Esquivar',
    summary: 'Una enorme roca rodante persigue a Moko por la senda del bosque.',
  },
  'moko-basket': {
    archetype: 'basket-3d',
    primaryHex: '#EA580C',
    secondaryHex: '#FACC15',
    skyHex: '#1E293B',
    floorHex: '#D97706',
    accentHex: '#FFFFFF',
    actionLabel: '🏀 ¡Lanzar a Canasta!',
    secondaryActionLabel: '🙌 Atrapar Balón',
    summary: 'Pista de parqué, tablero con aro y balones lanzados con guantes en directo.',
  },
  'super-goalkeeper-strikers': {
    archetype: 'goalkeeper',
    primaryHex: '#0EA5E9',
    secondaryHex: '#22C55E',
    skyHex: '#38BDF8',
    floorHex: '#16A34A',
    accentHex: '#FFFFFF',
    actionLabel: '🧤 ¡Despejar Balón!',
    secondaryActionLabel: '⚡ Estirada Rápida',
    summary: 'Chutadores en el área disparando balones hacia la portería.',
  },
  'super-goalkeeper': {
    archetype: 'goalkeeper',
    primaryHex: '#2563EB',
    secondaryHex: '#22C55E',
    skyHex: '#60A5FA',
    floorHex: '#15803D',
    accentHex: '#FACC15',
    actionLabel: '🧤 ¡Parar Tiro!',
    secondaryActionLabel: '⚡ Bloqueo Central',
    summary: 'Portería completa con balones dirigidos a las escuadras.',
  },
  'super-goalkeeper-2d': {
    archetype: 'goalkeeper',
    primaryHex: '#0284C7',
    secondaryHex: '#4ADE80',
    skyHex: '#7DD3FC',
    floorHex: '#22C55E',
    accentHex: '#FFFFFF',
    actionLabel: '🧤 ¡Parada 2D!',
    secondaryActionLabel: '⚡ Reflejo Rápido',
    summary: 'Modo portería ligero para respuesta instantánea en cualquier Smart TV.',
  },
  'moko-laberinto': {
    archetype: 'maze',
    primaryHex: '#10B981',
    secondaryHex: '#A855F7',
    skyHex: '#38BDF8',
    floorHex: '#DCFCE7',
    accentHex: '#FACC15',
    actionLabel: '🌀 ¡Impulso Portal!',
    secondaryActionLabel: '🧭 Cambiar Camino',
    summary: 'Laberinto de setos verdes con estrellas flotantes y Portal Arcoíris.',
  },
  'fruit-catcher-3d': {
    archetype: 'fruit-catcher',
    primaryHex: '#EF4444',
    secondaryHex: '#84CC16',
    skyHex: '#7DD3FC',
    floorHex: '#65A30D',
    accentHex: '#F59E0B',
    actionLabel: '🍎 ¡Coger Fruta!',
    secondaryActionLabel: '🧺 Mover Cesta',
    summary: 'Prado soleado con manzanas, plátanos y cestas recogiendo puntos.',
  },
  'fruit-catcher': {
    archetype: 'fruit-catcher',
    primaryHex: '#E11D48',
    secondaryHex: '#FACC15',
    skyHex: '#BAE6FD',
    floorHex: '#4ADE80',
    accentHex: '#FB923C',
    actionLabel: '🍓 ¡Atrapar Fruta!',
    secondaryActionLabel: '🧺 Esquivar',
    summary: 'Lluvia colorida de frutas cayendo del cielo hacia la cesta.',
  },
  'limpia-pantalla': {
    archetype: 'limpia-slime',
    primaryHex: '#84CC16',
    secondaryHex: '#22D3EE',
    skyHex: '#E0F2FE',
    floorHex: '#4ADE80',
    accentHex: '#F472B6',
    actionLabel: '🧽 ¡Limpiar Slime!',
    secondaryActionLabel: '✨ Súper Pasada',
    summary: 'Burbujas de slime verde despejándose para revelar un paisaje oculto.',
  },
  'fruit-saber-libre': {
    archetype: 'fruit-saber',
    primaryHex: '#10B981',
    secondaryHex: '#22D3EE',
    skyHex: '#0F172A',
    floorHex: '#1E293B',
    accentHex: '#EF4444',
    actionLabel: '⚔️ ¡Cortar Frutas!',
    secondaryActionLabel: '✨ Tajo Doble',
    summary: 'Frutas volando al aire cortadas por sables luminosos.',
  },
  'fruit-saber': {
    archetype: 'fruit-saber',
    primaryHex: '#3B82F6',
    secondaryHex: '#FACC15',
    skyHex: '#1E1B4B',
    floorHex: '#312E81',
    accentHex: '#F43F5E',
    actionLabel: '⚔️ ¡Tajo Combo!',
    secondaryActionLabel: '✨ Flecha Luz',
    summary: 'Cortes direccionales con estelas brillantes al ritmo.',
  },
  'topo-loco': {
    archetype: 'topo-loco',
    primaryHex: '#F59E0B',
    secondaryHex: '#22C55E',
    skyHex: '#7DD3FC',
    floorHex: '#65A30D',
    accentHex: '#78350F',
    actionLabel: '🔨 ¡Dar al Topo!',
    secondaryActionLabel: '⚡ Golpe Doble',
    summary: 'Madrigueras en la pradera con topos simpáticos asomando rápido.',
  },
  'moko-dance': {
    archetype: 'dance-stage',
    primaryHex: '#D946EF',
    secondaryHex: '#38BDF8',
    skyHex: '#311042',
    floorHex: '#4C1D95',
    accentHex: '#FACC15',
    actionLabel: '💃 ¡Paso de Baile!',
    secondaryActionLabel: '🧊 ¡Estatua!',
    summary: 'Escenario disco con focos de colores y pasos de baile congelados.',
  },
  'moko-disco': {
    archetype: 'dance-stage',
    primaryHex: '#8B5CF6',
    secondaryHex: '#22D3EE',
    skyHex: '#090D16',
    floorHex: '#1E1B4B',
    accentHex: '#EC4899',
    actionLabel: '🕺 ¡Combo Neón!',
    secondaryActionLabel: '🧊 Congelar',
    summary: 'Pista neón con ondas musicales y luces sincronizadas.',
  },
  'moko-remo': {
    archetype: 'runner-clouds',
    primaryHex: '#0284C7',
    secondaryHex: '#FACC15',
    skyHex: '#7DD3FC',
    floorHex: '#0284C7',
    accentHex: '#22C55E',
    actionLabel: '🛶 ¡Remar Más Rápido!',
    secondaryActionLabel: '🌊 Paseo por el Valle',
    summary: 'Canoa 3D en primera persona con remos en tus manos avanzando por un río de bosques, puentes y montañas.',
  },
  'espejo-loco': {
    archetype: 'dance-stage',
    primaryHex: '#EC4899',
    secondaryHex: '#FDE047',
    skyHex: '#2E1065',
    floorHex: '#4C1D95',
    accentHex: '#38BDF8',
    actionLabel: '🪞 ¡Hacer Silueta!',
    secondaryActionLabel: '📸 ¡Flash Show!',
    summary: 'Muros gigantes de espuma con siluetas locas acercándose al escenario de TV.',
  },
  'pose-dojo-2d': {
    archetype: 'dance-stage',
    primaryHex: '#0EA5E9',
    secondaryHex: '#F43F5E',
    skyHex: '#FEF3C7',
    floorHex: '#B45309',
    accentHex: '#EF4444',
    actionLabel: '🥋 ¡Pose Ninja!',
    secondaryActionLabel: '⚖️ Equilibrio',
    summary: 'Dojo japonés luminoso con posturas marciales divertidas.',
  },
  'pose-dojo-3d': {
    archetype: 'dance-stage',
    primaryHex: '#6366F1',
    secondaryHex: '#F59E0B',
    skyHex: '#312E81',
    floorHex: '#78350F',
    accentHex: '#FBBF24',
    actionLabel: '🥋 ¡Postura 3D!',
    secondaryActionLabel: '⚡ Holograma',
    summary: 'Templo Dojo en volumen completo con hologramas de poses.',
  },
  'ar-blocks': {
    archetype: 'dance-stage',
    primaryHex: '#EF4444',
    secondaryHex: '#38BDF8',
    skyHex: '#0F172A',
    floorHex: '#1E293B',
    accentHex: '#F43F5E',
    actionLabel: '🧱 ¡Esquivar Bloque!',
    secondaryActionLabel: '🤸 Agacharse',
    summary: 'Bloques láser rojos aproximándose mientras la silueta los esquiva.',
  },
  'floor-is-lava-3d': {
    archetype: 'lava-jump',
    primaryHex: '#F97316',
    secondaryHex: '#FACC15',
    skyHex: '#450A0A',
    floorHex: '#DC2626',
    accentHex: '#FB923C',
    actionLabel: '🌋 ¡Saltar Plataforma!',
    secondaryActionLabel: '⚡ Doble Salto',
    summary: 'Islas seguras flotando sobre un lago incandescente de lava.',
  },
  'monky-jump': {
    archetype: 'lava-jump',
    primaryHex: '#EAB308',
    secondaryHex: '#22C55E',
    skyHex: '#38BDF8',
    floorHex: '#16A34A',
    accentHex: '#F59E0B',
    actionLabel: '🐒 ¡Salto Mono!',
    secondaryActionLabel: '⚡ Súper Impulso',
    summary: 'Saltos acrobáticos encadenados en la selva Monkyplay.',
  },
  'jump-contest': {
    archetype: 'lava-jump',
    primaryHex: '#0EA5E9',
    secondaryHex: '#FACC15',
    skyHex: '#60A5FA',
    floorHex: '#10B981',
    accentHex: '#EC4899',
    actionLabel: '🏆 ¡Salto Récord!',
    secondaryActionLabel: '⚡ Turbo',
    summary: 'Plataformas de salto vertical para batir marcas de altura.',
  },
  'cartoon-jump': {
    archetype: 'lava-jump',
    primaryHex: '#F59E0B',
    secondaryHex: '#38BDF8',
    skyHex: '#BAE6FD',
    floorHex: '#4ADE80',
    accentHex: '#0EA5E9',
    actionLabel: '💦 ¡Saltar Charco!',
    secondaryActionLabel: '🌈 Chapoteo',
    summary: 'Jardín alegre con charcos de colores brillantes para los peques.',
  },
  'youtube-runner': {
    archetype: 'runner-clouds',
    primaryHex: '#DC2626',
    secondaryHex: '#FACC15',
    skyHex: '#1E293B',
    floorHex: '#EF4444',
    accentHex: '#FFFFFF',
    actionLabel: '▶️ ¡Reto Ritmo!',
    secondaryActionLabel: '⬇️ Agacharse',
    summary: 'Pista interactiva sincronizada con saltos y acciones musicales.',
  },
};

function buildPresetFromCatalog(entry: MokoGameCatalogEntry): ShowcaseGamePreset {
  const override = ARCHETYPE_BY_GAME[entry.id];
  if (override) {
    return {
      id: entry.id,
      title: entry.title,
      shortTitle: entry.shortTitle,
      categoryLabel: entry.categoryLabel,
      ...override,
    };
  }
  // Future-proof fallback: any new game added to MOKO_GAMES_CATALOG automatically gets a tailored live preset!
  const fallbackArchetype: ShowcaseMechanicArchetype =
    entry.category === 'manos'
      ? 'goalkeeper'
      : entry.category === 'baile'
        ? 'dance-stage'
        : entry.category === 'saltos'
          ? 'lava-jump'
          : 'runner-clouds';

  return {
    id: entry.id,
    title: entry.title,
    shortTitle: entry.shortTitle,
    categoryLabel: entry.categoryLabel,
    archetype: fallbackArchetype,
    primaryHex: '#0EA5E9',
    secondaryHex: '#FACC15',
    skyHex: '#38BDF8',
    floorHex: '#22C55E',
    accentHex: '#F97316',
    actionLabel: '⚡ ¡Acción!',
    secondaryActionLabel: '⬇️ Esquivar',
    summary: entry.subtitle,
  };
}

/**
 * Automatically derived from MOKO_GAMES_CATALOG so every existing and future Moko game
 * appears in the Design Lab selector without extra wiring.
 */
export const SHOWCASE_GAMES: ShowcaseGamePreset[] = MOKO_GAMES_CATALOG.map(buildPresetFromCatalog);
