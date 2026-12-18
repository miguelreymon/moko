import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Home,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { PRESET_VIDEOS } from '../data/presets';
import { useCueSyncEngine } from '../hooks/useCueSyncEngine';
import type {
  AnalyzeYouTubeResponse,
  GameId,
  GameStateSnapshot,
  MotionAction,
  RemoteCommand,
  RoomPresence,
  UiSyncState,
  VideoCue,
} from '../types/game';
import { ACTION_META } from '../types/game';
import {
  buildTvUrl,
  getStoredCameraPreview,
  getStoredMuted,
  getStoredPlayerCount,
  getStoredRoomCode,
  loadStoredCupSession,
  markRoomPaired,
  registerMemoryCleanup,
  saveStoredCameraPreview,
  saveStoredCupSession,
  saveStoredMuted,
  saveStoredPlayerCount,
  saveStoredRoomCode,
  wasRoomPaired,
} from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { remoteCommandBus } from '../utils/remoteCommandBus';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { applySmartTvOptimizations } from '../utils/deviceProfile';
import { useRealLoadProgress } from '../utils/loadingProgress';
import { RoomWebSocketClient } from '../utils/wsClient';
import { loadSavedCues, saveCuesToStorage, type YTPlayerInstance } from '../utils/youtube';
import { MiniSkeletonView } from './MiniSkeletonView';
import { MokoLoadingScreen, MountReadyBeacon } from './MokoLoadingScreen';
import { MokoPlayAgainModal, preloadMokoVictoryArt } from './MokoPlayAgainModal';
import { MOKO_CUPS, type TournamentCup } from '../data/mokoCups';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const MokoTvMenu = lazyWithRetry(() =>
  import('./mokoMenu/MokoTvMenu').then((m) => ({ default: m.MokoTvMenu })),
);
const SpeedRun3DGame = lazyWithRetry(() =>
  import('./SpeedRun3DGame').then((m) => ({ default: m.SpeedRun3DGame })),
);
const CitySpeedRun3DGame = lazyWithRetry(() =>
  import('./CitySpeedRun3DGame').then((m) => ({ default: m.CitySpeedRun3DGame })),
);
const ActionFitCityGame = lazyWithRetry(() =>
  import('./ActionFitCityGame').then((m) => ({ default: m.ActionFitCityGame })),
);
const CircusRun3DGame = lazyWithRetry(() =>
  import('./CircusRun3DGame').then((m) => ({ default: m.CircusRun3DGame })),
);
const JurassicEscapeGame = lazyWithRetry(() =>
  import('./JurassicEscapeGame').then((m) => ({ default: m.JurassicEscapeGame })),
);
const JurassicJungleEscapeGame = lazyWithRetry(() =>
  import('./JurassicJungleEscapeGame').then((m) => ({
    default: m.JurassicJungleEscapeGame,
  })),
);
const PoseDojo3DGame = lazyWithRetry(() =>
  import('./PoseDojo3DGame').then((m) => ({ default: m.PoseDojo3DGame })),
);
const PoseDojo2DGame = lazyWithRetry(() =>
  import('./PoseDojo2DGame').then((m) => ({ default: m.PoseDojo2DGame })),
);
const ArBlocksGame = lazyWithRetry(() =>
  import('./ArBlocksGame').then((m) => ({ default: m.ArBlocksGame })),
);
const FloorIsLava3DGame = lazyWithRetry(() =>
  import('./FloorIsLava3DGame').then((m) => ({ default: m.FloorIsLava3DGame })),
);
const Cazafrutas3DGame = lazyWithRetry(() =>
  import('./Cazafrutas3DGame').then((m) => ({ default: m.Cazafrutas3DGame })),
);
const FruitSaberGame = lazyWithRetry(() =>
  import('./FruitSaberGame').then((m) => ({ default: m.FruitSaberGame })),
);
const CartoonJumpGame = lazyWithRetry(() =>
  import('./CartoonJumpGame').then((m) => ({ default: m.CartoonJumpGame })),
);
const CazafrutasGame = lazyWithRetry(() =>
  import('./CazafrutasGame').then((m) => ({ default: m.CazafrutasGame })),
);
const JumpContestGame = lazyWithRetry(() =>
  import('./JumpContestGame').then((m) => ({ default: m.JumpContestGame })),
);
const MokoDanceGame = lazyWithRetry(() =>
  import('./MokoDanceGame').then((m) => ({ default: m.MokoDanceGame })),
);
const MokoDiscoGame = lazyWithRetry(() =>
  import('./MokoDiscoGame').then((m) => ({ default: m.MokoDiscoGame })),
);
const MonkyJumpGame = lazyWithRetry(() =>
  import('./MonkyJumpGame').then((m) => ({ default: m.MonkyJumpGame })),
);
const QueNoTePilleGame = lazyWithRetry(() =>
  import('./QueNoTePilleGame').then((m) => ({ default: m.QueNoTePilleGame })),
);
const SuperPorteroGame = lazyWithRetry(() =>
  import('./SuperPorteroGame').then((m) => ({ default: m.SuperPorteroGame })),
);
const MokoBasketGame = lazyWithRetry(() =>
  import('./MokoBasketGame').then((m) => ({ default: m.MokoBasketGame })),
);
const MokoLaberintoGame = lazyWithRetry(() =>
  import('./MokoLaberintoGame').then((m) => ({ default: m.MokoLaberintoGame })),
);
const TopoLocoGame = lazyWithRetry(() =>
  import('./TopoLocoGame').then((m) => ({ default: m.TopoLocoGame })),
);
const LimpiaPantallaGame = lazyWithRetry(() =>
  import('./LimpiaPantallaGame').then((m) => ({ default: m.LimpiaPantallaGame })),
);
const MokoRemoGame = lazyWithRetry(() =>
  import('./MokoRemoGame').then((m) => ({ default: m.MokoRemoGame })),
);
const EspejoLocoGame = lazyWithRetry(() =>
  import('./EspejoLocoGame').then((m) => ({ default: m.EspejoLocoGame })),
);
const TorneosHubGame = lazyWithRetry(() =>
  import('./TorneosHubGame').then((m) => ({ default: m.TorneosHubGame })),
);
const VideoLoaderBar = lazyWithRetry(() =>
  import('./VideoLoaderBar').then((m) => ({ default: m.VideoLoaderBar })),
);
const YouTubePlayerBox = lazyWithRetry(() =>
  import('./YouTubePlayerBox').then((m) => ({ default: m.YouTubePlayerBox })),
);
const PauseChallengeOverlay = lazyWithRetry(() =>
  import('./PauseChallengeOverlay').then((m) => ({ default: m.PauseChallengeOverlay })),
);
const QuickCueEditor = lazyWithRetry(() =>
  import('./QuickCueEditor').then((m) => ({ default: m.QuickCueEditor })),
);

interface TvScreenModeProps {
  initialGame?: GameId;
  initialRoom?: string;
  initialPlayers?: 1 | 2;
  initialMuted?: boolean;
  startInMenu?: boolean;
  onBack: () => void;
}

interface ActiveCupSession {
  cup: TournamentCup;
  roundIdx: number;
  totalP1: number;
  totalP2: number;
  roundDone: boolean;
  finished: boolean;
}

function isGoalkeeperGame(game: GameId): boolean {
  return (
    game === 'super-goalkeeper' ||
    game === 'super-goalkeeper-2d' ||
    game === 'super-goalkeeper-strikers'
  );
}

