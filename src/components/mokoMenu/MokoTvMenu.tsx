import { lazy, Suspense, type CSSProperties, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Palette,
  QrCode,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundFx } from '../../audio/soundEffects';

const DesignShowcasePage = lazy(() =>
  import('../DesignShowcasePage').then((m) => ({ default: m.DesignShowcasePage })),
);
import type {
  GameId,
  MiniSkeletonPoint,
  MokoMenuModalId,
  RoomPresence,
} from '../../types/game';
import {
  clearMokoProgress,
  loadMokoProgress,
  MOKO_ACHIEVEMENTS,
  MOKO_GAME_LABELS,
  type MokoProgressState,
} from '../../utils/mokoProgress';
import { liveTelemetryBus } from '../../utils/telemetryBus';
import {
  getGraphicsQuality,
  setGraphicsQuality,
  type GraphicsQualityMode,
} from '../../utils/tvPerformance';

const ART_W = 1672;
const ART_H = 941;

type MenuItemKind = 'tile' | 'btn' | 'cloud';
type ActiveModal =
  | 'none'
  | 'settings'
  | 'records'
  | 'achievements'
  | 'fruit-picker'
  | 'dance-picker'
  | 'goalkeeper-picker'
  | 'speedrun-picker';

interface StageItem {
  key: string;
  label: string;
  kind: MenuItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  gameId?: GameId;
  modalTarget?: Exclude<ActiveModal, 'none'>;
  animationDelay?: string;
}

const STAGE_ITEMS: StageItem[] = [
  // Juegos (fila 1)
  { key: 'speed-run', label: 'Speed Run', kind: 'tile', x: 112, y: 298, w: 400, h: 312, gameId: 'speed-run-3d' },
  { key: 'fruit-catcher', label: 'Cazafrutas', kind: 'tile', x: 535, y: 308, w: 380, h: 292, gameId: 'fruit-catcher' },
  { key: 'super-goalkeeper', label: 'Súper Portero', kind: 'tile', x: 925, y: 310, w: 380, h: 292, gameId: 'super-goalkeeper' },
  // Juegos (fila 2)
  { key: 'dont-get-caught', label: 'Que no te pille', kind: 'tile', x: 95, y: 605, w: 430, h: 268, gameId: 'dont-get-caught' },
  { key: 'moko-dance', label: 'Moko Dance', kind: 'tile', x: 535, y: 603, w: 385, h: 268, gameId: 'moko-dance' },
  { key: 'tournaments', label: 'Torneos', kind: 'tile', x: 925, y: 600, w: 375, h: 265, gameId: 'tournaments' },
  // Botones laterales
  { key: 'settings', label: 'Ajustes', kind: 'btn', x: 1350, y: 365, w: 275, h: 90, modalTarget: 'settings', animationDelay: '0s' },
  { key: 'records', label: 'Récords', kind: 'btn', x: 1350, y: 460, w: 275, h: 90, modalTarget: 'records', animationDelay: '-0.8s' },
  { key: 'achievements', label: 'Logros', kind: 'btn', x: 1350, y: 553, w: 275, h: 92, modalTarget: 'achievements', animationDelay: '-1.6s' },
  // Nube "¡Disfruta de Moko!" (animación suave, no seleccionable)
  { key: 'cloud', label: '¡Disfruta de Moko!', kind: 'cloud', x: 1365, y: 685, w: 290, h: 205 },
];

const TILE_GRID: number[][] = [
  [0, 1, 2],
  [3, 4, 5],
];
const SIDE_BTNS: number[] = [6, 7, 8];

type NavDir = 'left' | 'right' | 'up' | 'down';

