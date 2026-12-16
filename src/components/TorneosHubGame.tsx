import {
  type CSSProperties,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Award, Grid2X2, Play, Trophy, Users, X } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { MOKO_GAMES_CATALOG, type MokoGameCatalogEntry } from '../data/mokoGamesCatalog';
import type {
  GameId,
  MiniSkeletonPoint,
  TorneosCategoryId,
  TorneosModalId,
} from '../types/game';
import { loadMokoProgress } from '../utils/mokoProgress';
import { liveTelemetryBus } from '../utils/telemetryBus';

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

const ART_W = 1672;
const ART_H = 941;

type ScreenCategory = 'todos' | 'deportes' | 'aventuras' | 'musica' | 'puzzle';
type StageElementKind = 'back' | 'tab' | 'card';

interface ScreenStageItem {
  key: string;
  label: string;
  kind: StageElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  tabCategory?: ScreenCategory;
  gameId?: GameId;
  categories?: ScreenCategory[];
  playableHint?: string;
}

const STAGE_ITEMS: ScreenStageItem[] = [
  // Top-left circular Back arrow button
  {
    key: 'back',
    label: 'Volver al menú principal',
    kind: 'back',
    x: 72,
    y: 22,
    w: 100,
    h: 94,
  },
  // Top Category Tabs (exact pixel alignment on 1672x941 artwork)
  {
    key: 'tab-todos',
    label: 'Todos',
    kind: 'tab',
    x: 270,
    y: 136,
    w: 222,
    h: 80,
    tabCategory: 'todos',
  },
  {
    key: 'tab-deportes',
    label: 'Deportes',
    kind: 'tab',
    x: 502,
    y: 138,
    w: 208,
    h: 76,
    tabCategory: 'deportes',
  },
  {
    key: 'tab-aventuras',
    label: 'Aventuras',
    kind: 'tab',
    x: 724,
    y: 138,
    w: 214,
    h: 76,
    tabCategory: 'aventuras',
  },
  {
    key: 'tab-musica',
    label: 'Música',
    kind: 'tab',
    x: 950,
    y: 138,
    w: 204,
    h: 76,
    tabCategory: 'musica',
  },
  {
    key: 'tab-puzzle',
    label: 'Puzzle',
    kind: 'tab',
    x: 1166,
    y: 138,
    w: 196,
    h: 76,
    tabCategory: 'puzzle',
  },
  // Row 1 Game Cards (Indices 6..9)
  {
    key: 'card-futbol-loco',
    label: 'Fútbol Loco',
    kind: 'card',
    x: 130,
    y: 242,
    w: 364,
    h: 262,
    gameId: 'super-goalkeeper-strikers',
    categories: ['todos', 'deportes'],
    playableHint: 'Súper Portero Chutadores 3D',
  },
  {
    key: 'card-salta-islas',
    label: 'Salta Islas',
    kind: 'card',
    x: 494,
    y: 242,
    w: 356,
    h: 262,
    gameId: 'floor-is-lava-3d',
    categories: ['todos', 'deportes', 'aventuras'],
    playableHint: 'El Suelo es Lava 3D',
  },
  {
    key: 'card-memoria-colorida',
    label: 'Memoria Colorida',
    kind: 'card',
    x: 844,
    y: 242,
    w: 358,
    h: 262,
    gameId: 'pose-dojo-3d',
    categories: ['todos', 'musica', 'puzzle'],
    playableHint: 'Dojo de Poses 3D',
  },
  {
    key: 'card-laberinto-moko',
    label: 'Laberinto Moko',
    kind: 'card',
    x: 1200,
    y: 242,
    w: 342,
    h: 262,
    gameId: 'moko-laberinto',
    categories: ['todos', 'aventuras', 'puzzle'],
    playableHint: 'Laberinto Moko 3D · Estrellas y Portal',
  },
  // Row 2 Game Cards (Indices 10..13)
  {
    key: 'card-pinta-y-juega',
    label: 'Pinta y Juega',
    kind: 'card',
    x: 130,
    y: 510,
    w: 364,
    h: 264,
    gameId: 'limpia-pantalla',
    categories: ['todos', 'musica', 'puzzle'],
    playableHint: '¡Limpia la Pantalla! (Slime)',
  },
  {
    key: 'card-carrera-coches',
    label: 'Carrera de Coches',
    kind: 'card',
    x: 494,
    y: 510,
    w: 356,
    h: 264,
    gameId: 'speed-run-3d',
    categories: ['todos', 'deportes', 'aventuras'],
    playableHint: 'Speed Run 3D · Nubes',
  },
  {
    key: 'card-caza-estrellas',
    label: 'Caza Estrellas',
    kind: 'card',
    x: 844,
    y: 510,
    w: 358,
    h: 264,
    gameId: 'fruit-catcher-3d',
    categories: ['todos', 'aventuras'],
    playableHint: 'Cazafrutas 3D',
  },
  {
    key: 'card-bloques-magicos',
    label: 'Bloques Mágicos',
    kind: 'card',
    x: 1200,
    y: 510,
    w: 342,
    h: 264,
    gameId: 'ar-blocks',
    categories: ['todos', 'puzzle'],
    playableHint: '¡No Toques los Bloques! (AR)',
  },
];