export function TvScreenMode({
  initialGame = 'speed-run-3d',
  initialRoom,
  initialPlayers,
  initialMuted,
  startInMenu = true,
  onBack,
}: TvScreenModeProps) {
  const [tvView, setTvView] = useState<'menu' | 'playing'>(() =>
    startInMenu ? 'menu' : 'playing',
  );
  const [activeGame, setActiveGame] = useState<GameId>(initialGame);
  const [playerCount, setPlayerCountState] = useState<1 | 2>(
    () => initialPlayers ?? getStoredPlayerCount(),
  );
  const [cupSession, setCupSession] = useState<ActiveCupSession | null>(() =>
    startInMenu ? null : loadStoredCupSession<ActiveCupSession>(),
  );

  const initialPreset = PRESET_VIDEOS[0];
  const [videoId, setVideoId] = useState(initialPreset.videoId);
  const [videoTitle, setVideoTitle] = useState(initialPreset.title);
  const [analysisSource, setAnalysisSource] = useState<string>('preset');
  const [cues, setCues] = useState<VideoCue[]>(
    () => loadSavedCues(initialPreset.videoId) ?? initialPreset.cues,
  );
  const [defaultCues, setDefaultCues] = useState<VideoCue[]>(initialPreset.cues);

  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(() => initialMuted ?? getStoredMuted());
  const [showCameraPreview, setShowCameraPreview] = useState(() => getStoredCameraPreview());
  const [showEditor, setShowEditor] = useState(false);
  const [showPairingModal, setShowPairingModal] = useState(false);
  const [showStartupQr, setShowStartupQr] = useState(() => {
    if (!startInMenu) return false;
    const candidateRoom =
      initialRoom && /^\d{4}$/.test(initialRoom) ? initialRoom : getStoredRoomCode();
    return !wasRoomPaired(candidateRoom || undefined);
  });
  const [showGameSettings, setShowGameSettings] = useState(false);
  const [gamePaused, setGamePaused] = useState(false);
  const [gameInstanceKey, setGameInstanceKey] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [finishedSnapshot, setFinishedSnapshot] = useState<GameStateSnapshot | null>(null);
  const [uiSync, setUiSync] = useState<UiSyncState>({
    menuModal: 'none',
    menuFocusedIdx: 0,
    hubCategory: 'todos',
    hubModal: 'none',
    hubFocusedIdx: 6,
  });
  const [loadedScreens, setLoadedScreens] = useState<Set<string>>(() => new Set());
  const [activePlayMode, setActivePlayMode] = useState<'interactive' | 'youtube-auto' | undefined>(
    undefined,
  );

  const [stageChunkLoaded, setStageChunkLoaded] = useState(false);
  const [stageSceneReady, setStageSceneReady] = useState(false);
  const [menuBgReady, setMenuBgReady] = useState<boolean>(() => !startInMenu);
  const [bgProcessesReady, setBgProcessesReady] = useState<boolean>(() => !startInMenu);
  const screenKey = tvView === 'menu' ? 'menu' : activeGame;
  const isScreenCached = loadedScreens.has(screenKey);
  const loadResetKey = `${tvView}-${activeGame}-${gameInstanceKey}`;

  useEffect(() => {
    setStageChunkLoaded(false);
    setStageSceneReady(false);
  }, [loadResetKey]);

  // Decode the lightweight WebP menu background in GPU memory before dismissing the splash screen
  useEffect(() => {
    if (tvView !== 'menu') {
      setMenuBgReady(true);
      return;
    }
    if (loadedScreens.has('menu')) {
      setMenuBgReady(true);
      return;
    }
    let cancelled = false;
    const finish = () => {
      if (!cancelled) setMenuBgReady(true);
    };
    const img = new Image();
    img.decoding = 'sync';
    img.src = '/assets/moko-menu-bg.webp';
    const safetyTimer = window.setTimeout(finish, 1800);
    if (typeof img.decode === 'function') {
      img.decode().then(finish).catch(() => {
        img.onload = finish;
        img.onerror = finish;
      });
    } else if (img.complete) {
      finish();
    } else {
      img.onload = finish;
      img.onerror = finish;
    }
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [tvView, loadedScreens]);

  const markStageChunkLoaded = useCallback(() => setStageChunkLoaded(true), []);
  const markStageSceneReady = useCallback(() => {
    setStageSceneReady(true);
    const key = tvViewRef.current === 'menu' ? 'menu' : activeGameRef.current;
    setLoadedScreens((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const effectiveSceneReady =
    tvView === 'menu' ? stageSceneReady && menuBgReady : stageSceneReady;

  const stageLoad = useRealLoadProgress({
    isChunkLoaded: stageChunkLoaded,
    isSceneReady: effectiveSceneReady,
    resetKey: loadResetKey,
    inheritBoot: gameInstanceKey === 0 && loadedScreens.size === 0,
    disabled: isScreenCached || (tvView === 'playing' && activeGame === 'youtube-runner'),
  });
  const isStageLoading =
    !isScreenCached &&
    !stageLoad.dismissed &&
    !(tvView === 'playing' && activeGame === 'youtube-runner');

  // Defer background processes (WS/PeerJS, QR probe, audio, secondary images) until visual splash & menu are painted
  useEffect(() => {
    if (bgProcessesReady) return;
    if (effectiveSceneReady || !isStageLoading) {
      const id = window.setTimeout(() => setBgProcessesReady(true), 60);
      return () => window.clearTimeout(id);
    }
    const fallback = window.setTimeout(() => setBgProcessesReady(true), 1200);
    return () => window.clearTimeout(fallback);
  }, [bgProcessesReady, effectiveSceneReady, isStageLoading]);

  const [roomCode, setRoomCode] = useState<string>(
    () => (initialRoom && /^\d{4}$/.test(initialRoom) ? initialRoom : getStoredRoomCode() || '----'),
  );
  const [transport, setTransport] = useState<'ws' | 'p2p'>('ws');
  const [presence, setPresence] = useState<RoomPresence>({
    roomCode: initialRoom && /^\d{4}$/.test(initialRoom) ? initialRoom : getStoredRoomCode() || '----',
    tvConnected: false,
    mobileConnected: false,
  });
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [mobileJoinUrl, setMobileJoinUrl] = useState<string>('');

  const playerRef = useRef<YTPlayerInstance | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wsClientRef = useRef<RoomWebSocketClient | null>(null);
  const recordedSnapshotKeyRef = useRef<string>('');
  const lastSnapshotRef = useRef<GameStateSnapshot | null>(null);
  const tvViewRef = useRef<'menu' | 'playing'>(tvView);
  const activeGameRef = useRef<GameId>(activeGame);
  const playerCountRef = useRef<1 | 2>(playerCount);
  const showCameraPreviewRef = useRef<boolean>(showCameraPreview);
  const gamePausedRef = useRef<boolean>(gamePaused);
  const mutedRef = useRef<boolean>(muted);
  const uiSyncRef = useRef<UiSyncState>(uiSync);
  const autoStartOnRemountRef = useRef<boolean>(false);
  const autoStartTimerRef = useRef<number | null>(null);
  const autoStartAttemptsRef = useRef<number>(0);
  const navigateCleanMenuRef = useRef<() => void>(() => {});
  const handleLaunchGameRef = useRef<(game: GameId) => void>(() => {});
  const handleStartCupRef = useRef<(cup: TournamentCup) => void>(() => {});
  tvViewRef.current = tvView;
  activeGameRef.current = activeGame;
  playerCountRef.current = playerCount;
  showCameraPreviewRef.current = showCameraPreview;
  gamePausedRef.current = gamePaused;
  mutedRef.current = muted;
  uiSyncRef.current = uiSync;

  const menuMusicRef = useRef<HTMLAudioElement | null>(null);
  const shouldPlayMenuMusic =
    tvView === 'menu' || activeGame === 'tournaments' || isStageLoading;
  const shouldPlayMenuMusicRef = useRef<boolean>(shouldPlayMenuMusic);
  shouldPlayMenuMusicRef.current = shouldPlayMenuMusic;

  useEffect(() => {
    applySmartTvOptimizations();
  }, []);

  // Preload secondary artwork quietly in the background once the main TV menu is already smooth & painted
  useEffect(() => {
    if (!bgProcessesReady) return;
    preloadMokoVictoryArt();
    const advImg = new Image();
    advImg.decoding = 'async';
    advImg.src = '/assets/moko-adventures-bg.webp';
  }, [bgProcessesReady]);

  useEffect(() => {
    soundFx.setMuted(muted);
    if (menuMusicRef.current) {
      menuMusicRef.current.muted = muted;
    }
  }, [muted]);

  // Menu background music (Playtime Bell) loads and loops ONLY after initial TV visuals are up
  useEffect(() => {
    if (typeof window === 'undefined' || !bgProcessesReady) return;
    if (!menuMusicRef.current) {
      const audio = new Audio('/assets/aistudio/Playtime_Bell_37ba72ab.mp3');
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0.28;
      audio.muted = mutedRef.current;
      menuMusicRef.current = audio;
    }

    const audio = menuMusicRef.current;
    audio.muted = muted;

    if (shouldPlayMenuMusic) {
      if (audio.paused) {
        audio.play().catch(() => {});
      }
    } else if (!audio.paused) {
      audio.pause();
      audio.currentTime = 0;
    }
  }, [bgProcessesReady, shouldPlayMenuMusic, muted]);

  // Unlock TV menu music on first browser user gesture if autoplay was blocked on initial mount
  useEffect(() => {
    const unlock = () => {
      const audio = menuMusicRef.current;
      if (!audio || !shouldPlayMenuMusicRef.current) return;
      audio.muted = mutedRef.current;
      if (audio.paused) {
        audio.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    return () => {
      const audio = menuMusicRef.current;
      if (audio) {
        audio.pause();
        audio.src = '';
        menuMusicRef.current = null;
      }
    };
  }, []);

  const setPlayerCount = useCallback((count: 1 | 2) => {
    saveStoredPlayerCount(count);
    playerCountRef.current = count;
    setPlayerCountState(count);
    const baseSnap: GameStateSnapshot = lastSnapshotRef.current ?? {
      game: activeGameRef.current,
      status: 'READY',
      jumps: 0,
      remainingSec: 0,
      durationSec: 0,
      playerCount: count,
    };
    const nextSnap: GameStateSnapshot = {
      ...baseSnap,
      view: tvViewRef.current,
      paused: gamePausedRef.current,
      muted: mutedRef.current,
      playerCount: count,
      previewEnabled: showCameraPreviewRef.current,
      uiSync: uiSyncRef.current,
    };
    lastSnapshotRef.current = nextSnap;
    wsClientRef.current?.sendGameState(nextSnap);
  }, []);

  const sync = useCueSyncEngine({
    playerRef,
    cues,
    telemetry: null,
    isPlaying: tvView === 'playing' && activeGame === 'youtube-runner' && isPlaying,
  });

  // Connect WebSocket (or automatic PeerJS P2P fallback) as TV AFTER initial splash & menu images are painted
  useEffect(() => {
    if (!bgProcessesReady) return;
    const requestedRoom =
      initialRoom && /^\d{4}$/.test(initialRoom)
        ? initialRoom
        : getStoredRoomCode() || undefined;

    const client = new RoomWebSocketClient('tv', requestedRoom, {
      onConnectionChange: (_connected, mode) => {
        if (mode) setTransport(mode);
      },
      onJoined: (code, pres) => {
        saveStoredRoomCode(code);
        setRoomCode(code);
        setPresence(pres);
        if (pres.mobileConnected) {
          markRoomPaired(code);
          setShowStartupQr(false);
          setShowPairingModal(false);
          const baseSnap: GameStateSnapshot = lastSnapshotRef.current ?? {
            game: activeGameRef.current,
            status: 'READY',
            jumps: 0,
            remainingSec: 0,
            durationSec: 0,
            playerCount: playerCountRef.current,
          };
          client.sendGameState({
            ...baseSnap,
            view: tvViewRef.current,
            paused: gamePausedRef.current,
            muted: mutedRef.current,
            previewEnabled: showCameraPreviewRef.current,
            uiSync: uiSyncRef.current,
          });
        } else if (wasRoomPaired(code)) {
          setShowStartupQr(false);
        }
      },
      onPresence: (pres) => {
        setPresence(pres);
        if (pres.mobileConnected) {
          markRoomPaired(pres.roomCode);
          setShowPairingModal(false);
          setShowStartupQr(false);
          const baseSnap: GameStateSnapshot = lastSnapshotRef.current ?? {
            game: activeGameRef.current,
            status: 'READY',
            jumps: 0,
            remainingSec: 0,
            durationSec: 0,
            playerCount: playerCountRef.current,
          };
          client.sendGameState({
            ...baseSnap,
            view: tvViewRef.current,
            paused: gamePausedRef.current,
            muted: mutedRef.current,
            previewEnabled: showCameraPreviewRef.current,
            uiSync: uiSyncRef.current,
          });
        } else {
          liveTelemetryBus.clear();
        }
      },
      onTelemetry: (packet) => {
        const storedCode = getStoredRoomCode();
        if (storedCode) markRoomPaired(storedCode);
        setPresence((prev) => {
          if (prev.mobileConnected) return prev;
          const baseSnap: GameStateSnapshot = lastSnapshotRef.current ?? {
            game: activeGameRef.current,
            status: 'READY',
            jumps: 0,
            remainingSec: 0,
            durationSec: 0,
            playerCount: playerCountRef.current,
          };
          client.sendGameState({
            ...baseSnap,
            view: tvViewRef.current,
            paused: gamePausedRef.current,
            muted: mutedRef.current,
            previewEnabled: showCameraPreviewRef.current,
            uiSync: uiSyncRef.current,
          });
          setShowPairingModal(false);
          setShowStartupQr(false);
          return { ...prev, tvConnected: true, mobileConnected: true };
        });
        liveTelemetryBus.publishTelemetry(packet);
      },
      onPreviewFrame: (dataUrl) => {
        const storedCode = getStoredRoomCode();
        if (storedCode) markRoomPaired(storedCode);
        setPresence((prev) => {
          if (prev.mobileConnected) return prev;
          setShowStartupQr(false);
          return { ...prev, tvConnected: true, mobileConnected: true };
        });
        liveTelemetryBus.publishPreviewFrame(dataUrl);
      },
      onRemoteCommand: (command: RemoteCommand) => {
        if (command.type === 'EXIT_TO_MENU' || command.type === 'OPEN_MENU') {
          setGamePaused(false);
          setShowGameSettings(false);
          setShowPairingModal(false);
          navigateCleanMenuRef.current();
        } else if (command.type === 'LAUNCH_GAME') {
          setGamePaused(false);
          setShowGameSettings(false);
          setShowPairingModal(false);
          setShowStartupQr(false);
          handleLaunchGameRef.current(command.game);
        } else if (command.type === 'START_CUP') {
          const targetCup = MOKO_CUPS.find((c) => c.id === command.cupId);
          if (targetCup) {
            setGamePaused(false);
            setShowGameSettings(false);
            setShowPairingModal(false);
            setShowStartupQr(false);
            handleStartCupRef.current(targetCup);
          }
        } else if (command.type === 'PAUSE_GAME') {
          if (tvViewRef.current === 'playing' && activeGameRef.current !== 'tournaments') {
            setGamePaused(true);
          }
        } else if (command.type === 'RESUME_GAME') {
          setGamePaused(false);
          setShowGameSettings(false);
        } else if (command.type === 'RESTART_GAME') {
          if (autoStartTimerRef.current !== null) {
            window.clearTimeout(autoStartTimerRef.current);
            autoStartTimerRef.current = null;
          }
          autoStartOnRemountRef.current = false;
          autoStartAttemptsRef.current = 0;
          setGamePaused(false);
          setShowGameSettings(false);
          setFinishedSnapshot(null);
          lastSnapshotRef.current = null;
          setGameInstanceKey((k) => k + 1);
        } else if (command.type === 'PLAY_AGAIN') {
          if (autoStartTimerRef.current !== null) {
            window.clearTimeout(autoStartTimerRef.current);
            autoStartTimerRef.current = null;
          }
          setGamePaused(false);
          setShowGameSettings(false);
          setFinishedSnapshot(null);
          lastSnapshotRef.current = null;
          autoStartAttemptsRef.current = 0;
          autoStartOnRemountRef.current = true;
          setGameInstanceKey((k) => k + 1);
        } else if (command.type === 'SET_PLAYER_COUNT') {
          setPlayerCount(command.playerCount);
        } else if (command.type === 'SET_MUTE') {
          saveStoredMuted(command.muted);
          mutedRef.current = command.muted;
          setMuted(command.muted);
          soundFx.setMuted(command.muted);
        } else if (command.type === 'SET_CAMERA_PREVIEW') {
          saveStoredCameraPreview(command.enabled);
          showCameraPreviewRef.current = command.enabled;
          setShowCameraPreview(command.enabled);
        } else if (command.type === 'SYNC_UI') {
          setUiSync((prev) => {
            const next = { ...prev, ...command.uiSync };
            uiSyncRef.current = next;
            return next;
          });
        } else if (command.type === 'START_GAME' || command.type === 'SET_LEVEL') {
          setGamePaused(false);
          setShowGameSettings(false);
          setShowPairingModal(false);
          setFinishedSnapshot(null);
          remoteCommandBus.publish(command);
        }
      },
    });
    wsClientRef.current = client;

    const unregister = registerMemoryCleanup(() => {
      client.disconnect();
      soundFx.close();
    });

    return () => {
      unregister();
      if (autoStartTimerRef.current !== null) {
        window.clearTimeout(autoStartTimerRef.current);
        autoStartTimerRef.current = null;
      }
      client.disconnect();
      wsClientRef.current = null;
      liveTelemetryBus.clear();
    };
  }, [initialRoom, bgProcessesReady]);

  // Build QR code URL (substituting LAN IP when accessed from localhost on PC) after visuals are up
  useEffect(() => {
    if (!bgProcessesReady || !roomCode || roomCode === '----') return;
    let active = true;

    (async () => {
      let baseUrl = window.location.origin;
      try {
        const res = await fetch('/api/network-info');
        if (res.ok) {
          const info = (await res.json()) as { port: number; lanIps: string[] };
          const host = window.location.hostname;
          if ((host === 'localhost' || host === '127.0.0.1') && info.lanIps?.length > 0) {
            baseUrl = `${window.location.protocol}//${info.lanIps[0]}:${info.port}`;
          }
        }
      } catch {
        // Keep window.location.origin
      }

      const joinUrl = `${baseUrl}/?mode=mobile&room=${roomCode}`;
      if (!active) return;
      setMobileJoinUrl(joinUrl);

      try {
        const qr = await QRCode.toDataURL(joinUrl, {
          width: 240,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (active) setQrDataUrl(qr);
      } catch {
        // Ignore QR generation errors
      }
    })();

    return () => {
      active = false;
    };
  }, [roomCode]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Automatically enter fullscreen on TV on first valid user interaction (without requiring expand button)
  useEffect(() => {
    let attempted = false;
    const enterFsOnce = () => {
      if (attempted) return;
      attempted = true;
      if (document.fullscreenElement) return;
      const target = stageRef.current ?? document.documentElement;
      target.requestFullscreen?.().catch(() => {});
    };
    window.addEventListener('pointerdown', enterFsOnce, { passive: true, once: true });
    window.addEventListener('keydown', enterFsOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', enterFsOnce);
      window.removeEventListener('keydown', enterFsOnce);
    };
  }, []);

  const toggleFullscreen = async () => {
    const target = stageRef.current ?? document.documentElement;
    try {
      if (!document.fullscreenElement) {
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted Smart TV browsers
    }
  };

  const toggleMute = () => {
    const next = !muted;
    saveStoredMuted(next);
    mutedRef.current = next;
    setMuted(next);
    soundFx.setMuted(next);
    const baseSnap: GameStateSnapshot = lastSnapshotRef.current ?? {
      game: activeGameRef.current,
      status: 'READY',
      jumps: 0,
      remainingSec: 0,
      durationSec: 0,
      playerCount: playerCountRef.current,
    };
    const nextSnap: GameStateSnapshot = {
      ...baseSnap,
      view: tvViewRef.current,
      paused: gamePausedRef.current,
      muted: next,
      previewEnabled: showCameraPreviewRef.current,
    };
    lastSnapshotRef.current = nextSnap;
    wsClientRef.current?.sendGameState(nextSnap);
  };

  const toggleCameraPreview = useCallback(() => {
    const next = !showCameraPreviewRef.current;
    saveStoredCameraPreview(next);
    showCameraPreviewRef.current = next;
    setShowCameraPreview(next);
    const baseSnap: GameStateSnapshot = lastSnapshotRef.current ?? {
      game: activeGameRef.current,
      status: 'READY',
      jumps: 0,
      remainingSec: 0,
      durationSec: 0,
      playerCount: playerCountRef.current,
    };
    const nextSnap: GameStateSnapshot = {
      ...baseSnap,
      view: tvViewRef.current,
      paused: gamePausedRef.current,
      muted: mutedRef.current,
      previewEnabled: next,
    };
    lastSnapshotRef.current = nextSnap;
    wsClientRef.current?.sendGameState(nextSnap);
  }, []);

  const navigateCleanMenu = useCallback(() => {
    saveStoredCupSession(null);
    setCupSession(null);
    setGamePaused(false);
    setShowGameSettings(false);
    setShowPairingModal(false);
    setFinishedSnapshot(null);
    setActivePlayMode(undefined);
    lastSnapshotRef.current = null;
    if (autoStartTimerRef.current !== null) {
      window.clearTimeout(autoStartTimerRef.current);
      autoStartTimerRef.current = null;
    }
    autoStartOnRemountRef.current = false;
    autoStartAttemptsRef.current = 0;
    setUiSync((prev) => ({
      ...prev,
      menuModal: 'none',
      hubModal: 'none',
      hubCategory: 'todos',
    }));
    setTvView('menu');
    try {
      window.history.replaceState(
        null,
        '',
        buildTvUrl({
          view: 'menu',
          room: roomCode,
          playerCount: playerCountRef.current,
          muted: mutedRef.current,
        }),
      );
    } catch {
      // Ignore URL replace restrictions
    }
  }, [roomCode]);

  const handleLaunchGame = useCallback(
    (game: GameId) => {
      saveStoredCupSession(null);
      setCupSession(null);
      setGamePaused(false);
      setShowGameSettings(false);
      setShowPairingModal(false);
      setShowStartupQr(false);
      setFinishedSnapshot(null);
      setActivePlayMode(undefined);
      lastSnapshotRef.current = null;
      if (autoStartTimerRef.current !== null) {
        window.clearTimeout(autoStartTimerRef.current);
        autoStartTimerRef.current = null;
      }
      autoStartOnRemountRef.current = false;
      autoStartAttemptsRef.current = 0;
      setUiSync((prev) => ({
        ...prev,
        menuModal: 'none',
        hubModal: 'none',
        hubCategory: 'todos',
      }));
      setActiveGame(game);
      setTvView('playing');
      setGameInstanceKey((k) => k + 1);
      try {
        window.history.replaceState(
          null,
          '',
          buildTvUrl({
            view: 'playing',
            game,
            room: roomCode,
            playerCount: playerCountRef.current,
            muted: mutedRef.current,
          }),
        );
      } catch {
        // Ignore URL replace restrictions
      }
    },
    [roomCode],
  );

  navigateCleanMenuRef.current = navigateCleanMenu;
  handleLaunchGameRef.current = handleLaunchGame;

  useEffect(() => {
    const baseSnap: GameStateSnapshot =
      tvView === 'menu' || activeGame === 'tournaments' || activeGame === 'youtube-runner'
        ? {
            game: activeGame,
            status: 'READY',
            jumps: 0,
            remainingSec: 0,
            durationSec: 0,
            playerCount,
          }
        : (lastSnapshotRef.current ?? {
            game: activeGame,
            status: 'READY',
            jumps: 0,
            remainingSec: 0,
            durationSec: 0,
            playerCount,
          });
    const nextSnap: GameStateSnapshot = {
      ...baseSnap,
      view: tvView,
      paused: gamePaused,
      muted,
      playerCount,
      previewEnabled: showCameraPreview,
      uiSync,
    };
    lastSnapshotRef.current = nextSnap;
    wsClientRef.current?.sendGameState(nextSnap);
  }, [tvView, activeGame, gamePaused, muted, playerCount, showCameraPreview, uiSync]);

  const handleStartCup = useCallback(
    (cup: TournamentCup) => {
      const nextSession: ActiveCupSession = {
        cup,
        roundIdx: 0,
        totalP1: 0,
        totalP2: 0,
        roundDone: false,
        finished: false,
      };
      saveStoredCupSession(nextSession);
      setCupSession(nextSession);
      setGamePaused(false);
      setShowGameSettings(false);
      setShowPairingModal(false);
      setShowStartupQr(false);
      setFinishedSnapshot(null);
      setActivePlayMode(undefined);
      lastSnapshotRef.current = null;
      const firstGame = cup.games[0].id;
      setActiveGame(firstGame);
      setTvView('playing');
      setGameInstanceKey((k) => k + 1);
      try {
        window.history.replaceState(
          null,
          '',
          buildTvUrl({
            view: 'playing',
            game: firstGame,
            room: roomCode,
            playerCount: playerCountRef.current,
            muted: mutedRef.current,
          }),
        );
      } catch {
        // Ignore
      }
    },
    [roomCode],
  );
  handleStartCupRef.current = handleStartCup;

  const handleAdvanceCup = () => {
    if (!cupSession) return;
    const nextIdx = cupSession.roundIdx + 1;
    if (nextIdx >= cupSession.cup.games.length) {
      recordMokoGameResult({
        game: 'tournaments',
        score: cupSession.totalP1,
        playerCount,
        tournamentCompleted: true,
      });
      saveStoredCupSession(null);
      setCupSession({ ...cupSession, finished: true });
      return;
    }
    const nextSession: ActiveCupSession = {
      ...cupSession,
      roundIdx: nextIdx,
      roundDone: false,
    };
    saveStoredCupSession(nextSession);
    setCupSession(nextSession);
    setFinishedSnapshot(null);
    lastSnapshotRef.current = null;
    const nextGame = cupSession.cup.games[nextIdx].id;
    setActiveGame(nextGame);
    setTvView('playing');
    setGameInstanceKey((k) => k + 1);
    try {
      window.history.replaceState(
        null,
        '',
        buildTvUrl({
          view: 'playing',
          game: nextGame,
          room: roomCode,
          playerCount,
          muted,
        }),
      );
    } catch {
      // Ignore
    }
  };

  const handleSelectVideo = useCallback(
    (data: AnalyzeYouTubeResponse) => {
      setVideoId(data.videoId);
      setVideoTitle(data.title);
      setAnalysisSource(data.source);
      setCues(data.cues);
      setDefaultCues(data.cues);
      saveCuesToStorage(data.videoId, data.cues);
      sync.resetProgress();
    },
    [sync],
  );

  const handleAddCueAtNow = (action: MotionAction) => {
    const triggerMs = Math.max(1500, sync.currentMs);
    const meta = ACTION_META[action];
    const newCue: VideoCue = {
      id: `custom-${Date.now()}`,
      triggerMs,
      action,
      title: meta.label,
    };
    const updated = [...cues, newCue].sort((a, b) => a.triggerMs - b.triggerMs);
    setCues(updated);
    saveCuesToStorage(videoId, updated);
  };

  const handleDeleteCue = (id: string) => {
    const updated = cues.filter((c) => c.id !== id);
    setCues(updated);
    saveCuesToStorage(videoId, updated);
  };

  const handleResetToAuto = () => {
    setCues(defaultCues);
    saveCuesToStorage(videoId, defaultCues);
    sync.resetProgress();
  };

  const handleSeekTo = (ms: number) => {
    playerRef.current?.seekTo(ms / 1000, true);
  };

  const handleGameStateChange = useCallback(
    (snapshot: GameStateSnapshot) => {
      if (snapshot.status === 'COUNTDOWN' || snapshot.status === 'PLAYING') {
        autoStartOnRemountRef.current = false;
        autoStartAttemptsRef.current = 0;
        if (autoStartTimerRef.current !== null) {
          window.clearTimeout(autoStartTimerRef.current);
          autoStartTimerRef.current = null;
        }
      } else if (
        autoStartOnRemountRef.current &&
        snapshot.status === 'READY' &&
        tvViewRef.current === 'playing' &&
        activeGameRef.current !== 'tournaments'
      ) {
        if (autoStartTimerRef.current === null && autoStartAttemptsRef.current < 5) {
          const triggerStart = () => {
            autoStartTimerRef.current = null;
            if (!autoStartOnRemountRef.current) return;
            autoStartAttemptsRef.current += 1;
            remoteCommandBus.publish({ type: 'START_GAME' });
            if (autoStartAttemptsRef.current < 5) {
              autoStartTimerRef.current = window.setTimeout(triggerStart, 140);
            } else {
              autoStartOnRemountRef.current = false;
            }
          };
          autoStartTimerRef.current = window.setTimeout(triggerStart, 45);
        }
      }

      const effectiveStatus =
        autoStartOnRemountRef.current && snapshot.status === 'READY'
          ? 'COUNTDOWN'
          : snapshot.status;

      const enriched: GameStateSnapshot = {
        ...snapshot,
        status: effectiveStatus,
        view: tvViewRef.current,
        paused: gamePausedRef.current,
        muted: mutedRef.current,
        previewEnabled: showCameraPreviewRef.current,
        uiSync: uiSyncRef.current,
      };
      setActivePlayMode(snapshot.playMode);

      const prev = lastSnapshotRef.current;
      const unchanged =
        prev !== null &&
        prev.game === enriched.game &&
        prev.view === enriched.view &&
        prev.status === enriched.status &&
        prev.paused === enriched.paused &&
        prev.countdownSec === enriched.countdownSec &&
        prev.jumps === enriched.jumps &&
        prev.jumpsP2 === enriched.jumpsP2 &&
        prev.remainingSec === enriched.remainingSec &&
        prev.durationSec === enriched.durationSec &&
        prev.playerCount === enriched.playerCount &&
        prev.playMode === enriched.playMode &&
        prev.level === enriched.level &&
        prev.supportsLevels === enriched.supportsLevels &&
        prev.muted === enriched.muted &&
        prev.previewEnabled === enriched.previewEnabled;

      if (!unchanged) {
        lastSnapshotRef.current = enriched;
        wsClientRef.current?.sendGameState(enriched);
      }

      if (snapshot.status === 'FINISHED') {
        setFinishedSnapshot(enriched);
        const key = `${snapshot.game}-${snapshot.jumps}-${snapshot.jumpsP2 ?? 0}-${snapshot.durationSec}`;
        if (recordedSnapshotKeyRef.current !== key) {
          recordedSnapshotKeyRef.current = key;
          if (
            snapshot.game === 'speed-run-3d' ||
            snapshot.game === 'speed-run-ciudad' ||
            snapshot.game === 'floor-is-lava-3d' ||
            snapshot.game === 'monky-jump' ||
            snapshot.game === 'jump-contest' ||
            snapshot.game === 'cartoon-jump'
          ) {
            const best = Math.max(snapshot.jumps, snapshot.jumpsP2 ?? 0);
            recordMokoGameResult({
              game: snapshot.game,
              score: best,
              playerCount: snapshot.playerCount ?? 1,
            });
          }

          setCupSession((prev) => {
            if (!prev || prev.roundDone || prev.finished) return prev;
            return {
              ...prev,
              totalP1: prev.totalP1 + snapshot.jumps,
              totalP2: prev.totalP2 + (snapshot.jumpsP2 ?? 0),
              roundDone: true,
            };
          });
        }
      } else {
        setFinishedSnapshot((cur) => (cur ? null : cur));
        if (snapshot.status === 'PLAYING') {
          recordedSnapshotKeyRef.current = '';
        }
      }
    },
    [],
  );

  // Pairing modal used when clicking Código/Ajustes while inside a game
  const pairingModal = showPairingModal && (
    <div className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 border-4 border-purple-500 rounded-3xl p-6 sm:p-8 max-w-lg w-full text-center space-y-5 shadow-2xl">
        <div>
          <p className="text-xs font-extrabold text-purple-600 uppercase">
            Vincular Cámara Móvil ({transport === 'p2p' ? 'WebRTC P2P' : 'Wi-Fi WebSocket'})
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            Escanea el QR o pon el código
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
          {qrDataUrl && (
            <div className="bg-white p-3 rounded-2xl border-2 border-slate-200 shrink-0">
              <img
                src={qrDataUrl}
                alt="Código QR para conectar el móvil"
                className="w-40 h-40 block"
              />
            </div>
          )}

          <div className="space-y-3 text-center sm:text-left">
            <div>
              <div className="text-xs text-slate-500 font-bold">Código de sala</div>
              <div className="font-mono tabular-nums text-5xl font-extrabold tracking-widest text-purple-900">
                {roomCode}
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed max-w-[230px]">
              Abre esta web en tu móvil en horizontal, pulsa <strong>Cámara Móvil</strong> e
              introduce este código.
            </p>

            <div className="text-xs font-bold">
              {presence.mobileConnected ? (
                <span className="text-emerald-600">Móvil conectado ✅</span>
              ) : (
                <span className="text-amber-600">Esperando conexión del móvil...</span>
              )}
            </div>
          </div>
        </div>

        {mobileJoinUrl && (
          <div className="text-[11px] font-mono text-slate-500 bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 break-all">
            {mobileJoinUrl}
          </div>
        )}

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setShowPairingModal(false)}
            className="h-11 px-6 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm transition-colors cursor-pointer"
          >
            Cerrar y seguir jugando
          </button>
        </div>
      </div>
    </div>
  );

  // MAIN MOKO TV MENU VIEW (matches attached MOKO Hub design)
  if (tvView === 'menu') {
    return (
      <div ref={stageRef}>
        <Suspense fallback={null}>
          <MountReadyBeacon
            onChunkMounted={markStageChunkLoaded}
            onSceneReady={markStageSceneReady}
          />
          <MokoTvMenu
            roomCode={roomCode}
            transport={transport}
            presence={presence}
            qrDataUrl={qrDataUrl}
            mobileJoinUrl={mobileJoinUrl}
            playerCount={playerCount}
            muted={muted}
            showCameraPreview={showCameraPreview}
            isFullscreen={isFullscreen}
            onPlayerCountChange={setPlayerCount}
            onToggleMute={toggleMute}
            onToggleCameraPreview={toggleCameraPreview}
            onToggleFullscreen={toggleFullscreen}
            onRecalibrateMobile={() => wsClientRef.current?.sendRecalibrate()}
            onLaunchGame={handleLaunchGame}
            onBackHome={onBack}
            externalModal={uiSync.menuModal}
            onModalChange={(menuModal) =>
              setUiSync((prev) => ({ ...prev, menuModal }))
            }
            externalFocusedIdx={uiSync.menuFocusedIdx}
            onFocusedIdxChange={(menuFocusedIdx) =>
              setUiSync((prev) => ({ ...prev, menuFocusedIdx }))
            }
          />
        </Suspense>

        {isStageLoading && (
          <MokoLoadingScreen
            progress={stageLoad.progress}
            fadingOut={stageLoad.fadingOut}
          />
        )}

        {/* Startup distraction-free QR popup (only QR code, after loading completes) */}
        {!isStageLoading && showStartupQr && !presence.mobileConnected && (
          <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
            <div className="relative bg-white rounded-[32px] p-5 sm:p-6 border-4 border-[#93C5FD] shadow-2xl flex items-center justify-center">
              <button
                type="button"
                onClick={() => setShowStartupQr(false)}
                aria-label="Cerrar QR"
                className="absolute -top-3.5 -right-3.5 w-10 h-10 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] hover:brightness-105 cursor-pointer"
              >
                <X className="w-5 h-5 stroke-[3]" />
              </button>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Código QR"
                  className="w-64 h-64 sm:w-72 sm:h-72 block rounded-xl"
                />
              ) : (
                <div className="w-64 h-64 sm:w-72 sm:h-72 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400">
                  <QrCode className="w-12 h-12" />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  const isFullscreenGameStage = activeGame !== 'youtube-runner';

  const effectivePaused =
    gamePaused || showGameSettings || showPairingModal || isStageLoading;

  if (isFullscreenGameStage) {
    return (
      <div
        ref={stageRef}
        className="relative w-screen h-dvh min-h-screen bg-slate-950 text-slate-50 overflow-hidden"
      >
        <div key={gameInstanceKey} className="absolute inset-0 w-full h-full">
          <Suspense fallback={null}>
            <MountReadyBeacon
              onChunkMounted={markStageChunkLoaded}
              onSceneReady={markStageSceneReady}
            />
            {activeGame === 'speed-run-3d' ? (
              <SpeedRun3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'speed-run-ciudad' ? (
              <CitySpeedRun3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'action-fit-city' ? (
              <ActionFitCityGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'circus-run-3d' ? (
              <CircusRun3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                initialCircusVariant="classic"
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'circus-bizarre-3d' ? (
              <CircusRun3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                initialCircusVariant="bizarre-corridor"
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'huida-jurasica' ? (
              <JurassicEscapeGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'huida-jurasica-jungla' ? (
              <JurassicJungleEscapeGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                onSwitchToClassic={() => handleLaunchGame('huida-jurasica')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'pose-dojo-3d' ? (
              <PoseDojo3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'pose-dojo-2d' ? (
              <PoseDojo2DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                onSwitchTo3D={() => handleLaunchGame('pose-dojo-3d')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'ar-blocks' ? (
              <ArBlocksGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'fruit-catcher' ? (
              <CazafrutasGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                onSwitchTo3D={() => handleLaunchGame('fruit-catcher-3d')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'fruit-catcher-3d' ? (
              <Cazafrutas3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                onSwitchTo2D={() => handleLaunchGame('fruit-catcher')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'fruit-saber' ? (
              <FruitSaberGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                variant="arrows"
                onSwitchVariant={() => handleLaunchGame('fruit-saber-libre')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'fruit-saber-libre' ? (
              <FruitSaberGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                variant="libre"
                onSwitchVariant={() => handleLaunchGame('fruit-saber')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'super-goalkeeper' ? (
              <SuperPorteroGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                variant="3d"
                onSwitchVariant={() => handleLaunchGame('super-goalkeeper-strikers')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'super-goalkeeper-strikers' ? (
              <SuperPorteroGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                variant="strikers"
                onSwitchVariant={() => handleLaunchGame('super-goalkeeper-2d')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'super-goalkeeper-2d' ? (
              <SuperPorteroGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                variant="2d"
                onSwitchVariant={() => handleLaunchGame('super-goalkeeper')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'moko-basket' ? (
              <MokoBasketGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'moko-laberinto' ? (
              <MokoLaberintoGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'topo-loco' ? (
              <TopoLocoGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'limpia-pantalla' ? (
              <LimpiaPantallaGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'dont-get-caught' ? (
              <QueNoTePilleGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'moko-dance' ? (
              <MokoDanceGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'moko-disco' ? (
              <MokoDiscoGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                onSwitchTo3D={() => handleLaunchGame('moko-dance')}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'moko-remo' ? (
              <MokoRemoGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'espejo-loco' ? (
              <EspejoLocoGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'tournaments' ? (
              <TorneosHubGame
                onLaunchGame={handleLaunchGame}
                onStartCup={handleStartCup}
                onBackToMenu={navigateCleanMenu}
                mobileConnected={presence.mobileConnected}
                externalCategory={uiSync.hubCategory}
                onCategoryChange={(hubCategory) =>
                  setUiSync((prev) => ({ ...prev, hubCategory }))
                }
                externalModal={uiSync.hubModal}
                onModalChange={(hubModal) =>
                  setUiSync((prev) => ({ ...prev, hubModal }))
                }
                externalFocusedIdx={uiSync.hubFocusedIdx}
                onFocusedIdxChange={(hubFocusedIdx) =>
                  setUiSync((prev) => ({ ...prev, hubFocusedIdx }))
                }
              />
            ) : activeGame === 'floor-is-lava-3d' ? (
              <FloorIsLava3DGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'monky-jump' ? (
              <MonkyJumpGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : activeGame === 'jump-contest' ? (
              <JumpContestGame
                telemetryP1={null}
                telemetryP2={null}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            ) : (
              <CartoonJumpGame
                telemetry={null}
                onGameStateChange={handleGameStateChange}
                externalPaused={effectivePaused}
                fullscreenLayout
              />
            )}
          </Suspense>
        </div>

        {isStageLoading && (
          <MokoLoadingScreen
            progress={stageLoad.progress}
            fadingOut={stageLoad.fadingOut}
          />
        )}

        {/* Active Tournament Round Banner */}
        {cupSession && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 bg-white/95 text-slate-900 border-3 border-amber-400 rounded-2xl px-4 py-1.5 shadow-xl">
            <Trophy className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="text-xs font-extrabold whitespace-nowrap">
              {cupSession.cup.title} · Prueba {cupSession.roundIdx + 1}/
              {cupSession.cup.games.length} ({cupSession.totalP1} pts)
            </span>
            {cupSession.roundDone && !cupSession.finished && (
              <button
                type="button"
                onClick={handleAdvanceCup}
                className="px-3 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                {cupSession.roundIdx + 1 >= cupSession.cup.games.length
                  ? 'Ver Copa Final'
                  : 'Siguiente prueba →'}
              </button>
            )}
          </div>
        )}

        {/* Tournament Podium Overlay */}
        {cupSession?.finished && (
          <div className="fixed inset-0 z-40 bg-slate-950/75 flex items-center justify-center p-4">
            <div className="bg-white text-slate-900 border-4 border-amber-400 rounded-3xl p-8 max-w-md w-full text-center space-y-5 shadow-2xl">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-400 text-white flex items-center justify-center shadow">
                <Trophy className="w-9 h-9" />
              </div>
              <h2 className="font-display text-3xl font-extrabold text-slate-900">
                ¡Copa Completada!
              </h2>
              <p className="text-sm text-slate-600">
                Habéis terminado las {cupSession.cup.games.length} pruebas de{' '}
                <strong>{cupSession.cup.title}</strong>.
              </p>
              <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4">
                <div className="text-xs font-bold text-amber-700">Puntuación Total</div>
                <div className="font-display text-4xl font-extrabold text-slate-900 tabular-nums">
                  {cupSession.totalP1} pts
                </div>
              </div>
              <button
                type="button"
                onClick={navigateCleanMenu}
                className="w-full h-12 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 text-white font-display font-extrabold text-base shadow cursor-pointer"
              >
                Volver al Menú Moko
              </button>
            </div>
          </div>
        )}

        {/* Fixed Top-Right 3 Controls (Portero style): [Sound] [Pause] [Settings] — hidden in all-games hub and YouTube mode */}
        {activeGame !== 'tournaments' && activePlayMode !== 'youtube-auto' && (
          <div className="fixed top-2.5 right-3 sm:top-4 sm:right-5 z-40 flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Activar sonido' : 'Silenciar sonido'}
              title={muted ? 'Activar sonido' : 'Silenciar sonido'}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] hover:brightness-105 active:translate-y-0.5 cursor-pointer"
            >
              {muted ? (
                <VolumeX className="w-5 h-5 stroke-[2.6]" />
              ) : (
                <Volume2 className="w-5 h-5 stroke-[2.6]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setGamePaused((p) => !p)}
              aria-label={gamePaused ? 'Reanudar partida' : 'Pausar partida'}
              title={gamePaused ? 'Reanudar partida' : 'Pausar partida'}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] hover:brightness-105 active:translate-y-0.5 cursor-pointer"
            >
              {gamePaused ? (
                <Play className="w-5 h-5 fill-[#0033AA] ml-0.5" />
              ) : (
                <Pause className="w-5 h-5 fill-[#0033AA]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowGameSettings(true)}
              aria-label="Ajustes"
              title="Ajustes"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA] hover:brightness-105 active:translate-y-0.5 cursor-pointer"
            >
              <Settings className="w-5 h-5 stroke-[2.6]" />
            </button>
          </div>
        )}

        {/* Universal Pause Overlay */}
        {gamePaused && !showGameSettings && !showPairingModal && activeGame !== 'tournaments' && (
          <div className="fixed inset-0 z-40 bg-[#061529]/65 flex items-center justify-center p-4">
            <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-sm w-full text-center shadow-[0_12px_0_#002280] space-y-5">
              <h2 className="font-cartoon text-3xl font-bold text-[#0044CC]">
                Juego en Pausa
              </h2>
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => setGamePaused(false)}
                  className="w-full h-12 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 text-white font-cartoon text-xl font-bold border-2 border-white shadow-[0_5px_0_#15803D] cursor-pointer"
                >
                  Continuar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGamePaused(false);
                    setGameInstanceKey((k) => k + 1);
                  }}
                  className="w-full h-11 rounded-2xl bg-sky-100 hover:bg-sky-200 text-[#0044CC] font-cartoon text-base font-bold border-2 border-[#93C5FD] cursor-pointer"
                >
                  Reiniciar partida
                </button>
                <button
                  type="button"
                  onClick={navigateCleanMenu}
                  className="w-full h-11 rounded-2xl bg-amber-100 hover:bg-amber-200 text-[#92400E] font-cartoon text-base font-bold border-2 border-[#F59E0B] cursor-pointer"
                >
                  Volver al Menú Moko
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Large Game Settings Popup */}
        {showGameSettings && activeGame !== 'tournaments' && (
          <div className="fixed inset-0 z-50 bg-[#061529]/75 flex items-center justify-center p-4">
            <div className="bg-[#FFFDF8] text-slate-900 border-[5px] border-[#0044CC] rounded-[32px] p-6 sm:p-8 max-w-xl w-full shadow-[0_12px_0_#002280] space-y-5 max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-[3px] border-white shadow-[0_4px_0_#B45309] flex items-center justify-center text-[#0033AA]">
                    <Settings className="w-6 h-6 stroke-[2.5]" />
                  </div>
                  <div>
                    <h2 className="font-cartoon text-2xl sm:text-3xl font-bold text-[#0044CC]">
                      Ajustes del Juego
                    </h2>
                    <p className="text-xs font-bold text-slate-500">
                      Sala {roomCode} · {presence.mobileConnected ? 'Móvil conectado' : 'Sin móvil'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGameSettings(false)}
                  aria-label="Cerrar ajustes"
                  className="w-10 h-10 rounded-full bg-sky-100 hover:bg-sky-200 text-[#0044CC] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowGameSettings(false);
                    setGamePaused(false);
                  }}
                  className="h-14 px-5 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-lg font-bold border-[3px] border-white shadow-[0_5px_0_#15803D] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-white" />
                  Continuar jugando
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowGameSettings(false);
                    setGamePaused(false);
                    setGameInstanceKey((k) => k + 1);
                  }}
                  className="h-14 px-5 rounded-2xl bg-gradient-to-b from-[#1D6BFF] to-[#0044CC] hover:brightness-105 text-white font-cartoon text-lg font-bold border-[3px] border-white shadow-[0_5px_0_#002280] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-5 h-5" />
                  Reiniciar juego
                </button>

                <button
                  type="button"
                  onClick={navigateCleanMenu}
                  className="sm:col-span-2 h-14 px-5 rounded-2xl bg-gradient-to-b from-[#FF5232] to-[#DC2626] hover:brightness-105 text-white font-cartoon text-lg font-bold border-[3px] border-white shadow-[0_5px_0_#7F1D1D] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Home className="w-5 h-5" />
                  Finalizar juego y volver al menú
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={toggleCameraPreview}
                  className={`h-12 px-3 rounded-2xl border-2 font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer ${
                    showCameraPreview
                      ? 'bg-emerald-100 hover:bg-emerald-200 border-emerald-400 text-emerald-900'
                      : 'bg-sky-50 hover:bg-sky-100 border-[#93C5FD] text-[#0044CC]'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  {showCameraPreview ? 'Cámara + Esqueleto: Sí' : 'Cámara + Esqueleto: No'}
                </button>

                <button
                  type="button"
                  onClick={toggleMute}
                  className="h-12 px-3 rounded-2xl bg-sky-50 hover:bg-sky-100 border-2 border-[#93C5FD] text-[#0044CC] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {muted ? <VolumeX className="w-4 h-4 text-red-500" /> : <Volume2 className="w-4 h-4 text-emerald-600" />}
                  {muted ? 'Sonido: No' : 'Sonido: Sí'}
                </button>

                <button
                  type="button"
                  onClick={() => setPlayerCount(playerCount === 1 ? 2 : 1)}
                  className="h-12 px-3 rounded-2xl bg-sky-50 hover:bg-sky-100 border-2 border-[#93C5FD] text-[#0044CC] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  {playerCount === 1 ? '1 Jugador' : '2 Jugadores'}
                </button>

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="h-12 px-3 rounded-2xl bg-sky-50 hover:bg-sky-100 border-2 border-[#93C5FD] text-[#0044CC] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                  {isFullscreen ? 'Salir TV' : 'Pantalla completa'}
                </button>
              </div>

              <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0044CC]">
                  {presence.mobileConnected ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>Cámara móvil conectada (Sala {roomCode})</span>
                    </>
                  ) : (
                    <>
                      <QrCode className="w-4 h-4" />
                      <span>Conectar cámara móvil (Sala {roomCode})</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowGameSettings(false);
                      setShowPairingModal(true);
                    }}
                    className="h-9 px-3.5 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Ver QR
                  </button>

                  {presence.mobileConnected && (
                    <button
                      type="button"
                      onClick={() => wsClientRef.current?.sendRecalibrate()}
                      className="h-9 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Calibrar
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Universal Victory & Play-Again Popup on TV when ANY game finishes */}
        {finishedSnapshot &&
          !cupSession &&
          !gamePaused &&
          !showGameSettings &&
          !showPairingModal &&
          activeGame !== 'tournaments' && (
            <MokoPlayAgainModal
              scoreLabel={isGoalkeeperGame(finishedSnapshot.game) ? 'Paradas' : 'Puntuación'}
              scoreText={
                finishedSnapshot.playerCount === 2 &&
                finishedSnapshot.jumpsP2 !== undefined
                  ? `🔵 ${finishedSnapshot.jumps} · 🔴 ${finishedSnapshot.jumpsP2}`
                  : String(finishedSnapshot.jumps)
              }
              rightLabel="Récord"
              rightValue={String(
                Math.max(
                  loadMokoProgress().records[finishedSnapshot.game]?.bestScore ?? 0,
                  finishedSnapshot.bestScore ?? 0,
                  finishedSnapshot.jumps +
                    (finishedSnapshot.playerCount === 2
                      ? (finishedSnapshot.jumpsP2 ?? 0)
                      : 0),
                ),
              )}
              onYes={() => {
                if (autoStartTimerRef.current !== null) {
                  window.clearTimeout(autoStartTimerRef.current);
                  autoStartTimerRef.current = null;
                }
                setFinishedSnapshot(null);
                lastSnapshotRef.current = null;
                autoStartAttemptsRef.current = 0;
                autoStartOnRemountRef.current = true;
                setGameInstanceKey((k) => k + 1);
              }}
              onNo={navigateCleanMenu}
            />
          )}

        {showCameraPreview && (
          <div className="pointer-events-none fixed bottom-3 right-3 z-30">
            <MiniSkeletonView
              connected={presence.mobileConnected}
              label="Móvil"
            />
          </div>
        )}

        {pairingModal}
      </div>
    );
  }

  // YouTube Brain Break Mode inside TV
  return (
    <div ref={stageRef} className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-950/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={navigateCleanMenu}
            className="h-10 px-3 rounded-xl bg-lime-400 hover:bg-lime-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Menú Moko
          </button>
          <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
            Moko TV · YouTube Brain Break
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs sm:text-sm">
          <div>
            <span className="text-slate-400 mr-1.5">Puntos</span>
            <span className="font-mono tabular-nums font-bold text-emerald-400 text-base">
              {sync.score}
            </span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">Racha</span>
            <span className="font-mono tabular-nums font-bold text-amber-300 text-base">
              x{sync.streak}
            </span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">Retos</span>
            <span className="font-mono tabular-nums font-semibold text-white">
              {sync.completedCount}/{sync.totalCount}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowPairingModal((v) => !v)}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              presence.mobileConnected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-purple-600 text-white border-purple-400'
            }`}
          >
            <QrCode className="w-4 h-4" />
            Sala <span className="font-mono tabular-nums font-bold">{roomCode}</span>
          </button>

          {presence.mobileConnected && (
            <button
              type="button"
              onClick={() => wsClientRef.current?.sendRecalibrate()}
              className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recalibrar
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowEditor((v) => !v)}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              showEditor
                ? 'bg-slate-100 text-slate-950 border-white'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Editor
          </button>

          <button
            type="button"
            onClick={() => sync.resetProgress()}
            title="Reiniciar puntuación y retos"
            className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Activar sonido' : 'Silenciar efectos'}
            className="h-10 w-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Pantalla completa"
            className="h-10 w-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4">
        <Suspense fallback={<MokoLoadingScreen variant="contained" className="min-h-[420px] rounded-3xl" />}>
          <VideoLoaderBar
            activeVideoId={videoId}
            activeTitle={videoTitle}
            analysisSource={analysisSource}
            onSelectVideo={handleSelectVideo}
          />

          <div className="relative w-full min-h-[420px] rounded-3xl overflow-hidden shadow-2xl">
            <div className="relative w-full aspect-video max-h-[76vh] bg-black rounded-2xl overflow-hidden border border-slate-800">
              <YouTubePlayerBox
                videoId={videoId}
                playerRef={playerRef}
                onPlayingChange={setIsPlaying}
              />

              <PauseChallengeOverlay
                upcomingCue={sync.upcomingCue}
                waitingCue={sync.waitingCue}
                feedbackBanner={sync.feedbackBanner}
                onSkip={sync.skipWaitingCue}
              />
            </div>

            {showCameraPreview && (
              <div className="pointer-events-none absolute bottom-3 right-3 z-20">
                <MiniSkeletonView
                  connected={presence.mobileConnected}
                  label="Móvil"
                />
              </div>
            )}
          </div>

          {showEditor && (
            <QuickCueEditor
              cues={cues}
              cueStatuses={sync.cueStatuses}
              currentMs={sync.currentMs}
              onAddCueAtNow={handleAddCueAtNow}
              onDeleteCue={handleDeleteCue}
              onSeekTo={handleSeekTo}
              onResetToAuto={handleResetToAuto}
            />
          )}
        </Suspense>
      </main>

      {pairingModal}
    </div>
  );
}
