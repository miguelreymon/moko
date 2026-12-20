export type MotionAction =
  | 'MOVE_LEFT'
  | 'MOVE_RIGHT'
  | 'JUMP'
  | 'DUCK'
  | 'PUNCH'
  | 'HANDS_UP'
  | 'FREEZE'
  | 'RUN_IN_PLACE';

export type LanePosition = 'MOVE_LEFT' | 'CENTER' | 'MOVE_RIGHT';

export const SUPPORTED_ACTIONS: MotionAction[] = [
  'MOVE_LEFT',
  'MOVE_RIGHT',
  'JUMP',
  'DUCK',
  'PUNCH',
  'HANDS_UP',
  'FREEZE',
  'RUN_IN_PLACE',
];

export interface VideoCue {
  id: string;
  triggerMs: number;
  action: MotionAction;
  title: string;
}

export type CueRuntimeStatus = 'pending' | 'completed' | 'skipped';

export interface CueWithStatus extends VideoCue {
  status: CueRuntimeStatus;
}

export interface MiniSkeletonPoint {
  x: number;
  y: number;
  v: number;
}

export interface Player2Telemetry {
  calibrated: boolean;
  calibrationProgress: number;
  calibrationStatus?: CalibrationStatus;
  lane?: LanePosition;
  activeActions: MotionAction[];
  primaryAction: MotionAction | 'IDLE';
  jumpSeq?: number;
  skeleton?: MiniSkeletonPoint[];
}

export type CalibrationStatus = 'SEARCHING' | 'NOT_VERTICAL' | 'HOLD_STILL' | 'READY';

export interface TelemetryPacket {
  ts: number;
  playerSlot?: 1 | 2;
  calibrated: boolean;
  calibrationProgress: number; // 0..1
  calibrationStatus?: CalibrationStatus;
  lane: LanePosition;
  activeActions: MotionAction[];
  primaryAction: MotionAction | 'IDLE';
  jumpSeq?: number;
  energy: number;
  // Compact 11-point subset [nose(0), lShoulder(11), rShoulder(12), lElbow(13), rElbow(14), lWrist(15), rWrist(16), lHip(23), rHip(24), lKnee(25), rKnee(26)]
  skeleton?: MiniSkeletonPoint[];
  p2?: Player2Telemetry;
  /** True only when the mobile phone is camera-ready and physically stationary/fixed */
  handPointerReady?: boolean;
}

export interface RoomPresence {
  roomCode: string;
  tvConnected: boolean;
  mobileConnected: boolean;
}

export type ClientRole = 'tv' | 'mobile';

export type GameId =
  | 'speed-run-3d'
  | 'speed-run-ciudad'
  | 'wild-west-run-3d'
  | 'action-fit-city'
  | 'circus-run-3d'
  | 'circus-bizarre-3d'
  | 'huida-jurasica'
  | 'huida-jurasica-jungla'
  | 'pose-dojo-3d'
  | 'pose-dojo-2d'
  | 'ar-blocks'
  | 'fruit-catcher'
  | 'fruit-catcher-3d'
  | 'fruit-saber'
  | 'fruit-saber-libre'
  | 'super-goalkeeper'
  | 'super-goalkeeper-2d'
  | 'super-goalkeeper-strikers'
  | 'moko-basket'
  | 'moko-laberinto'
  | 'topo-loco'
  | 'limpia-pantalla'
  | 'dont-get-caught'
  | 'moko-dance'
  | 'moko-disco'
  | 'moko-remo'
  | 'espejo-loco'
  | 'tournaments'
  | 'monky-jump'
  | 'floor-is-lava-3d'
  | 'jump-contest'
  | 'cartoon-jump'
  | 'youtube-runner';

export type MokoMenuModalId =
  | 'none'
  | 'settings'
  | 'records'
  | 'achievements'
  | 'fruit-picker'
  | 'dance-picker'
  | 'goalkeeper-picker'
  | 'speedrun-picker';

export type TorneosCategoryId = 'todos' | 'deportes' | 'aventuras' | 'musica' | 'puzzle';
export type TorneosModalId = 'none' | 'cups' | 'all-games';

export interface UiSyncState {
  menuModal?: MokoMenuModalId;
  menuFocusedIdx?: number;
  hubCategory?: TorneosCategoryId;
  hubModal?: TorneosModalId;
  hubFocusedIdx?: number;
}

export type RemoteCommand =
  | { type: 'LAUNCH_GAME'; game: GameId }
  | { type: 'START_CUP'; cupId: string }
  | { type: 'OPEN_MENU' }
  | { type: 'EXIT_TO_MENU' }
  | { type: 'START_GAME' }
  | { type: 'PLAY_AGAIN' }
  | { type: 'PAUSE_GAME' }
  | { type: 'RESUME_GAME' }
  | { type: 'RESTART_GAME' }
  | { type: 'SET_PLAYER_COUNT'; playerCount: 1 | 2 }
  | { type: 'SET_LEVEL'; level: number }
  | { type: 'SET_MUTE'; muted: boolean }
  | { type: 'SET_CAMERA_PREVIEW'; enabled: boolean }
  | { type: 'SYNC_UI'; uiSync: UiSyncState };