const CATEGORY_QUICK_GAMES: Record<
  Exclude<ScreenCategory, 'todos'>,
  { id: GameId; label: string }[]
> = {
  deportes: [
    { id: 'moko-remo', label: 'Moko Remo Canoas' },
    { id: 'moko-basket', label: 'Baloncesto 3D' },
    { id: 'super-goalkeeper-strikers', label: 'Chutadores 3D' },
    { id: 'super-goalkeeper', label: 'Portero 3D' },
    { id: 'floor-is-lava-3d', label: 'Suelo es Lava' },
    { id: 'speed-run-3d', label: 'Speed Run 3D' },
    { id: 'jump-contest', label: 'Concurso Saltos' },
  ],
  aventuras: [
    { id: 'moko-remo', label: 'Moko Remo Canoas' },
    { id: 'moko-laberinto', label: 'Laberinto Moko 3D' },
    { id: 'huida-jurasica-jungla', label: 'Templo Jungla' },
    { id: 'huida-jurasica', label: 'Huida T-Rex' },
    { id: 'dont-get-caught', label: 'Que no te pille' },
    { id: 'fruit-catcher-3d', label: 'Cazafrutas 3D' },
    { id: 'monky-jump', label: 'Monkyplay Monos' },
  ],
  musica: [
    { id: 'espejo-loco', label: 'Espejo Loco Siluetas' },
    { id: 'moko-dance', label: 'Moko Dance 3D' },
    { id: 'moko-disco', label: 'Moko Disco Neón' },
    { id: 'pose-dojo-3d', label: 'Dojo Poses 3D' },
    { id: 'pose-dojo-2d', label: 'Dojo Poses 2D' },
    { id: 'youtube-runner', label: 'YouTube Retos' },
  ],
  puzzle: [
    { id: 'espejo-loco', label: 'Espejo Loco Siluetas' },
    { id: 'moko-laberinto', label: 'Laberinto Moko 3D' },
    { id: 'ar-blocks', label: 'Bloques AR' },
    { id: 'limpia-pantalla', label: 'Limpia Slime' },
    { id: 'topo-loco', label: 'Topo Loco 3D' },
    { id: 'fruit-saber-libre', label: 'Ninja Libre' },
    { id: 'fruit-saber', label: 'Ninja Flechas' },
  ],
};

function clamp01(v: number): number {
  return Math.max(0.02, Math.min(0.98, v));
}

const HAND_DWELL_RING_RADIUS = 38;
const HAND_DWELL_RING_CIRCUMFERENCE = 2 * Math.PI * HAND_DWELL_RING_RADIUS;