interface MokoTvMenuProps {
  roomCode: string;
  transport: 'ws' | 'p2p';
  presence: RoomPresence;
  qrDataUrl: string;
  mobileJoinUrl: string;
  playerCount: 1 | 2;
  muted: boolean;
  showCameraPreview?: boolean;
  isFullscreen: boolean;
  onPlayerCountChange: (count: 1 | 2) => void;
  onToggleMute: () => void;
  onToggleCameraPreview?: () => void;
  onToggleFullscreen: () => void;
  onRecalibrateMobile: () => void;
  onLaunchGame: (gameId: GameId) => void;
  onBackHome: () => void;
  disableHandCursor?: boolean;
  mirrorMode?: boolean;
  externalModal?: MokoMenuModalId;
  onModalChange?: (modal: MokoMenuModalId) => void;
  externalFocusedIdx?: number;
  onFocusedIdxChange?: (idx: number) => void;
}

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
      {/* Tap ripple burst */}
      {tapping && (
        <span className="absolute left-0 top-0 w-24 h-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-[#FACC15] bg-white/35 animate-ping" />
      )}

      {/* Enveloping white/yellow circular dwell contour centered at hotspot (0,0) */}
      <svg
        viewBox="0 0 96 96"
        className={`absolute left-0 top-0 w-24 h-24 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-150 drop-shadow-[0_0_8px_rgba(250,204,21,0.55)] ${
          hovering ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      >
        {/* Subtle dark halo + translucent white contour track */}
        <circle
          cx="48"
          cy="48"
          r={HAND_DWELL_RING_RADIUS}
          fill="rgba(15,23,42,0.22)"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="7"
        />
        {/* Animated white/yellow circular contour that fills 360° before selecting */}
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
        {/* Crisp inner white highlight contour */}
        <circle
          cx="48"
          cy="48"
          r="33"
          fill="none"
          stroke="rgba(255,255,255,0.6)"
          strokeWidth="1.5"
        />
      </svg>

      {/* Blue Moko Protagonist Hand Silhouette (finger aligned to hotspot center) */}
      <div className="relative -translate-x-[42%] -translate-y-[16%]">
        <svg
          viewBox="0 0 84 96"
          className={`w-16 h-18 sm:w-20 sm:h-22 drop-shadow-[0_6px_10px_rgba(0,25,90,0.45)] transition-transform duration-100 ${
            tapping ? 'scale-75 rotate-[-10deg]' : hovering ? 'scale-105' : 'scale-100'
          }`}
          aria-hidden="true"
        >
          {/* Spiky Moko Blue wrist aura */}
          <path
            d="M25,74 L17,84 L32,82 L37,92 L46,83 L58,90 L57,76 Z"
            fill="#0044CC"
            stroke="#FFFFFF"
            strokeWidth="3.5"
            strokeLinejoin="round"
          />
          {/* Blue Protagonist Cartoon Hand / Pointing Glove */}
          <path
            d="M32,10 C32,4 44,4 44,10 L44,36 C47,33 54,34 55,40 C58,38 65,39 65,46 C69,45 74,49 73,56 L70,69 C68,78 58,83 45,83 C32,83 24,76 20,66 L12,52 C8,46 15,39 21,44 L29,51 L29,12 C29,11 32,10 32,10 Z"
            fill={hovering ? '#2575FF' : '#1166FF'}
            stroke="#FFFFFF"
            strokeWidth="4.5"
            strokeLinejoin="round"
          />
          {/* Glossy Moko highlight & cuff band */}
          <path
            d="M35,15 L35,34"
            stroke="#93C5FD"
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <rect
            x="27"
            y="71"
            width="32"
            height="8"
            rx="4"
            fill="#FACC15"
            stroke="#FFFFFF"
            strokeWidth="2"
          />
        </svg>
      </div>
    </div>
  );
}

function getMenuGazeOffset(focusedIdx: number): { x: number; y: number } {
  switch (focusedIdx) {
    case 0:
      return { x: -4, y: 2.5 };
    case 1:
      return { x: 0, y: 3 };
    case 2:
      return { x: 3.5, y: 2.5 };
    case 3:
      return { x: -4, y: 4 };
    case 4:
      return { x: 0, y: 4.5 };
    case 5:
      return { x: 3.5, y: 4 };
    case 6:
    case 7:
    case 8:
      return { x: 5.5, y: 1.5 };
    default:
      return { x: 0, y: 0 };
  }
}

function MokoMenuMascotEyes({
  focusedIdx,
  excited,
}: {
  focusedIdx: number;
  excited: boolean;
}) {
  const gaze = getMenuGazeOffset(focusedIdx);
  const gazeTransform = excited
    ? 'translate3d(0px, -2px, 0)'
    : `translate3d(${gaze.x}px, ${gaze.y}px, 0)`;

  return (
    <>
      {/* Blue Spiky Mascot: full-coverage animated eyes matching original drawing */}
      <svg
        viewBox="716 140 184 114"
        className="pointer-events-none absolute z-[3]"
        style={{
          left: `${(716 / ART_W) * 100}%`,
          top: `${(140 / ART_H) * 100}%`,
          width: `${(184 / ART_W) * 100}%`,
          height: `${(114 / ART_H) * 100}%`,
        }}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="mokoBlueEyePatch" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0246FA" stopOpacity="1" />
            <stop offset="93%" stopColor="#0246FA" stopOpacity="1" />
            <stop offset="100%" stopColor="#0246FA" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="mokoBlueScleraGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="72%" stopColor="#FFFDFC" />
            <stop offset="100%" stopColor="#FBE5DE" />
          </linearGradient>
          <clipPath id="mokoBlueEyeClipL">
            <ellipse cx="766" cy="203.5" rx="41.5" ry="39.5" transform="rotate(-7 766 203.5)" />
          </clipPath>
          <clipPath id="mokoBlueEyeClipR">
            <ellipse cx="852" cy="183.5" rx="37.5" ry="36" transform="rotate(-7 852 183.5)" />
          </clipPath>
        </defs>

        {/* Full-coverage skin patches (stop cleanly above mouth at y=220 on R) */}
        <ellipse
          cx="766"
          cy="203.5"
          rx="44.5"
          ry="42"
          transform="rotate(-7 766 203.5)"
          fill="url(#mokoBlueEyePatch)"
        />
        <ellipse
          cx="852"
          cy="183.5"
          rx="39.5"
          ry="37.5"
          transform="rotate(-7 852 183.5)"
          fill="url(#mokoBlueEyePatch)"
        />

        {/* Blue Left Eye */}
        <g clipPath="url(#mokoBlueEyeClipL)">
          <ellipse
            cx="766"
            cy="203.5"
            rx="41.5"
            ry="39.5"
            transform="rotate(-7 766 203.5)"
            fill="url(#mokoBlueScleraGrad)"
          />
          <g style={{ transform: gazeTransform, transition: 'transform 220ms ease-out' }}>
            <g className="moko-eye-pupil-anim">
              <circle cx="776" cy="204" r="22.5" fill="#0B0E17" />
            </g>
          </g>
          <rect x="720" y="158" width="94" height="90" fill="#0246FA" className="moko-eyelid-anim" />
        </g>

        {/* Blue Right Eye */}
        <g clipPath="url(#mokoBlueEyeClipR)">
          <ellipse
            cx="852"
            cy="183.5"
            rx="37.5"
            ry="36"
            transform="rotate(-7 852 183.5)"
            fill="url(#mokoBlueScleraGrad)"
          />
          <g style={{ transform: gazeTransform, transition: 'transform 220ms ease-out' }}>
            <g className="moko-eye-pupil-anim">
              <circle cx="843" cy="188" r="21.5" fill="#0B0E17" />
            </g>
          </g>
          <rect x="810" y="142" width="84" height="82" fill="#044DFB" className="moko-eyelid-anim" />
        </g>
      </svg>

      {/* Red Cloud Mascot: full-coverage animated eyes matching original drawing */}
      <svg
        viewBox="1046 138 162 92"
        className="pointer-events-none absolute z-[3]"
        style={{
          left: `${(1046 / ART_W) * 100}%`,
          top: `${(138 / ART_H) * 100}%`,
          width: `${(162 / ART_W) * 100}%`,
          height: `${(92 / ART_H) * 100}%`,
        }}
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="mokoRedEyePatch" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FC3C20" stopOpacity="1" />
            <stop offset="93%" stopColor="#FC3C20" stopOpacity="1" />
            <stop offset="100%" stopColor="#FC3C20" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="mokoRedScleraGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="68%" stopColor="#FFFDFB" />
            <stop offset="100%" stopColor="#FDE4D8" />
          </linearGradient>
          <clipPath id="mokoRedEyeClipL">
            <ellipse cx="1087" cy="177.5" rx="33.5" ry="32" transform="rotate(8 1087 177.5)" />
          </clipPath>
          <clipPath id="mokoRedEyeClipR">
            <ellipse cx="1162" cy="189.5" rx="38" ry="32" transform="rotate(8 1162 189.5)" />
          </clipPath>
        </defs>

        {/* Full-coverage skin patches covering 100% of static sclera edges */}
        <ellipse
          cx="1087"
          cy="177.5"
          rx="35.5"
          ry="33.5"
          transform="rotate(8 1087 177.5)"
          fill="url(#mokoRedEyePatch)"
        />
        <ellipse
          cx="1162"
          cy="189.5"
          rx="40"
          ry="34"
          transform="rotate(8 1162 189.5)"
          fill="url(#mokoRedEyePatch)"
        />

        {/* Red Left Eye */}
        <g clipPath="url(#mokoRedEyeClipL)">
          <ellipse
            cx="1087"
            cy="177.5"
            rx="33.5"
            ry="32"
            transform="rotate(8 1087 177.5)"
            fill="url(#mokoRedScleraGrad)"
          />
          <g style={{ transform: gazeTransform, transition: 'transform 220ms ease-out' }}>
            <g className="moko-eye-pupil-anim moko-eye-wander-stagger">
              <circle cx="1096" cy="180" r="19.5" fill="#0B0E17" />
            </g>
          </g>
          <rect
            x="1048"
            y="140"
            width="78"
            height="74"
            fill="#FC3C20"
            className="moko-eyelid-anim moko-blink-stagger"
          />
        </g>

        {/* Red Right Eye */}
        <g clipPath="url(#mokoRedEyeClipR)">
          <ellipse
            cx="1162"
            cy="189.5"
            rx="38"
            ry="32"
            transform="rotate(8 1162 189.5)"
            fill="url(#mokoRedScleraGrad)"
          />
          <g style={{ transform: gazeTransform, transition: 'transform 220ms ease-out' }}>
            <g className="moko-eye-pupil-anim moko-eye-wander-stagger">
              <circle cx="1154" cy="191" r="19.5" fill="#0B0E17" />
            </g>
          </g>
          <rect
            x="1120"
            y="152"
            width="84"
            height="74"
            fill="#FC3A1E"
            className="moko-eyelid-anim moko-blink-stagger"
          />
        </g>
      </svg>
    </>
  );
}

export function MokoTvMenu({
  roomCode,
  transport,
  presence,
  qrDataUrl,
  mobileJoinUrl,
  playerCount,
  muted,
  showCameraPreview,
  isFullscreen,
  onPlayerCountChange,
  onToggleMute,
  onToggleCameraPreview,
  onToggleFullscreen,
  onRecalibrateMobile,
  onLaunchGame,
  onBackHome,
  disableHandCursor = false,
  mirrorMode = false,
  externalModal,
  onModalChange,
  externalFocusedIdx,
  onFocusedIdxChange,
}: MokoTvMenuProps) {
  const [localFocusedIdx, setLocalFocusedIdx] = useState(0);
  const [pressedIdx, setPressedIdx] = useState<number | null>(null);
  const [localModal, setLocalModal] = useState<ActiveModal>('none');
  const [showDesignLab, setShowDesignLab] = useState(false);
  const [progress, setProgress] = useState<MokoProgressState>(() => loadMokoProgress());
  const [graphicsQuality, setGraphicsQualityState] = useState<GraphicsQualityMode>(() =>
    getGraphicsQuality(),
  );

  const focusedIdx = externalFocusedIdx ?? localFocusedIdx;
  const modal = externalModal ?? localModal;
  const focusedIdxRef = useRef(focusedIdx);
  focusedIdxRef.current = focusedIdx;
  const onFocusedIdxChangeRef = useRef(onFocusedIdxChange);
  onFocusedIdxChangeRef.current = onFocusedIdxChange;
  const onModalChangeRef = useRef(onModalChange);
  onModalChangeRef.current = onModalChange;

  useEffect(() => {
    if (externalFocusedIdx !== undefined) {
      setLocalFocusedIdx(externalFocusedIdx);
    }
  }, [externalFocusedIdx]);

  useEffect(() => {
    if (externalModal !== undefined) {
      setLocalModal(externalModal);
    }
  }, [externalModal]);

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

  const setModal = useCallback((next: ActiveModal) => {
    setLocalModal(next);
    onModalChangeRef.current?.(next);
  }, []);

  // Hand skeleton cursor state
  const [handActive, setHandActive] = useState(false);
  const [handHovering, setHandHovering] = useState(false);
  const [handTapping, setHandTapping] = useState(false);

  const pressTimerRef = useRef<number | null>(null);
  const launchTimerRef = useRef<number | null>(null);
  const cursorElRef = useRef<HTMLDivElement | null>(null);
  const ringCircleRef = useRef<SVGCircleElement | null>(null);
  const latestSkelRef = useRef<{ pts: MiniSkeletonPoint[]; at: number } | null>(null);

  useEffect(() => {
    if (modal === 'records' || modal === 'achievements') {
      setProgress(loadMokoProgress());
    }
  }, [modal]);

  useEffect(() => {
    return () => {
      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
      if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
    };
  }, []);

  const selectIndex = useCallback(
    (idx: number) => {
      const target = STAGE_ITEMS[idx];
      if (!target || target.kind === 'cloud') return;
      setFocusedIdx(idx);
    },
    [setFocusedIdx],
  );

  const moveFocus = useCallback(
    (dir: NavDir) => {
      setFocusedIdx((cur) => {
        const item = STAGE_ITEMS[cur];
        if (!item) return 0;

        if (item.kind === 'tile') {
          const r = cur < 3 ? 0 : 1;
          const c = cur % 3;
          if (dir === 'left') return TILE_GRID[r][Math.max(0, c - 1)];
          if (dir === 'right') return c < 2 ? TILE_GRID[r][c + 1] : SIDE_BTNS[r === 0 ? 0 : 2];
          if (dir === 'up') return TILE_GRID[Math.max(0, r - 1)][c];
          if (dir === 'down') return TILE_GRID[Math.min(1, r + 1)][c];
        } else if (item.kind === 'btn') {
          const b = SIDE_BTNS.indexOf(cur);
          if (dir === 'up') return SIDE_BTNS[Math.max(0, b - 1)];
          if (dir === 'down') return SIDE_BTNS[Math.min(2, b + 1)];
          if (dir === 'left') return b === 2 ? 5 : 2;
        }
        return cur;
      });
    },
    [],
  );

  const activateIndex = useCallback(
    (idx: number) => {
      const item = STAGE_ITEMS[idx];
      if (!item || item.kind === 'cloud') return;

      setFocusedIdx(idx);
      setPressedIdx(null);
      requestAnimationFrame(() => {
        setPressedIdx(idx);
      });

      if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = window.setTimeout(() => {
        setPressedIdx((current) => (current === idx ? null : current));
      }, 280);

      soundFx.playHit();

      if (item.modalTarget) {
        setModal(item.modalTarget);
        return;
      }

      if (item.gameId) {
        if (item.gameId === 'speed-run-3d') {
          setModal('speedrun-picker');
          return;
        }
        if (item.gameId === 'fruit-catcher') {
          setModal('fruit-picker');
          return;
        }
        if (item.gameId === 'moko-dance') {
          setModal('dance-picker');
          return;
        }
        if (item.gameId === 'super-goalkeeper') {
          setModal('goalkeeper-picker');
          return;
        }
        const targetGame = item.gameId;
        if (launchTimerRef.current) window.clearTimeout(launchTimerRef.current);
        launchTimerRef.current = window.setTimeout(() => {
          onLaunchGame(targetGame);
        }, 160);
      }
    },
    [onLaunchGame],
  );

  // Smart TV D-Pad, Keyboard Arrows & WASD navigation
  useEffect(() => {
    if (showDesignLab) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (modal !== 'none') {
        if (e.code === 'Escape' || e.code === 'Backspace' || e.key === 'Escape') {
          e.preventDefault();
          setModal('none');
        }
        return;
      }

      const keyMap: Record<string, NavDir> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowUp: 'up',
        ArrowDown: 'down',
        a: 'left',
        d: 'right',
        w: 'up',
        s: 'down',
        A: 'left',
        D: 'right',
        W: 'up',
        S: 'down',
      };

      const dir = keyMap[e.key] || keyMap[e.code];
      if (dir) {
        e.preventDefault();
        moveFocus(dir);
        return;
      }

      if (e.code === 'Enter' || e.code === 'Space' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateIndex(focusedIdx);
        return;
      }

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        onToggleFullscreen();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateIndex, focusedIdx, modal, moveFocus, onToggleFullscreen, showDesignLab]);

  // Gamepad polling (D-pad / stick + A button)
  useEffect(() => {
    if (modal !== 'none' || showDesignLab || typeof navigator.getGamepads !== 'function') return;

    let rafId = 0;
    let padLast = 0;
    let padPrev = { left: false, right: false, up: false, down: false, ok: false };

    const pollPad = () => {
      const pads = navigator.getGamepads();
      const pad = pads ? Array.from(pads).find(Boolean) : undefined;
      if (pad) {
        const now = performance.now();
        const st = {
          left: Boolean(pad.buttons[14]?.pressed || (pad.axes[0] ?? 0) < -0.6),
          right: Boolean(pad.buttons[15]?.pressed || (pad.axes[0] ?? 0) > 0.6),
          up: Boolean(pad.buttons[12]?.pressed || (pad.axes[1] ?? 0) < -0.6),
          down: Boolean(pad.buttons[13]?.pressed || (pad.axes[1] ?? 0) > 0.6),
          ok: Boolean(pad.buttons[0]?.pressed),
        };

        (['left', 'right', 'up', 'down'] as const).forEach((dir) => {
          if (st[dir] && (!padPrev[dir] || now - padLast > 350)) {
            moveFocus(dir);
            padLast = now;
          }
        });

        if (st.ok && !padPrev.ok) {
          activateIndex(focusedIdx);
        }

        padPrev = st;
      }
      rafId = requestAnimationFrame(pollPad);
    };

    rafId = requestAnimationFrame(pollPad);
    return () => cancelAnimationFrame(rafId);
  }, [activateIndex, focusedIdx, modal, moveFocus]);

  // Hand-skeleton cursor & air-tap navigation via mobile camera telemetry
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

          // Pick active hand with strong hysteresis (prefer whichever hand is clearly raised higher)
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

          // Map comfortable hand range around torso to full TV viewport
          const targetX = clamp01(0.5 + (handPt.x - shCenterX) * 2.15 + (shCenterX - 0.5) * 0.85);
          const targetY = clamp01(0.54 + (handPt.y - (shCenterY - 0.04)) * 2.35);

          const alpha = 1 - Math.exp(-22 * dt);
          smoothX += (targetX - smoothX) * alpha;
          smoothY += (targetY - smoothY) * alpha;

          const px = smoothX * window.innerWidth;
          const py = smoothY * window.innerHeight;

          if (cursorElRef.current) {
            cursorElRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
          }

          // Hit-test interactive buttons beneath the Blue Moko Hand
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
            // Small 120ms settle buffer before the circular contour begins filling
            dwellStartMs = activeBtn ? now + 120 : 0;
            setRingProgress(0);

            if (activeBtn) {
              activeBtn.setAttribute('data-hand-hover', 'true');
              const idxAttr = activeBtn.getAttribute('data-moko-btn-idx');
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

          // Full-loop dwell selection only (1.3s circular contour completion prevents accidental clicks)
          let dwellFrac = 0;
          if (activeBtn && dwellStartMs > 0) {
            dwellFrac = Math.max(0, Math.min(1, (now - dwellStartMs) / 1300));
            setRingProgress(dwellFrac);
          }

          const shouldClick = Boolean(activeBtn && now - lastClickMs > 950 && dwellFrac >= 1);

          if (shouldClick && activeBtn) {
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

  const unlockedCount = progress.unlockedAchievementIds.length;

  return (
    <div className="w-screen h-screen bg-[#061529] flex items-center justify-center overflow-hidden select-none">
      <div className="moko-stage shadow-2xl">
        <MokoMenuMascotEyes focusedIdx={focusedIdx} excited={pressedIdx !== null} />
        {STAGE_ITEMS.map((item, idx) => {
          const isSelected = item.kind !== 'cloud' && focusedIdx === idx;
          const isPressed = isSelected && pressedIdx === idx;
          const best =
            item.gameId === 'speed-run-3d'
              ? Math.max(
                  progress.records['speed-run-3d']?.bestScore ?? 0,
                  progress.records['huida-jurasica']?.bestScore ?? 0,
                  progress.records['huida-jurasica-jungla']?.bestScore ?? 0,
                )
              : item.gameId === 'fruit-catcher'
              ? Math.max(
                  progress.records['fruit-catcher']?.bestScore ?? 0,
                  progress.records['fruit-catcher-3d']?.bestScore ?? 0,
                  progress.records['fruit-saber']?.bestScore ?? 0,
                  progress.records['fruit-saber-libre']?.bestScore ?? 0,
                )
              : item.gameId === 'moko-dance'
                ? Math.max(
                    progress.records['moko-dance']?.bestScore ?? 0,
                    progress.records['moko-disco']?.bestScore ?? 0,
                  )
                : item.gameId === 'super-goalkeeper'
                  ? Math.max(
                      progress.records['super-goalkeeper']?.bestScore ?? 0,
                      progress.records['super-goalkeeper-2d']?.bestScore ?? 0,
                      progress.records['super-goalkeeper-strikers']?.bestScore ?? 0,
                      progress.records['moko-basket']?.bestScore ?? 0,
                    )
                  : item.gameId
                    ? (progress.records[item.gameId]?.bestScore ?? 0)
                    : 0;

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
            animationDelay: item.animationDelay,
          };

          if (item.kind === 'cloud') {
            return (
              <div
                key={item.key}
                className="moko-item moko-cloud"
                style={baseStyle}
                aria-hidden="true"
              />
            );
          }

          return (
            <button
              key={item.key}
              type="button"
              data-moko-btn-idx={idx}
              aria-label={item.label}
              onMouseEnter={() => selectIndex(idx)}
              onFocus={() => selectIndex(idx)}
              onClick={() => activateIndex(idx)}
              className={`moko-item ${
                item.kind === 'tile' ? 'moko-tile' : 'moko-btn'
              }${isSelected ? ' is-sel' : ''}${isPressed ? ' is-pressed' : ''}`}
              style={baseStyle}
            >
              {item.kind === 'tile' && best > 0 && (
                <span
                  className="pointer-events-none absolute top-[5%] right-[5%] bg-slate-950/80 text-amber-300 font-mono tabular-nums font-extrabold px-[0.55em] py-[0.18em] rounded-[0.6em] border border-amber-300/60 shadow"
                  style={{ fontSize: '0.95em', lineHeight: 1.2 }}
                >
                  ★ {best}
                </span>
              )}
            </button>
          );
        })}

        {/* Bottom Connection Status Bar */}
        <div className="absolute left-[1.6%] bottom-[1.6%] z-10 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setModal('settings')}
            title="Abrir ajustes y código QR del móvil"
            className="inline-flex items-center gap-[0.5em] px-[0.95em] py-[0.42em] rounded-full bg-slate-950/75 hover:bg-slate-950/90 border border-white/30 shadow-lg transition-colors cursor-pointer"
            style={{ fontSize: '1.15em', lineHeight: 1 }}
          >
            <Smartphone
              className={`w-[1.1em] h-[1.1em] shrink-0 ${
                presence.mobileConnected ? 'text-emerald-400' : 'text-red-500'
              }`}
            />
            <span
              className={`font-cartoon font-bold tracking-wide ${
                presence.mobileConnected ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {presence.mobileConnected ? 'Conectado' : 'No conectado'}
            </span>
          </button>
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

            {/* Pairing Box (hidden when mirrored on already-paired mobile controller) */}
            {!mirrorMode && (
              <>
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
              </>
            )}

            {/* Quick TV Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {onToggleCameraPreview && (
                <button
                  type="button"
                  onClick={onToggleCameraPreview}
                  className={`h-12 px-4 rounded-2xl border-2 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer ${
                    showCameraPreview
                      ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 hover:border-sky-400 bg-slate-50 text-slate-800'
                  }`}
                >
                  <Camera className={`w-4 h-4 ${showCameraPreview ? 'text-emerald-600' : 'text-slate-500'}`} />
                  {showCameraPreview ? 'Cámara + Esqueleto: Sí' : 'Cámara + Esqueleto: No'}
                </button>
              )}

              <button
                type="button"
                onClick={() => onPlayerCountChange(playerCount === 1 ? 2 : 1)}
                className="h-12 px-4 rounded-2xl border-2 border-slate-200 hover:border-blue-400 bg-slate-50 text-slate-800 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-blue-600" />
                {playerCount === 1 ? '1 Jugador (Solo)' : '2 Jugadores'}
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

              <button
                type="button"
                onClick={() => {
                  const next: GraphicsQualityMode =
                    graphicsQuality === 'toon-ink' ? 'ultra-pbr' : 'toon-ink';
                  setGraphicsQuality(next);
                  setGraphicsQualityState(next);
                }}
                className={`sm:col-span-2 h-12 px-4 rounded-2xl border-2 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer ${
                  graphicsQuality === 'toon-ink'
                    ? 'border-amber-400 bg-amber-50 text-amber-950'
                    : 'border-indigo-400 bg-indigo-50 text-indigo-950'
                }`}
              >
                <Sparkles
                  className={`w-4 h-4 ${
                    graphicsQuality === 'toon-ink' ? 'text-amber-600' : 'text-indigo-600'
                  }`}
                />
                {graphicsQuality === 'toon-ink'
                  ? 'Calidad 3D: Toon + Ink (TV Fluido)'
                  : 'Calidad 3D: Ultra PBR (PC)'}
              </button>
            </div>

            {/* Design Lab & Engine Styles Showcase Entry */}
            <button
              type="button"
              onClick={() => {
                setModal('none');
                setShowDesignLab(true);
              }}
              className="w-full rounded-2xl border-2 border-indigo-400 bg-gradient-to-r from-indigo-600 via-purple-600 to-sky-600 hover:brightness-110 text-white p-4 flex items-center justify-between gap-4 shadow-md cursor-pointer transition-all"
            >
              <div className="flex items-center gap-3 text-left">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <Palette className="w-6 h-6 text-amber-300" />
                </div>
                <div>
                  <div className="font-display font-extrabold text-sm sm:text-base">
                    🎨 Laboratorio de Diseño y Estilos (3D, Cartoon, Pixel, Paper Craft...)
                  </div>
                  <div className="text-xs text-indigo-100 leading-snug">
                    Prueba 10 motores jugables en vivo, láminas conceptuales y límites reales en Smart TV.
                  </div>
                </div>
              </div>
              <span className="shrink-0 px-3 py-1.5 rounded-xl bg-white text-indigo-900 font-display font-extrabold text-xs">
                Abrir →
              </span>
            </button>

            <div className="flex items-center justify-between gap-3 pt-1">
              {mirrorMode ? (
                <button
                  type="button"
                  onClick={onBackHome}
                  className="h-11 px-4 rounded-2xl bg-rose-100 hover:bg-rose-200 text-rose-800 font-display font-extrabold text-sm cursor-pointer"
                >
                  Desconectar móvil
                </button>
              ) : (
                <span />
              )}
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

      {/* CAZAFRUTAS 2D / 3D / SABLE MÁGICO PICKER MODAL */}
      {modal === 'fruit-picker' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-4xl w-full shadow-[0_12px_0_#002B80] space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  🍎 Elige Juego de Frutas
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 font-semibold mt-0.5">
                  Atrapa frutas o córtalas al vuelo con el Sable Mágico (con o sin flechas)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar selector de Cazafrutas"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('fruit-saber-libre');
                }}
                className="text-left rounded-3xl border-4 border-emerald-500 bg-gradient-to-b from-emerald-100 to-lime-100 hover:brightness-105 p-5 shadow-[0_6px_0_#15803D] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold">
                  NUEVO · SIN FLECHAS
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  ⚔️ Ninja Libre
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Sin círculos ni flechas: corta cualquier fruta al vuelo y esquiva las bombas explosivas.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-emerald-800">
                  Jugar Sin Flechas →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('fruit-saber');
                }}
                className="text-left rounded-3xl border-4 border-[#FACC15] bg-gradient-to-b from-sky-100 to-amber-100 hover:brightness-105 p-5 shadow-[0_6px_0_#B45309] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  CON FLECHAS
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  ⚔️ Ninja Flechas
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Vuelan hacia la cámara: córtalas en la dirección de la flecha para sumar combos.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Jugar Con Flechas →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('fruit-catcher');
                }}
                className="text-left rounded-3xl border-4 border-[#0044CC] bg-gradient-to-b from-sky-100 to-lime-100 hover:brightness-105 p-5 shadow-[0_6px_0_#002B80] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  2D CARTOON
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Cazafrutas 2D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Mismo diseño colorido y personajes animados que Concurso de Saltos 2D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Jugar en 2D →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('fruit-catcher-3d');
                }}
                className="text-left rounded-3xl border-4 border-red-500 bg-gradient-to-b from-amber-100 to-rose-100 hover:brightness-105 p-5 shadow-[0_6px_0_#991B1B] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F03A17] text-white text-[11px] font-extrabold">
                  3D WEBGL
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Cazafrutas 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Escenario 3D en el prado con frutas volumétricas al estilo Speed Run 3D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#DC2626]">
                  Jugar en 3D →
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MOKO DANCE 3D / MOKO DISCO 2D PICKER MODAL */}
      {modal === 'dance-picker' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#9333EA] rounded-[32px] p-6 sm:p-8 max-w-xl w-full shadow-[0_12px_0_#581C87] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  🕺 Elige versión de Baile
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 font-semibold mt-0.5">
                  Compara la versión clásica 3D con la nueva fiesta Disco 2D animada
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar selector de baile"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('moko-disco');
                }}
                className="text-left rounded-3xl border-4 border-[#EC4899] bg-gradient-to-b from-fuchsia-100 to-purple-100 hover:brightness-105 p-5 shadow-[0_6px_0_#831843] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EC4899] text-white text-[11px] font-extrabold">
                  2D DIBUJO · NUEVO
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Moko Disco 2D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Estilo dibujo animado con bola disco, luces, bailarines y Moko imitando tu cuerpo.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#BE185D]">
                  Probar Disco 2D →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('moko-dance');
                }}
                className="text-left rounded-3xl border-4 border-[#0044CC] bg-gradient-to-b from-sky-100 to-indigo-100 hover:brightness-105 p-5 shadow-[0_6px_0_#002B80] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  3D WEBGL
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Moko Dance 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Versión 3D clásica en la pista de luces respondiendo 1:1 a tus movimientos.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Jugar en 3D →
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SÚPER PORTERO & MOKO BASKET 3D PICKER MODAL */}
      {modal === 'goalkeeper-picker' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-4xl w-full shadow-[0_12px_0_#002B80] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  🧤 Elige juego de Guantes 3D
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 font-semibold mt-0.5">
                  Controla los guantes con tus manos: para balones en Súper Portero o encesta en Moko Basket 3D
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar selector de Guantes 3D"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('moko-basket');
                }}
                className="text-left rounded-3xl border-4 border-[#EA580C] bg-gradient-to-b from-orange-100 to-amber-100 hover:brightness-105 p-5 shadow-[0_6px_0_#9A3412] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#EA580C] text-white text-[11px] font-extrabold">
                  NUEVO · BALONCESTO 3D
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  🏀 Moko Basket 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Coge balones con tus guantes transparentes, apunta a la canasta 3D y lanza hacia arriba.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#9A3412]">
                  Encestar en 3D →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('super-goalkeeper-strikers');
                }}
                className="text-left rounded-3xl border-4 border-[#F59E0B] bg-gradient-to-b from-amber-100 to-orange-100 hover:brightness-105 p-5 shadow-[0_6px_0_#B45309] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#F59E0B] text-slate-950 text-[11px] font-extrabold">
                  CHUTADORES MOKO
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Moko Chutadores 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Moko Azul y Moko Rojo corren y chutan balones desde el fondo del campo con animación.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#B45309]">
                  Jugar contra Moko →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('super-goalkeeper-2d');
                }}
                className="text-left rounded-3xl border-4 border-[#22C55E] bg-gradient-to-b from-lime-100 to-sky-100 hover:brightness-105 p-5 shadow-[0_6px_0_#15803D] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#16A34A] text-white text-[11px] font-extrabold">
                  ESTADIO + PÚBLICO
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Estadio Imagen + Público
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Tu fondo de estadio ilustrado con público animado en las gradas, balones y guantes 3D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#15803D]">
                  Probar esta versión →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('super-goalkeeper');
                }}
                className="text-left rounded-3xl border-4 border-[#0044CC] bg-gradient-to-b from-sky-100 to-indigo-100 hover:brightness-105 p-5 shadow-[0_6px_0_#002B80] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  VERSIÓN ORIGINAL 3D
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  Estadio 100% 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Escenario completo en Three.js con gradas, focos, banderas y césped 3D.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Jugar en 3D →
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SPEED RUN NUBES / HUIDA JURÁSICA 3D / TEMPLO JUNGLA PICKER MODAL */}
      {modal === 'speedrun-picker' && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-[#FFFDF5] text-slate-900 border-4 border-[#92400e] rounded-[32px] p-6 sm:p-8 max-w-3xl w-full shadow-[0_12px_0_#451a03] space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900">
                  🏃 Elige tu aventura Speed Run
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 font-semibold mt-0.5">
                  Escapa del T-Rex en dos estilos visuales distintos o corre entre las nubes
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModal('none')}
                aria-label="Cerrar selector de Speed Run"
                className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('huida-jurasica-jungla');
                }}
                className="text-left rounded-3xl border-4 border-[#B45309] bg-gradient-to-b from-amber-100 to-orange-100 hover:brightness-105 p-5 shadow-[0_6px_0_#78350F] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#B45309] text-white text-[11px] font-extrabold">
                  NUEVO · DISEÑO JUNGLA
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  🌴 Templo de la Jungla
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Carteles de madera, cascadas mayas, monedas $, T-Rex naranja y medidor de distancia.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#92400E]">
                  ¡Jugar versión Jungla! →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('huida-jurasica');
                }}
                className="text-left rounded-3xl border-4 border-[#16A34A] bg-gradient-to-b from-lime-100 to-emerald-100 hover:brightness-105 p-5 shadow-[0_6px_0_#14532D] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#16A34A] text-white text-[11px] font-extrabold">
                  PERSECUCIÓN MOKO
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  🦕 Huida Jurásica 3D
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Corre por puentes y cráteres con huevos ámbar y el T-Rex verde persiguiéndote.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#15803D]">
                  ¡Huir del T-Rex! →
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setModal('none');
                  onLaunchGame('speed-run-3d');
                }}
                className="text-left rounded-3xl border-4 border-[#0044CC] bg-gradient-to-b from-sky-100 to-indigo-100 hover:brightness-105 p-5 shadow-[0_6px_0_#002B80] transition-transform hover:scale-[1.02] cursor-pointer space-y-2"
              >
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#0055FF] text-white text-[11px] font-extrabold">
                  CLÁSICO 3D
                </span>
                <div className="font-display text-xl font-extrabold text-slate-900">
                  ☁️ Speed Run Nubes
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Salta obstáculos giratorios, recoge monedas doradas y llega a la meta celestial.
                </p>
                <div className="pt-1 font-display font-extrabold text-sm text-[#0044CC]">
                  Correr en las nubes →
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Blue Moko Hand Skeleton Cursor (tracks camera hand & selects after full dwell loop) */}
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
      {/* Full-Screen Design Showcase & TV Engine Benchmark */}
      {showDesignLab && (
        <Suspense fallback={null}>
          <DesignShowcasePage onClose={() => setShowDesignLab(false)} />
        </Suspense>
      )}
    </div>
  );
}
