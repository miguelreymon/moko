export type ActionSceneId =
  | 'sprint-warmup'
  | 'window-reveal'
  | 'window-fast-feet'
  | 'active-recovery'
  | 'drone-lasers'
  | 'combat-drones'
  | 'final-escape';

export type ActionCueKind =
  | 'NONE'
  | 'RUN'
  | 'FAST_FEET'
  | 'JUMP'
  | 'SQUAT'
  | 'DODGE_LEFT'
  | 'DODGE_RIGHT'
  | 'PUNCH_LEFT'
  | 'PUNCH_RIGHT'
  | 'RECOVER';

export interface ActionSceneSegment {
  id: ActionSceneId;
  chapterNumber: string;
  title: string;
  exerciseLabel: string;
  startSec: number;
  endSec: number;
  intensity: 'rest' | 'high' | 'extreme';
  kcalPerSec: number;
  introVoice: string;
  bannerText: string;
}

export const ACTION_FIT_TOTAL_DURATION_SEC = 150;

export const ACTION_FIT_TIMELINE: ActionSceneSegment[] = [
  {
    id: 'sprint-warmup',
    chapterNumber: '01',
    title: 'Persecución en la Avenida',
    exerciseLabel: 'Trote y Saltos',
    startSec: 0,
    endSec: 24,
    intensity: 'high',
    kcalPerSec: 0.19,
    introVoice: '¡En marcha! Trota en el sitio y esquiva las barreras de la avenida.',
    bannerText: 'CORRE EN EL SITIO · ESQUIVA LA AVENIDA',
  },
  {
    id: 'window-reveal',
    chapterNumber: '02',
    title: '¡Emboscada en la Ventana!',
    exerciseLabel: 'Alerta de Tirador',
    startSec: 24,
    endSec: 29,
    intensity: 'extreme',
    kcalPerSec: 0.14,
    introVoice: '¡Cuidado! ¡Arriba en la ventana! ¡Prepárate para saltar!',
    bannerText: '¡EMBOSCADA EN EL 2º PISO!',
  },
  {
    id: 'window-fast-feet',
    chapterNumber: '02',
    title: 'Ráfaga a los Pies',
    exerciseLabel: 'Skipping / Pies Rápidos',
    startSec: 29,
    endSec: 56,
    intensity: 'extreme',
    kcalPerSec: 0.28,
    introVoice: '¡Pies rápidos! ¡Salta sin parar para esquivar las ráfagas!',
    bannerText: '¡SALTA RÁPIDO · ESQUIVA LAS BALAS!',
  },
  {
    id: 'active-recovery',
    chapterNumber: '03',
    title: 'Recuperación Táctica',
    exerciseLabel: 'Trote Suave · Respira',
    startSec: 56,
    endSec: 68,
    intensity: 'rest',
    kcalPerSec: 0.1,
    introVoice: 'Bien hecho. Respira hondo, mantén el trote suave. Se acerca un dron.',
    bannerText: 'DESCANSO ACTIVO · RESPIRA',
  },
  {
    id: 'drone-lasers',
    chapterNumber: '04',
    title: 'Dron de Asalto · Láseres',
    exerciseLabel: 'Sentadillas y Esquivas',
    startSec: 68,
    endSec: 98,
    intensity: 'high',
    kcalPerSec: 0.25,
    introVoice: '¡Dron al frente! Agáchate bajo el láser rojo y esquiva a los lados.',
    bannerText: 'SENTADILLA AL LÁSER · ESQUIVA LATERAL',
  },
  {
    id: 'combat-drones',
    chapterNumber: '05',
    title: 'Combate Cercano · Enjambre',
    exerciseLabel: 'Boxeo · Puñetazos',
    startSec: 98,
    endSec: 124,
    intensity: 'extreme',
    kcalPerSec: 0.27,
    introVoice: '¡Enjambre de drones! ¡Lanza puñetazos izquierda y derecha!',
    bannerText: '¡GOLPEA LOS DRONES AL RITMO!',
  },
  {
    id: 'final-escape',
    chapterNumber: '06',
    title: 'Fuga Final · Sprint Máximo',
    exerciseLabel: 'Sprint HIIT Total',
    startSec: 124,
    endSec: 150,
    intensity: 'extreme',
    kcalPerSec: 0.31,
    introVoice: '¡Últimos veinticinco segundos! ¡Sprint a tope hasta la extracción!',
    bannerText: '¡SPRINT FINAL HASTA LA EXTRACCIÓN!',
  },
];

