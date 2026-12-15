import type { GameId } from '../types/game';
import { liveTelemetryBus } from './telemetryBus';

const CLEANUP_CALLBACKS = new Set<() => void>();
let hooksInstalled = false;

const SESSION_ROOM_KEY = 'saltaplay_tv_room_v1';
const SESSION_PAIRED_ROOM_KEY = 'saltaplay_paired_room_v1';
const SESSION_PLAYERS_KEY = 'saltaplay_players_v1';
const SESSION_MUTED_KEY = 'saltaplay_muted_v1';
const SESSION_CUP_KEY = 'saltaplay_cup_session_v1';
const SESSION_CAMERA_PREVIEW_KEY = 'saltaplay_camera_preview_v1';

export function markRoomPaired(code: string): void {
  if (!/^\d{4}$/.test(code)) return;
  try {
    sessionStorage.setItem(SESSION_PAIRED_ROOM_KEY, code);
  } catch {
    // Ignore storage errors
  }
}

export function wasRoomPaired(code?: string): boolean {
  try {
    const paired = sessionStorage.getItem(SESSION_PAIRED_ROOM_KEY) ?? '';
    if (!/^\d{4}$/.test(paired)) return false;
    return code ? paired === code : true;
  } catch {
    return false;
  }
}

/**
 * Register a synchronous GPU/WebGL/Audio/Timer resource disposer so navigating
 * to another game or back to the menu frees Smart TV VRAM & JS references immediately
 * before the browser discards the entire page heap on reload.
 */
export function registerMemoryCleanup(cleanup: () => void): () => void {
  ensurePageHideHook();
  CLEANUP_CALLBACKS.add(cleanup);
  return () => {
    CLEANUP_CALLBACKS.delete(cleanup);
  };
}

export function disposeRegisteredResources(): void {
  for (const fn of Array.from(CLEANUP_CALLBACKS)) {
    try {
      fn();
    } catch {
      // Best-effort cleanup before page teardown
    }
  }
  CLEANUP_CALLBACKS.clear();
  liveTelemetryBus.clear();
}

function ensurePageHideHook(): void {
  if (hooksInstalled || typeof window === 'undefined') return;
  hooksInstalled = true;
  // pagehide/beforeunload fire on navigation/close so Smart TVs free WebGL/WebRTC/WS cleanly
  window.addEventListener('pagehide', disposeRegisteredResources);
  window.addEventListener('beforeunload', disposeRegisteredResources);
}

/**
 * Navigate using window.location.replace so the browser discards 100% of the
 * previous JS heap, DOM, WebGL shaders/textures, and chunk modules without
 * stacking old pages in session history / bfcache.
 */
export function cleanNavigateTo(url: string): void {
  if (typeof window === 'undefined') return;
  disposeRegisteredResources();
  window.location.replace(url);
}

export interface TvRouteParams {
  view: 'menu' | 'playing';
  game?: GameId;
  room?: string;
  playerCount?: 1 | 2;
  muted?: boolean;
}

export function buildTvUrl(params: TvRouteParams): string {
  const search = new URLSearchParams();
  search.set('mode', 'tv');
  if (params.view === 'playing') {
    search.set('view', 'play');
    if (params.game) search.set('game', params.game);
  }
  const room = params.room && /^\d{4}$/.test(params.room) ? params.room : getStoredRoomCode();
  if (room) search.set('room', room);
  const players = params.playerCount ?? getStoredPlayerCount();
  search.set('players', String(players));
  const muted = params.muted ?? getStoredMuted();
  if (muted) search.set('muted', '1');
  return `${window.location.pathname}?${search.toString()}`;
}

export function buildSingleUrl(params: {
  game: GameId;
  playerCount?: 1 | 2;
  muted?: boolean;
}): string {
  const search = new URLSearchParams();
  search.set('mode', 'single');
  search.set('game', params.game);
  search.set('players', String(params.playerCount ?? getStoredPlayerCount()));
  const muted = params.muted ?? getStoredMuted();
  if (muted) search.set('muted', '1');
  return `${window.location.pathname}?${search.toString()}`;
}

export function buildHomeUrl(): string {
  return window.location.pathname || '/';
}

export function saveStoredRoomCode(code: string): void {
  if (!/^\d{4}$/.test(code)) return;
  try {
    sessionStorage.setItem(SESSION_ROOM_KEY, code);
  } catch {
    // Ignore storage errors on locked-down browsers
  }
}

export function getStoredRoomCode(): string {
  try {
    const val = sessionStorage.getItem(SESSION_ROOM_KEY) ?? '';
    return /^\d{4}$/.test(val) ? val : '';
  } catch {
    return '';
  }
}

export function saveStoredPlayerCount(count: 1 | 2): void {
  try {
    sessionStorage.setItem(SESSION_PLAYERS_KEY, String(count));
  } catch {
    // Ignore
  }
}

export function getStoredPlayerCount(): 1 | 2 {
  try {
    return sessionStorage.getItem(SESSION_PLAYERS_KEY) === '2' ? 2 : 1;
  } catch {
    return 1;
  }
}

export function saveStoredMuted(muted: boolean): void {
  try {
    sessionStorage.setItem(SESSION_MUTED_KEY, muted ? '1' : '0');
  } catch {
    // Ignore
  }
}

export function getStoredMuted(): boolean {
  try {
    return sessionStorage.getItem(SESSION_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveStoredCupSession<T>(cup: T | null): void {
  try {
    if (!cup) {
      sessionStorage.removeItem(SESSION_CUP_KEY);
    } else {
      sessionStorage.setItem(SESSION_CUP_KEY, JSON.stringify(cup));
    }
  } catch {
    // Ignore
  }
}

export function loadStoredCupSession<T>(): T | null {
  try {
    const raw = sessionStorage.getItem(SESSION_CUP_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveStoredCameraPreview(enabled: boolean): void {
  try {
    sessionStorage.setItem(SESSION_CAMERA_PREVIEW_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore
  }
}

export function getStoredCameraPreview(): boolean {
  try {
    return sessionStorage.getItem(SESSION_CAMERA_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