function MokoBlueHandCursor({
  tapping,
  hovering,
  ringCircleRef,
}: {
  tapping: boolean;
  hovering: boolean;
  ringCircleRef: RefObject<SVGCircleElement | null>;
}) {
  return (
    <div className="relative select-none pointer-events-none">
      {tapping && (
        <span className="absolute left-0 top-0 w-24 h-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-[#FACC15] bg-white/35 animate-ping" />
      )}
      <svg
        viewBox="0 0 96 96"
        className={`absolute left-0 top-0 w-24 h-24 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150 drop-shadow-[0_0_8px_rgba(250,204,21,0.55)] ${
          hovering ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      >
        <circle
          cx="48"
          cy="48"
          r={HAND_DWELL_RING_RADIUS}
          fill="rgba(15,23,42,0.22)"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="7"
        />
        <circle
          ref={ringCircleRef}
          cx="48"
          cy="48"
          r={HAND_DWELL_RING_RADIUS}
          fill="none"
          stroke="#FDE047"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={HAND_DWELL_RING_CIRCUMFERENCE}
          strokeDashoffset={HAND_DWELL_RING_CIRCUMFERENCE}
          transform="rotate(-90 48 48)"
        />
      </svg>
      <div className="relative -translate-x-[42%] -translate-y-[16%]">
        <svg
          viewBox="0 0 84 96"
          className={`w-16 h-18 sm:w-20 sm:h-22 drop-shadow-[0_6px_10px_rgba(0,25,90,0.45)] transition-transform duration-100 ${
            tapping ? 'scale-75 rotate-[-10deg]' : hovering ? 'scale-105' : 'scale-100'
          }`}
          aria-hidden="true"
        >
          <path
            d="M25,74 L17,84 L32,82 L37,92 L46,83 L58,90 L57,76 Z"
            fill="#0044CC"
            stroke="#FFFFFF"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          <path
            d="M32,10 C32,4 44,4 44,10 L44,36 C47,33 54,34 55,40 C58,38 65,39 65,46 C69,45 74,49 73,56 L70,69 C68,78 58,83 45,83 C32,83 24,76 20,66 L12,52 C8,46 15,39 21,44 L29,51 L29,12 C29,11 32,10 32,10 Z"
            fill={hovering ? '#2575FF' : '#1166FF'}
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}

function CatalogCardThumb({ entry }: { entry: MokoGameCatalogEntry }) {
  const [failed, setFailed] = useState(false);

  if (!entry.imageUrl || failed) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br ${entry.accentGradient} flex items-center justify-center`}
      >
        <Play className="w-10 h-10 text-white fill-white/80 drop-shadow" />
      </div>
    );
  }

  return (
    <img
      src={entry.imageUrl}
      alt={entry.title}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
}

interface TorneosHubGameProps {
  onLaunchGame: (game: GameId) => void;
  onStartCup: (cup: TournamentCup) => void;
  onBackToMenu: () => void;
  disableHandCursor?: boolean;
  externalCategory?: TorneosCategoryId;
  onCategoryChange?: (category: TorneosCategoryId) => void;
  externalModal?: TorneosModalId;
  onModalChange?: (modal: TorneosModalId) => void;
  externalFocusedIdx?: number;
  onFocusedIdxChange?: (idx: number) => void;
}