export function getSceneAtTime(elapsedSec: number): ActionSceneSegment {
  for (const seg of ACTION_FIT_TIMELINE) {
    if (elapsedSec >= seg.startSec && elapsedSec < seg.endSec) {
      return seg;
    }
  }
  return ACTION_FIT_TIMELINE[ACTION_FIT_TIMELINE.length - 1];
}

export interface ActionCueMeta {
  kind: ActionCueKind;
  headline: string;
  subline: string;
  accentHex: string;
  borderClass: string;
  bgClass: string;
  arrow: 'up' | 'down' | 'left' | 'right' | 'feet' | 'punch' | 'run' | 'none';
}

export const ACTION_CUE_UI: Record<ActionCueKind, ActionCueMeta> = {
  NONE: {
    kind: 'NONE',
    headline: '',
    subline: '',
    accentHex: '#94a3b8',
    borderClass: 'border-white/15',
    bgClass: 'bg-slate-950/60',
    arrow: 'none',
  },
  RUN: {
    kind: 'RUN',
    headline: 'RODILLAS ARRIBA',
    subline: 'Mantén el sprint en el sitio',
    accentHex: '#06b6d4',
    borderClass: 'border-cyan-400/70',
    bgClass: 'bg-slate-950/75',
    arrow: 'run',
  },
  FAST_FEET: {
    kind: 'FAST_FEET',
    headline: '¡PIES RÁPIDOS!',
    subline: 'Salta rápido sin parar · Esquiva las ráfagas',
    accentHex: '#f59e0b',
    borderClass: 'border-amber-400',
    bgClass: 'bg-slate-950/80',
    arrow: 'feet',
  },
  JUMP: {
    kind: 'JUMP',
    headline: '¡SALTA!',
    subline: 'Salta la barrera ahora',
    accentHex: '#f59e0b',
    borderClass: 'border-amber-400',
    bgClass: 'bg-slate-950/80',
    arrow: 'up',
  },
  SQUAT: {
    kind: 'SQUAT',
    headline: '¡SENTADILLA!',
    subline: 'Agáchate bajo el láser rojo',
    accentHex: '#ef4444',
    borderClass: 'border-red-500',
    bgClass: 'bg-slate-950/80',
    arrow: 'down',
  },
  DODGE_LEFT: {
    kind: 'DODGE_LEFT',
    headline: '¡IZQUIERDA!',
    subline: 'Paso rápido a la izquierda',
    accentHex: '#06b6d4',
    borderClass: 'border-cyan-400',
    bgClass: 'bg-slate-950/80',
    arrow: 'left',
  },
  DODGE_RIGHT: {
    kind: 'DODGE_RIGHT',
    headline: '¡DERECHA!',
    subline: 'Paso rápido a la derecha',
    accentHex: '#06b6d4',
    borderClass: 'border-cyan-400',
    bgClass: 'bg-slate-950/80',
    arrow: 'right',
  },
  PUNCH_LEFT: {
    kind: 'PUNCH_LEFT',
    headline: '¡PUÑO IZQ!',
    subline: 'Golpea el dron ahora',
    accentHex: '#06b6d4',
    borderClass: 'border-cyan-400',
    bgClass: 'bg-slate-950/80',
    arrow: 'punch',
  },
  PUNCH_RIGHT: {
    kind: 'PUNCH_RIGHT',
    headline: '¡PUÑO DER!',
    subline: 'Golpea el dron ahora',
    accentHex: '#f59e0b',
    borderClass: 'border-amber-400',
    bgClass: 'bg-slate-950/80',
    arrow: 'punch',
  },
  RECOVER: {
    kind: 'RECOVER',
    headline: 'RESPIRA · TROTE SUAVE',
    subline: 'Recupera ritmo para la siguiente escena',
    accentHex: '#10b981',
    borderClass: 'border-emerald-400/60',
    bgClass: 'bg-slate-950/70',
    arrow: 'none',
  },
};

export function formatMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