export interface GameStateSnapshot {
  game: GameId;
  view?: 'menu' | 'playing';
  status: 'READY' | 'COUNTDOWN' | 'PLAYING' | 'FINISHED';
  paused?: boolean;
  countdownSec?: number;
  jumps: number;
  jumpsP2?: number;
  remainingSec: number;
  durationSec: number;
  playerCount?: 1 | 2;
  playMode?: 'interactive' | 'youtube-auto';
  previewEnabled?: boolean;
  muted?: boolean;
  level?: number;
  supportsLevels?: boolean;
  levelLabels?: string[];
  bestScore?: number;
  uiSync?: UiSyncState;
}

export type WsOutgoingMessage =
  | { type: 'join'; role: ClientRole; roomCode?: string }
  | { type: 'telemetry'; roomCode: string; payload: TelemetryPacket }
  | { type: 'preview_frame'; roomCode: string; dataUrl: string }
  | { type: 'recalibrate'; roomCode: string }
  | { type: 'game_state'; roomCode: string; payload: GameStateSnapshot }
  | { type: 'remote_command'; roomCode: string; command: RemoteCommand };

export type WsIncomingMessage =
  | { type: 'joined'; role: ClientRole; roomCode: string; presence: RoomPresence }
  | { type: 'presence'; presence: RoomPresence }
  | { type: 'telemetry'; payload: TelemetryPacket }
  | { type: 'preview_frame'; dataUrl: string }
  | { type: 'recalibrate' }
  | { type: 'game_state'; payload: GameStateSnapshot }
  | { type: 'remote_command'; command: RemoteCommand }
  | { type: 'error'; message: string };

export interface AnalyzeYouTubeResponse {
  videoId: string;
  title: string;
  author: string;
  durationMs: number;
  hasTranscript: boolean;
  source: 'anthropic' | 'gemini' | 'transcript-parser' | 'preset';
  cues: VideoCue[];
}

export interface PresetVideo {
  videoId: string;
  title: string;
  subtitle: string;
  durationMs: number;
  cues: VideoCue[];
}

export interface ActionDisplayMeta {
  action: MotionAction;
  label: string;
  shortLabel: string;
  waitingText: string;
  emoji: string;
  accentHex: string;
  badgeClass: string;
}

export const ACTION_META: Record<MotionAction, ActionDisplayMeta> = {
  MOVE_LEFT: {
    action: 'MOVE_LEFT',
    label: '¡A la Izquierda!',
    shortLabel: 'Izquierda',
    waitingText: 'Esperando paso a la izquierda...',
    emoji: '⬅️',
    accentHex: '#38bdf8',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
  },
  MOVE_RIGHT: {
    action: 'MOVE_RIGHT',
    label: '¡A la Derecha!',
    shortLabel: 'Derecha',
    waitingText: 'Esperando paso a la derecha...',
    emoji: '➡️',
    accentHex: '#38bdf8',
    badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-400/40',
  },
  JUMP: {
    action: 'JUMP',
    label: '¡SALTA!',
    shortLabel: 'Salta',
    waitingText: 'Esperando tu salto...',
    emoji: '🦘',
    accentHex: '#fbbf24',
    badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-400/40',
  },
  DUCK: {
    action: 'DUCK',
    label: '¡AGÁCHATE!',
    shortLabel: 'Agáchate',
    waitingText: 'Esperando que te agaches...',
    emoji: '🦆',
    accentHex: '#a78bfa',
    badgeClass: 'bg-violet-500/20 text-violet-300 border-violet-400/40',
  },
  PUNCH: {
    action: 'PUNCH',
    label: '¡PUÑETAZO!',
    shortLabel: 'Puño',
    waitingText: 'Esperando tu puñetazo...',
    emoji: '🥊',
    accentHex: '#fb7185',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
  },
  HANDS_UP: {
    action: 'HANDS_UP',
    label: '¡MANOS ARRIBA!',
    shortLabel: 'Manos arriba',
    waitingText: 'Esperando manos arriba...',
    emoji: '🙌',
    accentHex: '#34d399',
    badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
  },
  FREEZE: {
    action: 'FREEZE',
    label: '¡ESTATUA (FREEZE)!',
    shortLabel: 'Freeze',
    waitingText: 'Quédate quieto como estatua...',
    emoji: '🧊',
    accentHex: '#22d3ee',
    badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40',
  },
  RUN_IN_PLACE: {
    action: 'RUN_IN_PLACE',
    label: '¡CORRE EN EL SITIO!',
    shortLabel: 'Corre',
    waitingText: '¡A correr en el sitio!...',
    emoji: '🏃',
    accentHex: '#4ade80',
    badgeClass: 'bg-green-500/20 text-green-300 border-green-400/40',
  },
};