export function TorneosHubGame({
  onLaunchGame,
  onStartCup,
  onBackToMenu,
  disableHandCursor = false,
  externalCategory,
  onCategoryChange,
  externalModal,
  onModalChange,
  externalFocusedIdx,
  onFocusedIdxChange,
}: TorneosHubGameProps) {
  const [localCategory, setLocalCategory] = useState<ScreenCategory>('todos');
  const [localFocusedIdx, setLocalFocusedIdx] = useState(6);
  const [pressedIdx, setPressedIdx] = useState<number | null>(null);
  const [localModal, setLocalModal] = useState<'none' | 'cups' | 'all-games'>('none');
  const [progress] = useState(() => loadMokoProgress());

  const selectedCategory = externalCategory ?? localCategory;
  const focusedIdx = externalFocusedIdx ?? localFocusedIdx;
  const activeModal = externalModal ?? localModal;
  const focusedIdxRef = useRef(focusedIdx);
  focusedIdxRef.current = focusedIdx;
  const onCategoryChangeRef = useRef(onCategoryChange);
  onCategoryChangeRef.current = onCategoryChange;
  const onFocusedIdxChangeRef = useRef(onFocusedIdxChange);
  onFocusedIdxChangeRef.current = onFocusedIdxChange;
  const onModalChangeRef = useRef(onModalChange);
  onModalChangeRef.current = onModalChange;

  useEffect(() => {
    if (externalCategory !== undefined) setLocalCategory(externalCategory);
  }, [externalCategory]);

  useEffect(() => {
    if (externalFocusedIdx !== undefined) setLocalFocusedIdx(externalFocusedIdx);
  }, [externalFocusedIdx]);

  useEffect(() => {
    if (externalModal !== undefined) setLocalModal(externalModal);
  }, [externalModal]);

  const setSelectedCategory = useCallback((next: ScreenCategory) => {
    setLocalCategory(next);
    onCategoryChangeRef.current?.(next);
  }, []);

  const setFocusedIdx = useCallback(
    (updater: number | ((prev: number) => number)) => {
      const prev = focusedIdxRef.current;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return;
      focusedIdxRef.current = next;
      setLocalFocusedIdx(next);
      onFocusedIdxChangeRef.current?.(next);
    },
    [],
  );

  const setActiveModal = useCallback((next: 'none' | 'cups' | 'all-games') => {
    setLocalModal(next);
    onModalChangeRef.current?.(next);
  }, []);

  const [handActive, setHandActive] = useState(false);
  const [handHovering, setHandHovering] = useState(false);
  const [handTapping, setHandTapping] = useState(false);

  const pressTimerRef = useRef<number | null>(null);
  const launchTimerRef = useRef<number | null>(null);
  const cursorElRef = useRef<HTMLDivElement | null>(null);
  const ringCircleRef = useRef<SVGCircleElement | null>(null);
  const latestSkelRef = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
      if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
    };
  }, []);

  const activateStageItem = useCallback(
    (idx: number) => {
      const item = STAGE_ITEMS[idx];
      if (!item) return;

      setFocusedIdx(idx);
      setPressedIdx(null);
      requestAnimationFrame(() => setPressedIdx(idx));
      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = window.setTimeout(() => {
        setPressedIdx((cur) => (cur === idx ? null : cur));
      }, 260);

      soundFx.playHit();

      if (item.kind === 'back') {
        if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
        launchTimerRef.current = window.setTimeout(() => {
          onBackToMenu();
        }, 120);
        return;
      }

      if (item.kind === 'tab' && item.tabCategory) {
        setSelectedCategory(item.tabCategory);
        return;
      }

      if (item.kind === 'card' && item.gameId) {
        const target = item.gameId;
        if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
        launchTimerRef.current = window.setTimeout(() => {
          onLaunchGame(target);
        }, 160);
      }
    },
    [onBackToMenu, onLaunchGame],
  );

  // Keyboard D-Pad / Arrow navigation across Back (0), Tabs (1..5), Row1 (6..9), Row2 (10..13)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeModal !== 'none') {
        if (e.key === 'Escape' || e.code === 'Escape' || e.key === 'Backspace') {
          e.preventDefault();
          setActiveModal('none');
        }
        return;
      }

      if (e.key === 'Escape' || e.code === 'Backspace') {
        e.preventDefault();
        onBackToMenu();
        return;
      }

      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setFocusedIdx((cur) => {
          if (cur === 0) return 0;
          if (cur >= 1 && cur <= 5) return cur === 1 ? 0 : cur - 1;
          if (cur >= 6 && cur <= 9) return cur === 6 ? 6 : cur - 1;
          if (cur >= 10 && cur <= 13) return cur === 10 ? 10 : cur - 1;
          return cur;
        });
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setFocusedIdx((cur) => {
          if (cur === 0) return 1;
          if (cur >= 1 && cur <= 5) return cur === 5 ? 5 : cur + 1;
          if (cur >= 6 && cur <= 9) return cur === 9 ? 9 : cur + 1;
          if (cur >= 10 && cur <= 13) return cur === 13 ? 13 : cur + 1;
          return cur;
        });
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        setFocusedIdx((cur) => {
          if (cur >= 10 && cur <= 13) return cur - 4;
          if (cur >= 6 && cur <= 9) return Math.min(5, cur - 5);
          if (cur >= 1 && cur <= 5) return 0;
          return cur;
        });
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setFocusedIdx((cur) => {
          if (cur === 0) return 6;
          if (cur >= 1 && cur <= 5) return Math.min(9, cur + 5);
          if (cur >= 6 && cur <= 9) return cur + 4;
          return cur;
        });
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateStageItem(focusedIdx);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateStageItem, activeModal, focusedIdx, onBackToMenu]);

  // Mobile hand-skeleton air cursor support matching Moko Main Menu
  useEffect(() => {
    if (disableHandCursor) {
      latestSkelRef.current = null;
      setHandActive(false);
      setHandHovering(false);
      setHandTapping(false);
      return;
    }

    const pushSkel = (
      pkt: {
        playerSlot?: 1 | 2;
        skeleton?: MiniSkeletonPoint[];
        handPointerReady?: boolean;
      } | null,
    ) => {
      if (!pkt || pkt.playerSlot === 2) return;
      if (pkt.handPointerReady !== true) {
        latestSkelRef.current = null;
        return;
      }
      if (pkt.skeleton && pkt.skeleton.length >= 7) {
        latestSkelRef.current = { pts: pkt.skeleton, at: performance.now() };
      }
    };
    pushSkel(liveTelemetryBus.getLatest(1));
    const unsub = liveTelemetryBus.subscribeTelemetry(pushSkel);

    let rafId = 0;
    let lastMs = performance.now();
    let smoothX = 0.5;
    let smoothY = 0.5;
    let activeSide: 'left' | 'right' = 'right';
    let lastClickMs = 0;
    let dwellStartMs = 0;
    let lastHoveredEl: HTMLElement | null = null;
    let wasActive = false;
    let wasHovering = false;
    let tapFlashUntil = 0;

    const setRingProgress = (frac: number) => {
      const circle = ringCircleRef.current;
      if (!circle) return;
      const clamped = Math.max(0, Math.min(1, frac));
      circle.style.strokeDashoffset = String(HAND_DWELL_RING_CIRCUMFERENCE * (1 - clamped));
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastMs) / 1000));
      lastMs = now;

      const sk = latestSkelRef.current;
      const isFresh = Boolean(sk && now - sk.at < 500);

      if (isFresh && sk) {
        const pts = sk.pts;
        let ls = pts[1];
        let rs = pts[2];
        let le = pts[3];
        let re = pts[4];
        let lwPt = pts[5];
        let rwPt = pts[6];
        if ((ls?.v ?? 0) >= 0.24 && (rs?.v ?? 0) >= 0.24 && ls.x > rs.x + 0.05) {
          [ls, rs] = [rs, ls];
          [le, re] = [re, le];
          [lwPt, rwPt] = [rwPt, lwPt];
        }
        const lw = (lwPt?.v ?? 0) >= 0.24 ? lwPt : (le?.v ?? 0) >= 0.34 ? le : null;
        const rw = (rwPt?.v ?? 0) >= 0.24 ? rwPt : (re?.v ?? 0) >= 0.34 ? re : null;

        if (lw || rw) {
          if (!wasActive) {
            wasActive = true;
            setHandActive(true);
          }

          if (lw && rw) {
            const bias = activeSide === 'right' ? 0.085 : -0.085;
            activeSide = rw.y - bias < lw.y ? 'right' : 'left';
          } else {
            activeSide = rw ? 'right' : 'left';
          }

          const handPt = activeSide === 'right' ? rw! : lw!;
          const hasShoulders = Boolean(ls?.v >= 0.22 && rs?.v >= 0.22);
          const shCenterX = hasShoulders ? (ls.x + rs.x) * 0.5 : 0.5;
          const shCenterY = hasShoulders ? (ls.y + rs.y) * 0.5 : 0.45;

          const targetX = clamp01(
            0.5 + (handPt.x - shCenterX) * 2.15 + (shCenterX - 0.5) * 0.85,
          );
          const targetY = clamp01(0.54 + (handPt.y - (shCenterY - 0.04)) * 2.35);

          const alpha = 1 - Math.exp(-22 * dt);
          smoothX += (targetX - smoothX) * alpha;
          smoothY += (targetY - smoothY) * alpha;

          const px = smoothX * window.innerWidth;
          const py = smoothY * window.innerHeight;

          if (cursorElRef.current) {
            cursorElRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
          }

          const hitEl = document.elementFromPoint(px, py);
          const btnEl = hitEl?.closest('button, [role="button"]') as HTMLElement | null;
          const isValidBtn = Boolean(
            btnEl && !btnEl.hasAttribute('disabled') && btnEl.offsetParent !== null,
          );
          const activeBtn = isValidBtn ? btnEl : null;

          if (activeBtn !== lastHoveredEl) {
            if (lastHoveredEl) {
              lastHoveredEl.removeAttribute('data-hand-hover');
            }
            lastHoveredEl = activeBtn;
            dwellStartMs = activeBtn ? now + 120 : 0;
            setRingProgress(0);

            if (activeBtn) {
              activeBtn.setAttribute('data-hand-hover', 'true');
              const idxAttr = activeBtn.getAttribute('data-moko2-idx');
              if (idxAttr !== null) {
                const parsed = Number(idxAttr);
                if (!Number.isNaN(parsed)) setFocusedIdx(parsed);
              }
            }
          }

          const hoveringNow = Boolean(activeBtn);
          if (hoveringNow !== wasHovering) {
            wasHovering = hoveringNow;
            setHandHovering(hoveringNow);
            if (!hoveringNow) setRingProgress(0);
          }

          let dwellFrac = 0;
          if (activeBtn && dwellStartMs > 0) {
            dwellFrac = Math.max(0, Math.min(1, (now - dwellStartMs) / 1300));
            setRingProgress(dwellFrac);
          }

          if (activeBtn && now - lastClickMs > 950 && dwellFrac >= 1) {
            lastClickMs = now;
            dwellStartMs = now + 950;
            tapFlashUntil = now + 280;
            setHandTapping(true);
            setRingProgress(0);
            soundFx.playHit();
            activeBtn.click();
          }
        } else if (wasActive) {
          wasActive = false;
          setHandActive(false);
          setHandHovering(false);
          setRingProgress(0);
          wasHovering = false;
          if (lastHoveredEl) {
            lastHoveredEl.removeAttribute('data-hand-hover');
            lastHoveredEl = null;
          }
        }
      } else if (wasActive) {
        wasActive = false;
        setHandActive(false);
        setHandHovering(false);
        setRingProgress(0);
        wasHovering = false;
        if (lastHoveredEl) {
          lastHoveredEl.removeAttribute('data-hand-hover');
          lastHoveredEl = null;
        }
      }

      if (tapFlashUntil > 0 && now >= tapFlashUntil) {
        tapFlashUntil = 0;
        setHandTapping(false);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsub();
      if (lastHoveredEl) lastHoveredEl.removeAttribute('data-hand-hover');
    };
  }, [disableHandCursor]);

  const quickCategoryButtons = useMemo(() => {
    if (selectedCategory === 'todos') return null;
    return CATEGORY_QUICK_GAMES[selectedCategory];
  }, [selectedCategory]);

  return (
    <div className="w-screen h-screen bg-[#061529] flex items-center justify-center overflow-hidden select-none">
      <div className="moko-stage-adventures shadow-2xl">
        {STAGE_ITEMS.map((item, idx) => {
          const isFocused = focusedIdx === idx;
          const isPressed = isFocused && pressedIdx === idx;
          const isActiveTab =
            item.kind === 'tab' && item.tabCategory === selectedCategory;
          const matchesCategory =
            item.kind !== 'card' ||
            selectedCategory === 'todos' ||
            Boolean(item.categories?.includes(selectedCategory));

          const bgWidthPct = (ART_W / item.w) * 100;
          const bgHeightPct = (ART_H / item.h) * 100;
          const bgPosXPct = (item.x / (ART_W - item.w)) * 100;
          const bgPosYPct = (item.y / (ART_H - item.h)) * 100;

          const baseStyle: CSSProperties = {
            left: `${(item.x / ART_W) * 100}%`,
            top: `${(item.y / ART_H) * 100}%`,
            width: `${(item.w / ART_W) * 100}%`,
            height: `${(item.h / ART_H) * 100}%`,
            backgroundSize: `${bgWidthPct}% ${bgHeightPct}%`,
            backgroundPosition: `${bgPosXPct}% ${bgPosYPct}%`,
          };

          const shapeClass =
            item.kind === 'back'
              ? 'rounded-full cursor-pointer'
              : item.kind === 'tab'
                ? 'rounded-[3.5em] cursor-pointer'
                : 'moko-tile';

          const best = item.gameId ? (progress.records[item.gameId]?.bestScore ?? 0) : 0;

          return (
            <button
              key={item.key}
              type="button"
              data-moko2-idx={idx}
              aria-label={
                item.playableHint ? `${item.label} — ${item.playableHint}` : item.label
              }
              title={item.playableHint ?? item.label}
              onMouseEnter={() => setFocusedIdx(idx)}
              onFocus={() => setFocusedIdx(idx)}
              onClick={() => activateStageItem(idx)}
              className={`moko-item moko-item-adventures ${shapeClass}${
                isFocused || isActiveTab ? ' is-sel' : ''
              }${isPressed ? ' is-pressed' : ''}${
                !matchesCategory ? ' opacity-45 saturate-50' : ''
              }`}
              style={baseStyle}
            >
              {item.kind === 'card' && best > 0 && (
                <span
                  className="pointer-events-none absolute top-[5%] right-[5%] bg-slate-950/80 text-amber-300 font-mono tabular-nums font-extrabold px-[0.55em] py-[0.18em] rounded-[0.6em] border border-amber-300/60 shadow"
                  style={{ fontSize: '0.9em', lineHeight: 1.2 }}
                >
                  ★ {best}
                </span>
              )}
            </button>
          );
        })}

        {/* Bottom Grass Dock: Category Quick Games OR Torneos & All Games Shortcuts */}
        <div className="absolute inset-x-[2.2%] bottom-[2.4%] z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex flex-wrap items-center gap-[0.65em]">
            <button
              type="button"
              onClick={() => {
                soundFx.playHit();
                setActiveModal('cups');
              }}
              className="h-[2.6em] px-[1.05em] rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] hover:brightness-105 text-[#0033AA] font-cartoon font-extrabold border-2 border-white shadow-[0_3px_0_#B45309] inline-flex items-center gap-[0.45em] cursor-pointer whitespace-nowrap"
              style={{ fontSize: '1.05em' }}
            >
              <Trophy className="w-[1.05em] h-[1.05em]" />
              Copas Torneo
            </button>

            <button
              type="button"
              onClick={() => {
                soundFx.playHit();
                setActiveModal('all-games');
              }}
              className="h-[2.6em] px-[1.05em] rounded-full bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-110 text-white font-cartoon font-extrabold border-2 border-white shadow-[0_3px_0_#002280] inline-flex items-center gap-[0.45em] cursor-pointer whitespace-nowrap"
              style={{ fontSize: '1.05em' }}
            >
              <Grid2X2 className="w-[1.05em] h-[1.05em]" />
              Todos los modos ({MOKO_GAMES_CATALOG.length})
            </button>
          </div>

          {quickCategoryButtons && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-[0.5em] bg-slate-950/75 border-2 border-white/60 rounded-full px-[0.75em] py-[0.3em] shadow-xl">
              {quickCategoryButtons.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    soundFx.playHit();
                    onLaunchGame(g.id);
                  }}
                  className="h-[2.1em] px-[0.85em] rounded-full bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-110 text-white font-cartoon font-extrabold border border-white/90 shadow cursor-pointer whitespace-nowrap"
                  style={{ fontSize: '0.92em' }}
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tournament Cups Modal */}
      {activeModal === 'cups' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-3xl w-full shadow-[0_12px_0_#002B80] space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-2 border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA]">
                  <Award className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-cartoon text-2xl sm:text-3xl font-bold text-[#0033AA]">
                    Copas Torneo Moko
                  </h2>
                  <p className="text-xs sm:text-sm font-semibold text-slate-600">
                    3 pruebas seguidas sumando puntos para ganar el trofeo
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                aria-label="Cerrar copas"
                className="w-10 h-10 rounded-full bg-sky-100 hover:bg-sky-200 text-[#0044CC] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {MOKO_CUPS.map((cup) => (
                <div
                  key={cup.id}
                  className="bg-sky-50 border-[3px] border-[#0044CC] rounded-[26px] p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r ${cup.accentClass}`}
                    >
                      <Trophy className="w-3.5 h-3.5" />
                      COPA DE 3 PRUEBAS
                    </span>
                    <h3 className="font-cartoon text-2xl font-bold text-[#0033AA] mt-2">
                      {cup.title}
                    </h3>
                    <p className="text-xs sm:text-sm font-semibold text-slate-600 mt-1">
                      {cup.subtitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {cup.games.map((g, i) => (
                      <span
                        key={g.id}
                        className="text-xs font-extrabold text-[#0033AA] bg-white border-2 border-[#93C5FD] rounded-xl px-2.5 py-1"
                      >
                        {i + 1}. {g.label}
                      </span>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => onStartCup(cup)}
                    className="w-full h-12 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] hover:brightness-105 text-[#0033AA] font-cartoon font-extrabold text-lg border-[3px] border-white shadow-[0_5px_0_#B45309] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="w-5 h-5 fill-[#0033AA]" />
                    ¡EMPEZAR COPA!
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Full All-Games Catalog Modal */}
      {activeModal === 'all-games' && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-5 sm:p-7 max-w-6xl w-full shadow-[0_12px_0_#002B80] space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3 sticky top-0 bg-[#FFFDF5] pb-2 z-10 border-b border-sky-200">
              <div>
                <h2 className="font-cartoon text-2xl sm:text-3xl font-bold text-[#0033AA]">
                  Todos los Juegos Moko ({MOKO_GAMES_CATALOG.length})
                </h2>
                <p className="text-xs sm:text-sm font-semibold text-slate-600">
                  Pulsa cualquier juego para abrirlo directamente en la TV
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal('none')}
                aria-label="Cerrar catálogo"
                className="w-10 h-10 rounded-full bg-sky-100 hover:bg-sky-200 text-[#0044CC] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {MOKO_GAMES_CATALOG.map((game) => (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => {
                    setActiveModal('none');
                    onLaunchGame(game.id);
                  }}
                  className="group text-left bg-white rounded-[22px] border-[3px] border-[#0044CC] hover:border-[#F59E0B] shadow-[0_6px_0_#002B80] overflow-hidden flex flex-col justify-between transition-transform hover:-translate-y-0.5 cursor-pointer"
                >
                  <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
                    <CatalogCardThumb entry={game} />
                    <span className="absolute top-2 right-2 bg-slate-950/80 text-white px-2 py-0.5 rounded-lg text-[10px] font-bold inline-flex items-center gap-1">
                      <Users className="w-3 h-3 text-amber-300" />
                      {game.playersText}
                    </span>
                  </div>

                  <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-extrabold text-[#0055FF]">
                        {game.categoryLabel}
                      </div>
                      <h3 className="font-cartoon text-base font-bold text-[#0033AA] leading-tight">
                        {game.title}
                      </h3>
                    </div>

                    <span className="self-end px-3 py-1 rounded-xl bg-gradient-to-b from-lime-400 to-green-600 text-white font-cartoon font-bold text-xs inline-flex items-center gap-1">
                      <Play className="w-3 h-3 fill-white" />
                      Jugar
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Hand Skeleton Cursor */}
      {handActive && (
        <div
          ref={cursorElRef}
          className="fixed left-0 top-0 z-[70] pointer-events-none will-change-transform"
          style={{ transform: 'translate3d(50vw, 50vh, 0)' }}
          aria-hidden="true"
        >
          <MokoBlueHandCursor
            tapping={handTapping}
            hovering={handHovering}
            ringCircleRef={ringCircleRef}
          />
        </div>
      )}
    </div>
  );
}
