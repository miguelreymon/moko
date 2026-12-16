import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Gamepad2,
  Home,
  Lock,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Trophy,
  User,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import {
  MOKO_CATEGORY_TABS,
  MOKO_GAME_BY_ID,
  MOKO_GAMES_CATALOG,
  type GameCategory,
} from '../data/mokoGamesCatalog';
import {
  useMobileVoiceCommands,
  type VoiceActionId,
} from '../hooks/useMobileVoiceCommands';
import {
  requestDeviceMotionAccess,
  usePhoneStability,
} from '../hooks/usePhoneStability';
import {
  startPoseTrackingSession,
  type PoseSessionController,
} from '../motion/poseTracker';
import {
  ACTION_META,
  type GameId,
  type GameStateSnapshot,
  type RemoteCommand,
  type RoomPresence,
  type TelemetryPacket,
} from '../types/game';
import { loadMokoProgress } from '../utils/mokoProgress';
import { RoomWebSocketClient } from '../utils/wsClient';
import { CalibrationGateOverlay } from './CalibrationGateOverlay';
import { MokoPlayAgainModal } from './MokoPlayAgainModal';
import { MOKO_CUPS, type TournamentCup } from './TorneosHubGame';

interface MobileControllerModeProps {
  initialRoomCode?: string;
  onBack: () => void;
}

type CameraPlayerMode = 'p1' | 'dual' | 'p2';
type MobileSurface = 'remote' | 'motion';

function isGoalkeeperGame(game: GameId): boolean {
  return (
    game === 'super-goalkeeper' ||
    game === 'super-goalkeeper-2d' ||
    game === 'super-goalkeeper-strikers'
  );
}

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(
    doc.fullscreenElement ||
      doc.webkitFullscreenElement ||
      doc.mozFullScreenElement ||
      doc.msFullscreenElement,
  );
}

function isStandaloneFullscreenApp(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(
    nav.standalone ||
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      window.matchMedia?.('(display-mode: standalone)').matches,
  );
}

export function MobileControllerMode({
  initialRoomCode = '',
  onBack,
}: MobileControllerModeProps) {
  const [roomInput, setRoomInput] = useState(
    /^\d{4}$/.test(initialRoomCode) ? initialRoomCode : '',
  );
  const [joinedRoom, setJoinedRoom] = useState<string | null>(
    /^\d{4}$/.test(initialRoomCode) ? initialRoomCode : null,
  );
  const [camMode, setCamMode] = useState<CameraPlayerMode>('p1');
  const [wsConnected, setWsConnected] = useState(false);
  const [transport, setTransport] = useState<'ws' | 'p2p'>('ws');
  const [presence, setPresence] = useState<RoomPresence | null>(null);
  const [tvGameState, setTvGameState] = useState<GameStateSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [mobileSurface, setMobileSurface] = useState<MobileSurface>('remote');
  const [selectedCategory, setSelectedCategory] = useState<GameCategory | 'torneos'>('todos');
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);
  const [localMuted, setLocalMuted] = useState(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);
  const [dualCalSkipped, setDualCalSkipped] = useState(false);
  const [fps, setFps] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseCtrlRef = useRef<PoseSessionController | null>(null);
  const wsClientRef = useRef<RoomWebSocketClient | null>(null);
  const wasCalibratedRef = useRef(false);
  const lastTvPlayerCountRef = useRef<1 | 2 | undefined>(undefined);
  const lastUiPushMsRef = useRef(0);
  const lastUiActionRef = useRef<string>('IDLE');
  const latestPreviewCfgRef = useRef({ hq: false, enabled: true });
  const voiceBannerTimerRef = useRef<number | null>(null);
  const lastPacketRef = useRef<TelemetryPacket | null>(null);
  const stabilityReadyRef = useRef(false);
  const lastFsAttemptMsRef = useRef(0);
  const fsInFlightRef = useRef(false);

  const sendRemoteCommand = useCallback((command: RemoteCommand) => {
    wsClientRef.current?.sendRemoteCommand(command);
  }, []);

  const handleBackToMenuFromRemote = useCallback(() => {
    sendRemoteCommand({ type: 'OPEN_MENU' });
    setTvGameState((prev) =>
      prev
        ? {
            ...prev,
            view: 'menu',
            status: 'READY',
            paused: false,
            uiSync: {
              ...prev.uiSync,
              menuModal: 'none',
              hubModal: 'none',
              hubCategory: 'todos',
            },
          }
        : prev,
    );
  }, [sendRemoteCommand]);

  const handlePlayAgainFromRemote = useCallback(() => {
    sendRemoteCommand({ type: 'PLAY_AGAIN' });
    setTvGameState((prev) =>
      prev
        ? {
            ...prev,
            status: 'COUNTDOWN',
            paused: false,
            jumps: 0,
            jumpsP2: undefined,
          }
        : prev,
    );
  }, [sendRemoteCommand]);

  const showVoiceToast = useCallback((text: string) => {
    setVoiceBanner(text);
    if (voiceBannerTimerRef.current !== null) {
      window.clearTimeout(voiceBannerTimerRef.current);
    }
    voiceBannerTimerRef.current = window.setTimeout(() => {
      setVoiceBanner(null);
    }, 2600);
  }, []);

  const handleVoiceAction = useCallback(
    (action: VoiceActionId) => {
      if (action === 'EXIT_TO_MENU') {
        handleBackToMenuFromRemote();
        showVoiceToast('Voz: «Salir del juego» · Volviendo al menú');
      } else if (action === 'PAUSE_GAME') {
        sendRemoteCommand({ type: 'PAUSE_GAME' });
        showVoiceToast('Voz: «Pausa» · Partida pausada');
      } else if (action === 'RESUME_GAME') {
        sendRemoteCommand({ type: 'RESUME_GAME' });
        showVoiceToast('Voz: «Seguir jugando» · Reanudando partida');
      } else if (action === 'PLAY_AGAIN_YES') {
        handlePlayAgainFromRemote();
        showVoiceToast('Voz: «Sí» · ¡Empezando de nuevo!');
      } else if (action === 'PLAY_AGAIN_NO') {
        handleBackToMenuFromRemote();
        showVoiceToast('Voz: «No» · Volviendo al menú');
      }
    },
    [
      handleBackToMenuFromRemote,
      handlePlayAgainFromRemote,
      sendRemoteCommand,
      showVoiceToast,
    ],
  );

  const voice = useMobileVoiceCommands({
    active: Boolean(joinedRoom),
    allowFinishReply: tvGameState?.status === 'FINISHED',
    onAction: handleVoiceAction,
  });

  const stability = usePhoneStability({
    enabled: Boolean(joinedRoom),
    cameraReady,
    holdMs: 500,
    onStabilityChange: (fixed) => {
      stabilityReadyRef.current = fixed;
      const base: TelemetryPacket = lastPacketRef.current ?? {
        ts: Date.now(),
        calibrated: false,
        calibrationProgress: 0,
        lane: 'CENTER',
        activeActions: [],
        primaryAction: 'IDLE',
        energy: 0,
      };
      wsClientRef.current?.sendTelemetry({
        ...base,
        ts: Date.now(),
        handPointerReady: fixed,
      });
    },
  });

  useEffect(() => {
    stabilityReadyRef.current = stability.isFixedAndPrepared;
  }, [stability.isFixedAndPrepared]);

  const enterImmersiveFullscreen = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastFsAttemptMsRef.current < 180) return;
    if (fsInFlightRef.current) return;
    lastFsAttemptMsRef.current = now;

    if (!isDocumentFullscreen() && !isStandaloneFullscreenApp()) {
      fsInFlightRef.current = true;
      try {
        const rootEl = document.documentElement as FullscreenElement;
        const bodyEl = document.body as FullscreenElement;
        if (rootEl.requestFullscreen) {
          try {
            await rootEl.requestFullscreen({ navigationUI: 'hide' });
          } catch {
            await rootEl.requestFullscreen();
          }
        } else if (rootEl.webkitRequestFullscreen) {
          await Promise.resolve(rootEl.webkitRequestFullscreen());
        } else if (rootEl.mozRequestFullScreen) {
          await Promise.resolve(rootEl.mozRequestFullScreen());
        } else if (rootEl.msRequestFullscreen) {
          await Promise.resolve(rootEl.msRequestFullscreen());
        } else if (bodyEl?.requestFullscreen) {
          await bodyEl.requestFullscreen();
        }
      } catch {
        // Mobile browsers without PWA install block fullscreen until first touch
        try {
          window.scrollTo(0, 1);
        } catch {
          // Ignore scroll error
        }
      } finally {
        fsInFlightRef.current = false;
      }
    }

    try {
      const orientation = screen.orientation as
        | { lock?: (mode: string) => Promise<void> }
        | undefined;
      orientation?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Ignore orientation lock denial
    }
  }, []);

  // Lock outer document viewport & eliminate browser pull-to-refresh / native scrollbars while in Mobile Mode
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    html.classList.add('moko-mobile-immersive');
    body.classList.add('moko-mobile-immersive');
    return () => {
      html.classList.remove('moko-mobile-immersive');
      body.classList.remove('moko-mobile-immersive');
    };
  }, []);

  // Automatically enter fullscreen on QR join, when TV connects, and seamlessly on first interaction anywhere
  useEffect(() => {
    if (!joinedRoom) return;

    void enterImmersiveFullscreen(true);

    const handleUserActivation = () => {
      if (!isDocumentFullscreen()) {
        void enterImmersiveFullscreen(false);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !isDocumentFullscreen()) {
        void enterImmersiveFullscreen(true);
      }
    };

    window.addEventListener('touchend', handleUserActivation, {
      capture: true,
      passive: true,
    });
    window.addEventListener('pointerup', handleUserActivation, {
      capture: true,
      passive: true,
    });
    window.addEventListener('click', handleUserActivation, {
      capture: true,
      passive: true,
    });
    window.addEventListener('keydown', handleUserActivation, {
      capture: true,
      passive: true,
    });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('touchend', handleUserActivation, {
        capture: true,
      });
      window.removeEventListener('pointerup', handleUserActivation, {
        capture: true,
      });
      window.removeEventListener('click', handleUserActivation, {
        capture: true,
      });
      window.removeEventListener('keydown', handleUserActivation, {
        capture: true,
      });
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [joinedRoom, enterImmersiveFullscreen]);

  // Re-attempt fullscreen automatically the moment WebSocket/TV pairing completes
  useEffect(() => {
    if (!joinedRoom) return;
    if (wsConnected || presence?.tvConnected) {
      void enterImmersiveFullscreen(true);
    }
  }, [joinedRoom, wsConnected, presence?.tvConnected, enterImmersiveFullscreen]);

  useEffect(() => {
    return () => {
      if (voiceBannerTimerRef.current !== null) {
        window.clearTimeout(voiceBannerTimerRef.current);
      }
    };
  }, []);

  // Connect WebSocket (or P2P WebRTC fallback) once a 4-digit room is confirmed
  useEffect(() => {
    if (!joinedRoom) return;

    const client = new RoomWebSocketClient('mobile', joinedRoom, {
      onConnectionChange: (connected, mode) => {
        setWsConnected(connected);
        if (mode) setTransport(mode);
      },
      onJoined: (_code, pres) => {
        setPresence(pres);
        setErrorMsg(null);
      },
      onPresence: (pres) => setPresence(pres),
      onGameState: (snapshot) => {
        setTvGameState(snapshot);
        if (typeof snapshot.muted === 'boolean') {
          setLocalMuted(snapshot.muted);
        }
        if (
          snapshot.playerCount &&
          snapshot.playerCount !== lastTvPlayerCountRef.current
        ) {
          lastTvPlayerCountRef.current = snapshot.playerCount;
          setCamMode((prev) =>
            prev === 'p2' ? 'p2' : snapshot.playerCount === 2 ? 'dual' : 'p1',
          );
        }
      },
      onRecalibrate: () => {
        poseCtrlRef.current?.recalibrate();
      },
      onError: (msg) => setErrorMsg(msg),
    });
    wsClientRef.current = client;

    return () => {
      client.disconnect();
      wsClientRef.current = null;
    };
  }, [joinedRoom]);

  // Automatic switch between Touch Remote Launcher and Motion Detector Visor
  useEffect(() => {
    if (!joinedRoom) return;
    if (
      !tvGameState ||
      tvGameState.view === 'menu' ||
      tvGameState.game === 'tournaments' ||
      tvGameState.paused
    ) {
      setMobileSurface('remote');
      return;
    }
    if (tvGameState.status === 'COUNTDOWN' || tvGameState.status === 'PLAYING') {
      setMobileSurface('motion');
    } else {
      setMobileSurface('remote');
    }
  }, [
    joinedRoom,
    tvGameState,
    tvGameState?.view,
    tvGameState?.game,
    tvGameState?.status,
    tvGameState?.paused,
  ]);

  // Start MediaPipe WASM pose tracking continuously while joined (restarts cleanly if camMode changes)
  useEffect(() => {
    if (!joinedRoom || !videoRef.current) return;

    let cancelled = false;
    setCameraReady(false);
    setAiReady(false);
    setCameraError(null);
    setDualCalSkipped(false);
    wasCalibratedRef.current = false;

    startPoseTrackingSession({
      videoEl: videoRef.current,
      canvasEl: canvasRef.current,
      maxPoses: camMode === 'dual' ? 2 : 1,
      playerSlot: camMode === 'p2' ? 2 : 1,
      minSendIntervalMs: 28,
      onReady: () => {
        if (!cancelled) setCameraReady(true);
      },
      onAiReady: () => {
        if (!cancelled) setAiReady(true);
      },
      onFps: (val) => {
        if (!cancelled) setFps(val);
      },
      onError: (msg) => {
        if (!cancelled) setCameraError(msg);
      },
      onPreviewFrame: (dataUrl) => {
        if (!cancelled) {
          wsClientRef.current?.sendPreviewFrame(dataUrl);
        }
      },
      onTelemetry: (packet) => {
        if (cancelled) return;
        const enrichedPacket: TelemetryPacket = {
          ...packet,
          handPointerReady: stabilityReadyRef.current,
        };
        lastPacketRef.current = enrichedPacket;
        wsClientRef.current?.sendTelemetry(enrichedPacket);

        const isCalibrated =
          camMode === 'dual'
            ? Boolean(packet.calibrated && packet.p2?.calibrated)
            : Boolean(packet.calibrated);
        const calChanged = isCalibrated !== wasCalibratedRef.current;
        if (isCalibrated && !wasCalibratedRef.current) {
          wasCalibratedRef.current = true;
          soundFx.playResumeSuccess();
        } else if (!isCalibrated) {
          wasCalibratedRef.current = false;
        }

        const now = performance.now();
        const actionKey = `${packet.primaryAction}:${packet.lane ?? ''}:${packet.p2?.primaryAction ?? ''}:${packet.p2?.lane ?? ''}:${packet.calibrated ? 1 : 0}:${packet.p2?.calibrated ? 1 : 0}`;
        if (
          calChanged ||
          (!isCalibrated && now - lastUiPushMsRef.current >= 140) ||
          (isCalibrated && actionKey !== lastUiActionRef.current)
        ) {
          lastUiPushMsRef.current = now;
          lastUiActionRef.current = actionKey;
          setTelemetry(packet);
        }
      },
    }).then((ctrl) => {
      if (cancelled) {
        ctrl.stop();
      } else {
        poseCtrlRef.current = ctrl;
        ctrl.setHighQualityPreview(latestPreviewCfgRef.current.hq);
        ctrl.setPreviewEnabled(latestPreviewCfgRef.current.enabled);
      }
    });

    return () => {
      cancelled = true;
      poseCtrlRef.current?.stop();
      poseCtrlRef.current = null;
    };
  }, [joinedRoom, camMode]);

  useEffect(() => {
    const isAr = tvGameState?.game === 'ar-blocks';
    const tvWantsPreview = Boolean(tvGameState?.previewEnabled);
    const enabled = isAr || tvWantsPreview;
    latestPreviewCfgRef.current = { hq: isAr, enabled };
    const ctrl = poseCtrlRef.current;
    if (!ctrl) return;
    ctrl.setHighQualityPreview(isAr);
    ctrl.setPreviewEnabled(enabled);
  }, [tvGameState?.game, tvGameState?.previewEnabled]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim();
    if (!/^\d{4}$/.test(cleaned)) {
      setErrorMsg('Introduce el código de 4 dígitos que aparece en la TV.');
      return;
    }
    setErrorMsg(null);
    void requestDeviceMotionAccess();
    void enterImmersiveFullscreen(true);
    setJoinedRoom(cleaned);
  };

  const handleRecalibrate = () => {
    wasCalibratedRef.current = false;
    setDualCalSkipped(false);
    poseCtrlRef.current?.recalibrate();
  };

  const handleSetPlayers = (count: 1 | 2) => {
    setCamMode(count === 2 ? 'dual' : 'p1');
    sendRemoteCommand({ type: 'SET_PLAYER_COUNT', playerCount: count });
  };

  const handleToggleMute = () => {
    const next = !localMuted;
    setLocalMuted(next);
    sendRemoteCommand({ type: 'SET_MUTE', muted: next });
  };

  const handleLaunchGameFromRemote = (game: GameId) => {
    sendRemoteCommand({ type: 'LAUNCH_GAME', game });
    setTvGameState((prev) => ({
      ...(prev ?? {
        jumps: 0,
        remainingSec: 0,
        durationSec: 0,
        playerCount: camMode === 'dual' ? 2 : 1,
      }),
      view: 'playing',
      game,
      status: 'READY',
      paused: false,
    }));
  };

  const handleStartCupFromRemote = (cup: TournamentCup) => {
    sendRemoteCommand({ type: 'START_CUP', cupId: cup.id });
    const firstGame = cup.games[0]?.id;
    if (firstGame) {
      setTvGameState((prev) => ({
        ...(prev ?? {
          jumps: 0,
          remainingSec: 0,
          durationSec: 0,
          playerCount: camMode === 'dual' ? 2 : 1,
        }),
        view: 'playing',
        game: firstGame,
        status: 'READY',
        paused: false,
      }));
    }
  };

  const activeGameEntry = tvGameState ? MOKO_GAME_BY_ID[tvGameState.game] : undefined;
  const variantSiblings = useMemo(() => {
    if (!activeGameEntry?.variantGroup) return [];
    return MOKO_GAMES_CATALOG.filter(
      (g) => g.variantGroup === activeGameEntry.variantGroup,
    );
  }, [activeGameEntry?.variantGroup]);

  const currentActionMeta =
    telemetry && telemetry.primaryAction !== 'IDLE'
      ? ACTION_META[telemetry.primaryAction]
      : telemetry?.p2 && telemetry.p2.primaryAction !== 'IDLE'
        ? ACTION_META[telemetry.p2.primaryAction]
        : null;

  const p2ActionMeta =
    telemetry?.p2 && telemetry.p2.primaryAction !== 'IDLE'
      ? ACTION_META[telemetry.p2.primaryAction]
      : null;

  const isDualComplete = Boolean(telemetry?.calibrated && telemetry?.p2?.calibrated);
  const isAnyCalibrated =
    camMode === 'dual'
      ? isDualComplete ||
        (dualCalSkipped && Boolean(telemetry?.calibrated || telemetry?.p2?.calibrated))
      : Boolean(telemetry?.calibrated);

  const isMainMenu = !tvGameState || tvGameState.view === 'menu';
  const isTorneosHub =
    tvGameState?.view === 'playing' && tvGameState.game === 'tournaments';
  const isMenuOrHub = isMainMenu || isTorneosHub;
  const activePlayerCount: 1 | 2 =
    tvGameState?.playerCount ?? (camMode === 'dual' ? 2 : 1);
  const levelLabels =
    tvGameState?.levelLabels ??
    activeGameEntry?.levelLabels ?? ['Nivel 1', 'Nivel 2', 'Nivel 3'];
  const supportsLevels = Boolean(
    tvGameState?.supportsLevels || activeGameEntry?.supportsLevels,
  );
  const filteredCatalogGames = useMemo(() => {
    if (selectedCategory === 'torneos') return [];
    if (selectedCategory === 'todos') return MOKO_GAMES_CATALOG;
    return MOKO_GAMES_CATALOG.filter((g) => g.category === selectedCategory);
  }, [selectedCategory]);

  const currentLevel = tvGameState?.level ?? 1;

  // Room entry view (before camera activates)
  if (!joinedRoom) {
    return (
      <div className="h-dvh min-h-screen bg-slate-950 text-slate-50 flex flex-col overflow-hidden">
        <header className="shrink-0 h-12 px-4 bg-slate-950/95 border-b border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Salir
          </button>
          <div className="font-display text-sm font-bold text-white truncate">
            Mando + Cámara Móvil
          </div>
          <span className="text-xs text-slate-400">Listo</span>
        </header>

        <main className="flex-1 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <form
            onSubmit={handleJoinSubmit}
            className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Smartphone className="w-6 h-6 rotate-90" />
              </div>
              <div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-white">
                  Conectar móvil a la TV
                </h1>
                <p className="text-xs text-slate-400">
                  Elige los juegos desde el móvil y, al empezar la cuenta atrás, se activará el detector de movimiento automáticamente.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor="room-code-input"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Código de sala de 4 dígitos
                </label>
                <input
                  id="room-code-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  value={roomInput}
                  onChange={(e) =>
                    setRoomInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder="1234"
                  className="w-full h-14 text-center font-mono tabular-nums text-3xl font-extrabold tracking-[0.3em] rounded-2xl bg-slate-950 border border-slate-700 text-amber-300 placeholder:text-slate-700 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <button
                type="submit"
                className="sm:w-52 h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-bold text-sm sm:text-base transition-all cursor-pointer shrink-0"
              >
                Conectar mando y cámara
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-rose-400 text-center">
                {errorMsg}
              </p>
            )}
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 w-screen h-[100dvh] bg-black text-slate-50 overflow-hidden overscroll-none select-none touch-manipulation">
      {/* Continuously Mounted Full-Bleed Camera + Pose Skeleton Layer (instant swap on Countdown) */}
      <video
        ref={videoRef}
        playsInline
        muted
        style={{ transform: 'scaleX(-1)' }}
        className="absolute inset-0 w-full h-full object-cover"
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-cover pointer-events-none"
      />

      {/* Voice Command Toast Feedback (visible on BOTH Remote & Motion Visor) */}
      {(voiceBanner || voice.lastMatchedLabel) && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-emerald-500 text-slate-950 border-2 border-white rounded-2xl px-4 py-2 shadow-2xl font-display text-xs sm:text-sm font-extrabold whitespace-nowrap flex items-center gap-2">
          <Mic className="w-4 h-4" />
          <span>{voiceBanner ?? `Voz: «${voice.lastMatchedLabel}»`}</span>
        </div>
      )}

      {/* ==================== SURFACE 1: MOTION DETECTOR VISOR ==================== */}
      {mobileSurface === 'motion' && (
        <>
          {/* Top Floating Bar */}
          <div className="absolute top-[max(0.625rem,env(safe-area-inset-top))] left-[max(0.625rem,env(safe-area-inset-left))] right-[max(0.625rem,env(safe-area-inset-right))] z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-1.5 bg-slate-950/80 border border-slate-700/80 rounded-2xl px-2 py-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => setMobileSurface('remote')}
                className="h-9 px-3 rounded-xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0033AA] border border-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Gamepad2 className="w-4 h-4" />
                Mando
              </button>

              <button
                type="button"
                onClick={voice.toggleEnabled}
                title='Di "Pausa" o "Salir del juego"'
                className={`h-9 px-2.5 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                  voice.enabled && voice.listening
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                    : voice.enabled
                      ? 'bg-amber-400 text-slate-950 border-amber-200'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {voice.enabled ? (
                  <Mic className="w-3.5 h-3.5" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {voice.enabled ? 'Voz ON' : 'Voz OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => sendRemoteCommand({ type: 'PAUSE_GAME' })}
                aria-label="Pausar juego"
                className="h-9 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Pausa</span>
              </button>

              <button
                type="button"
                onClick={() => setJoinedRoom(null)}
                className="h-9 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-bold text-amber-300 cursor-pointer"
              >
                {joinedRoom}
              </button>

              {wsConnected ? (
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-emerald-400 pr-1">
                  <Wifi className="w-3 h-3" />
                  {fps}fps
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 pr-1">
                  <WifiOff className="w-3 h-3" />
                </span>
              )}
            </div>

            <div className="pointer-events-auto flex items-center gap-1 bg-slate-950/80 border border-slate-700/80 rounded-2xl p-1 shadow-xl">
              <button
                type="button"
                onClick={() => handleSetPlayers(1)}
                className={`h-9 px-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                  camMode === 'p1'
                    ? 'bg-[#0055FF] text-white'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                1 Niño
              </button>
              <button
                type="button"
                onClick={() => handleSetPlayers(2)}
                className={`h-9 px-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                  camMode === 'dual'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                2 Niños
              </button>
              <button
                type="button"
                onClick={() => setCamMode('p2')}
                className={`h-9 px-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                  camMode === 'p2'
                    ? 'bg-[#F03A17] text-white'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                J2
              </button>

              <button
                type="button"
                onClick={handleRecalibrate}
                className="h-9 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Recalibrar</span>
              </button>
            </div>
          </div>

          {/* Countdown Banner on Mobile Visor */}
          {tvGameState?.status === 'COUNTDOWN' && (
            <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-20 bg-[#0044CC] border-[3px] border-[#FDE047] rounded-2xl px-5 py-2 shadow-2xl text-center">
              <div className="font-cartoon text-lg sm:text-2xl font-bold text-white">
                ¡PREPÁRATE! Empieza en {tvGameState.countdownSec ?? 3}...
              </div>
            </div>
          )}

          {/* Voice & Phone Stability hint bar */}
          {(isMenuOrHub || (voice.enabled && voice.isSupported)) &&
            tvGameState?.status !== 'COUNTDOWN' && (
              <div className="pointer-events-auto hidden sm:flex absolute top-15 left-3 z-20 flex-wrap items-center gap-2">
                {voice.enabled && voice.isSupported && (
                  <div className="pointer-events-none bg-slate-950/75 border border-slate-700/70 rounded-xl px-2.5 py-1 text-[11px] font-semibold text-slate-200 flex items-center gap-1.5">
                    <Mic className="w-3 h-3 text-emerald-400" />
                    <span>Di «Pausa», «Seguir jugando» o «Salir del juego»</span>
                  </div>
                )}

                {isMenuOrHub && (
                  stability.sensorStatus === 'needs-permission' ? (
                    <button
                      type="button"
                      onClick={() => void stability.requestSensorPermission()}
                      className="h-7 px-2.5 rounded-xl bg-amber-400 text-slate-950 text-[11px] font-extrabold cursor-pointer"
                    >
                      Activar sensor para puntero TV
                    </button>
                  ) : (
                    <div
                      className={`pointer-events-none rounded-xl px-2.5 py-1 text-[11px] font-bold border flex items-center gap-1.5 ${
                        stability.isFixedAndPrepared
                          ? 'bg-emerald-500/90 text-slate-950 border-emerald-200'
                          : 'bg-slate-950/80 text-amber-200 border-amber-400/50'
                      }`}
                    >
                      <Lock className="w-3 h-3" />
                      <span>
                        {stability.isFixedAndPrepared
                          ? 'Móvil fijado · Puntero TV activo'
                          : cameraReady && stability.isCurrentlyStill
                            ? `Fija el móvil ${stability.secondsRemaining}s para activar puntero`
                            : 'Móvil en uso · Puntero TV desactivado'}
                      </span>
                    </div>
                  )
                )}
              </div>
            )}

          {/* Portrait orientation prompt */}
          <div className="portrait:flex hidden landscape:hidden absolute top-16 left-1/2 -translate-x-1/2 z-20 bg-amber-400 text-slate-950 rounded-xl px-3 py-1 text-[11px] font-extrabold shadow-lg whitespace-nowrap">
            📱 Gira el móvil en horizontal
          </div>

          {/* Non-blocking camera & AI readiness indicator (never freezes mobile over TV gameplay) */}
          {!cameraReady && !cameraError && (
            <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center">
              <div className="bg-slate-950/85 border border-sky-400/50 rounded-2xl px-4 py-2 text-xs font-bold text-sky-100 shadow-xl">
                Iniciando cámara...
              </div>
            </div>
          )}

          {cameraReady && !aiReady && !cameraError && (
            <div className="pointer-events-none absolute inset-x-0 bottom-5 z-20 flex justify-center">
              <div className="bg-slate-950/85 border border-amber-400/60 rounded-2xl px-4 py-2 text-xs font-bold text-amber-200 shadow-xl">
                Activando detector corporal...
              </div>
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 z-30 bg-slate-950/95 flex flex-col items-center justify-center gap-3 p-4 text-center">
              <p className="text-sm font-bold text-rose-400">{cameraError}</p>
              <p className="text-xs text-slate-400">
                Asegúrate de dar permiso de cámara en tu navegador (requiere HTTPS).
              </p>
              <button
                type="button"
                onClick={() => setMobileSurface('remote')}
                className="h-11 px-5 rounded-2xl bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                Volver al Mando
              </button>
            </div>
          )}

          {/* Calibration Card */}
          {cameraReady && aiReady && !cameraError && !isAnyCalibrated && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(92vw,390px)]">
              <CalibrationGateOverlay
                cameraReady={cameraReady && aiReady}
                cameraError={cameraError}
                telemetry={telemetry}
                isDualMode={camMode === 'dual'}
                onSkip={
                  camMode === 'dual' &&
                  (telemetry?.calibrated || telemetry?.p2?.calibrated)
                    ? () => setDualCalSkipped(true)
                    : undefined
                }
                compact
              />
            </div>
          )}

          {/* Bottom Floating Live Action + Score HUD */}
          {cameraReady && isAnyCalibrated && (
            <div className="pointer-events-none absolute bottom-[max(0.625rem,env(safe-area-inset-bottom))] left-[max(0.625rem,env(safe-area-inset-left))] right-[max(0.625rem,env(safe-area-inset-right))] z-20 flex items-end justify-between gap-2">
              <div className="bg-slate-950/80 border border-slate-700/80 rounded-2xl px-3 py-1.5 shadow-xl max-w-[65%]">
                <div className="text-[10px] text-slate-300 font-semibold">
                  {camMode === 'dual'
                    ? '🔵 J1 (Izq) · 🔴 J2 (Der)'
                    : 'Movimiento detectado'}
                </div>
                {camMode === 'dual' ? (
                  <div className="font-display text-xs sm:text-sm font-extrabold text-white truncate flex items-center gap-2">
                    <span className="text-sky-300">
                      🔵{' '}
                      {telemetry && telemetry.primaryAction !== 'IDLE'
                        ? `${ACTION_META[telemetry.primaryAction].emoji} ${ACTION_META[telemetry.primaryAction].shortLabel}`
                        : 'Listo'}
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="text-rose-300">
                      🔴{' '}
                      {p2ActionMeta
                        ? `${p2ActionMeta.emoji} ${p2ActionMeta.shortLabel}`
                        : telemetry?.p2?.calibrated
                          ? 'Listo'
                          : '⏳'}
                    </span>
                  </div>
                ) : (
                  <div className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                    {currentActionMeta
                      ? `${currentActionMeta.emoji} ${currentActionMeta.label}`
                      : 'Listo · ¡Muévete frente a la cámara!'}
                  </div>
                )}
              </div>

              {tvGameState && tvGameState.game !== 'tournaments' && (
                <div className="bg-slate-950/80 border border-slate-700/80 rounded-2xl px-3 py-1.5 shadow-xl font-mono tabular-nums text-xs sm:text-sm font-extrabold text-amber-300 whitespace-nowrap">
                  {tvGameState.game === 'speed-run-3d'
                    ? `🔵 ${tvGameState.jumps} ⭐ · 🔴 ${tvGameState.jumpsP2 ?? 0} ⭐`
                    : tvGameState.game === 'huida-jurasica'
                      ? `🦕 🔵 ${tvGameState.jumps} 🥚 · 🔴 ${tvGameState.jumpsP2 ?? 0} 🥚`
                      : tvGameState.game === 'huida-jurasica-jungla'
                        ? `🌴 ${tvGameState.jumps} pts · ${tvGameState.remainingSec}s`
                        : tvGameState.game === 'ar-blocks'
                          ? `🧱 Ronda ${tvGameState.jumps} · ${tvGameState.remainingSec}s`
                          : tvGameState.game === 'pose-dojo-3d' ||
                              tvGameState.game === 'pose-dojo-2d'
                            ? `🥋 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                            : tvGameState.game === 'floor-is-lava-3d'
                              ? `🔥 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                              : tvGameState.game === 'fruit-saber' ||
                                  tvGameState.game === 'fruit-saber-libre'
                                ? `⚔️ 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                                : tvGameState.game === 'fruit-catcher' ||
                                    tvGameState.game === 'fruit-catcher-3d'
                                  ? `🍎 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                  : tvGameState.game === 'super-goalkeeper' ||
                                      tvGameState.game === 'super-goalkeeper-2d' ||
                                      tvGameState.game === 'super-goalkeeper-strikers'
                                    ? `⚽ 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                    : tvGameState.game === 'moko-basket'
                                      ? `🏀 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                      : tvGameState.game === 'moko-laberinto'
                                        ? `🧭 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                                        : tvGameState.game === 'topo-loco'
                                      ? `🔨 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                      : tvGameState.game === 'limpia-pantalla'
                                        ? `🟢 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                                        : tvGameState.game === 'dont-get-caught'
                                          ? `🪨 🔴 ${tvGameState.jumps} · 🔵 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                          : tvGameState.game === 'moko-dance' ||
                                              tvGameState.game === 'moko-disco'
                                            ? `🎵 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                            : tvGameState.game === 'moko-remo'
                                              ? `🛶 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                                              : tvGameState.game === 'espejo-loco'
                                                ? `🪞 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                                                : tvGameState.jumpsP2 !== undefined
                                              ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2} · ${tvGameState.remainingSec}s`
                                              : `🐒 ${tvGameState.jumps} · ${tvGameState.remainingSec}s`}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ==================== SURFACE 2: TOUCH-FIRST MOBILE LAUNCHER & REMOTE ==================== */}
      {mobileSurface === 'remote' && (
        isMenuOrHub ? (
          <div
            className="absolute inset-0 z-30 flex flex-col overflow-hidden"
            style={{
              background:
                'linear-gradient(180deg, #0EA5E9 0%, #2563EB 45%, #0033AA 100%)',
            }}
          >
            {/* Clean Touch Remote Top Header (zero overlapping floating pills, zero expand button) */}
            <header className="shrink-0 pt-[max(0.625rem,env(safe-area-inset-top))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 pb-2.5 bg-[#002880]/92 border-b-[3px] border-[#60A5FA] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onBack}
                  className="h-10 px-3 rounded-2xl bg-white/15 hover:bg-white/25 border-2 border-white/40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Salir</span>
                </button>

                <button
                  type="button"
                  onClick={() => setJoinedRoom(null)}
                  className="h-10 px-3 rounded-2xl bg-[#001E66] border-2 border-[#60A5FA] text-left cursor-pointer"
                >
                  <div className="text-[10px] font-bold text-sky-200 leading-none">
                    Sala {joinedRoom}
                  </div>
                  <div className="text-xs font-extrabold text-[#FDE047] leading-tight">
                    {presence?.tvConnected ? 'TV conectada' : 'Esperando TV'}
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={voice.toggleEnabled}
                  className={`h-10 px-2.5 sm:px-3 rounded-2xl border-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                    voice.enabled && voice.listening
                      ? 'bg-emerald-400 text-slate-950 border-white'
                      : voice.enabled
                        ? 'bg-amber-400 text-slate-950 border-white'
                        : 'bg-slate-800 text-slate-200 border-slate-500'
                  }`}
                >
                  {voice.enabled ? (
                    <Mic className="w-4 h-4" />
                  ) : (
                    <MicOff className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {voice.enabled ? 'Voz ON' : 'Voz OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={localMuted ? 'Activar sonido TV' : 'Silenciar TV'}
                  className="h-10 w-10 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-2 border-white text-[#0033AA] inline-flex items-center justify-center cursor-pointer"
                >
                  {localMuted ? (
                    <VolumeX className="w-5 h-5" />
                  ) : (
                    <Volume2 className="w-5 h-5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMobileSurface('motion')}
                  aria-label="Ver cámara de movimiento"
                  className="h-10 px-3 rounded-2xl bg-white text-[#0033AA] border-2 border-[#93C5FD] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Cámara</span>
                </button>
              </div>
            </header>

            {/* Quick Player Count + Hand Pointer Status Bar */}
            <div className="shrink-0 px-3 sm:px-5 py-2 bg-[#001F6B]/85 border-b border-[#60A5FA]/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSetPlayers(1)}
                  className={`h-9 px-3 rounded-xl font-cartoon text-xs font-bold border-2 inline-flex items-center gap-1.5 cursor-pointer ${
                    activePlayerCount === 1
                      ? 'bg-[#0055FF] text-white border-white shadow'
                      : 'bg-white/10 text-sky-100 border-white/25'
                  }`}
                >
                  <User className="w-3.5 h-3.5" />
                  1 Niño
                </button>
                <button
                  type="button"
                  onClick={() => handleSetPlayers(2)}
                  className={`h-9 px-3 rounded-xl font-cartoon text-xs font-bold border-2 inline-flex items-center gap-1.5 cursor-pointer ${
                    activePlayerCount === 2
                      ? 'bg-emerald-400 text-slate-950 border-white shadow'
                      : 'bg-white/10 text-sky-100 border-white/25'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  2 Niños
                </button>
              </div>

              <div className="flex items-center gap-2">
                {stability.sensorStatus === 'needs-permission' ? (
                  <button
                    type="button"
                    onClick={() => void stability.requestSensorPermission()}
                    className="h-8 px-3 rounded-xl bg-amber-400 text-slate-950 text-[11px] font-extrabold cursor-pointer"
                  >
                    Activar puntero TV por mano
                  </button>
                ) : (
                  <div
                    className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 ${
                      stability.isFixedAndPrepared
                        ? 'bg-emerald-400 text-slate-950 border-white'
                        : cameraReady && stability.isCurrentlyStill
                          ? 'bg-amber-400 text-slate-950 border-white'
                          : 'bg-slate-950/60 text-sky-100 border-white/25'
                    }`}
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>
                      {stability.isFixedAndPrepared
                        ? '✋ Levanta la mano en TV'
                        : cameraReady && stability.isCurrentlyStill
                          ? 'Preparando cámara...'
                          : 'Modo táctil directo'}
                    </span>
                  </div>
                )}

                {isTorneosHub && (
                  <button
                    type="button"
                    onClick={handleBackToMenuFromRemote}
                    className="h-8 px-3 rounded-xl bg-white text-[#0033AA] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Home className="w-3.5 h-3.5" />
                    Menú TV
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Chips */}
            <div className="shrink-0 px-3 sm:px-5 py-2.5 bg-[#002880]/60 border-b border-white/15 flex items-center gap-2 overflow-x-auto">
              {MOKO_CATEGORY_TABS.map((tab) => {
                const active = selectedCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSelectedCategory(tab.id)}
                    className={`shrink-0 h-10 px-4 rounded-2xl font-cartoon text-xs sm:text-sm font-bold border-2 transition-all cursor-pointer ${
                      active
                        ? 'bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0033AA] border-white shadow-[0_3px_0_#B45309]'
                        : 'bg-white/15 hover:bg-white/25 text-white border-white/30'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setSelectedCategory('torneos')}
                className={`shrink-0 h-10 px-4 rounded-2xl font-cartoon text-xs sm:text-sm font-bold border-2 inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  selectedCategory === 'torneos'
                    ? 'bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0033AA] border-white shadow-[0_3px_0_#B45309]'
                    : 'bg-white/15 hover:bg-white/25 text-white border-white/30'
                }`}
              >
                <Trophy className="w-4 h-4" />
                Copas y Torneos
              </button>
            </div>

            {/* Scrollable Games & Tournament Cups Grid */}
            <main className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-5">
              {(selectedCategory === 'todos' || selectedCategory === 'torneos') && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-cartoon text-base sm:text-lg font-bold text-[#FDE047] flex items-center gap-1.5">
                      <Trophy className="w-5 h-5" />
                      Copas Rápidas en TV
                    </h2>
                    {!isTorneosHub && (
                      <button
                        type="button"
                        onClick={() => handleLaunchGameFromRemote('tournaments')}
                        className="h-8 px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/35 text-white text-xs font-bold cursor-pointer"
                      >
                        Abrir Torneos en TV
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {MOKO_CUPS.map((cup) => (
                      <button
                        key={cup.id}
                        type="button"
                        onClick={() => handleStartCupFromRemote(cup)}
                        className={`text-left rounded-3xl p-4 bg-gradient-to-br ${cup.accentClass} border-[3px] border-white shadow-[0_6px_0_rgba(0,34,128,0.55)] active:translate-y-0.5 transition-transform cursor-pointer flex items-center justify-between gap-3`}
                      >
                        <div className="min-w-0">
                          <div className="font-cartoon text-lg font-extrabold text-white leading-tight">
                            {cup.title}
                          </div>
                          <div className="text-xs font-semibold text-white/90 mt-1 line-clamp-2">
                            {cup.subtitle}
                          </div>
                        </div>
                        <div className="w-11 h-11 rounded-2xl bg-white text-[#0033AA] flex items-center justify-center shrink-0 shadow">
                          <Play className="w-5 h-5 fill-[#0033AA] ml-0.5" />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {filteredCatalogGames.length > 0 && (
                <section className="space-y-2.5 pb-4">
                  <h2 className="font-cartoon text-base sm:text-lg font-bold text-white">
                    Toca un juego para abrirlo en la TV
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {filteredCatalogGames.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => handleLaunchGameFromRemote(entry.id)}
                        className="text-left bg-white rounded-3xl border-[3px] border-[#93C5FD] shadow-[0_6px_0_#002280] overflow-hidden hover:brightness-105 active:translate-y-0.5 transition-all cursor-pointer flex flex-col"
                      >
                        <div
                          className={`relative h-28 sm:h-32 w-full bg-gradient-to-br ${entry.accentGradient}`}
                        >
                          {entry.imageUrl ? (
                            <img
                              src={entry.imageUrl}
                              alt={entry.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white font-cartoon text-xl font-bold p-3 text-center">
                              {entry.shortTitle}
                            </div>
                          )}
                          <span
                            className={`absolute top-2 left-2 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border border-white/80 shadow ${entry.badgeColor}`}
                          >
                            {entry.categoryLabel}
                          </span>
                          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-slate-950/80 text-white text-[10px] font-bold">
                            {entry.playersText}
                          </span>
                        </div>

                        <div className="p-3.5 flex-1 flex items-center justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="font-cartoon text-base font-extrabold text-[#0033AA] leading-tight truncate">
                              {entry.shortTitle}
                            </div>
                            <p className="text-[11px] font-semibold text-slate-600 mt-0.5 line-clamp-2">
                              {entry.subtitle}
                            </p>
                          </div>
                          <div className="w-10 h-10 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 text-white border-2 border-white shadow-[0_3px_0_#15803D] flex items-center justify-center shrink-0">
                            <Play className="w-4 h-4 fill-white ml-0.5" />
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </main>
          </div>
        ) : (
          <div
            className="absolute inset-0 z-30 flex flex-col overflow-hidden"
            style={{
              background:
                'linear-gradient(180deg, #0EA5E9 0%, #2563EB 45%, #0033AA 100%)',
            }}
          >
            {/* Active Game Remote Header Bar */}
            <header className="shrink-0 pt-[max(0.625rem,env(safe-area-inset-top))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 pb-2.5 bg-[#002880]/90 border-b-[3px] border-[#60A5FA] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onBack}
                  className="h-11 px-3 rounded-2xl bg-white/15 hover:bg-white/25 border-2 border-white/40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Desconectar</span>
                </button>

                <button
                  type="button"
                  onClick={() => setJoinedRoom(null)}
                  className="h-11 px-3 rounded-2xl bg-[#001E66] border-2 border-[#60A5FA] text-left cursor-pointer"
                >
                  <div className="text-[10px] font-bold text-sky-200 leading-none">
                    Sala {joinedRoom}
                  </div>
                  <div className="text-xs font-extrabold text-[#FDE047] leading-tight">
                    {presence?.tvConnected ? 'TV conectada' : 'Esperando TV'}
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={voice.toggleEnabled}
                  title='Di "Pausa" o "Salir del juego"'
                  className={`h-11 px-3 rounded-2xl border-2 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                    voice.enabled && voice.listening
                      ? 'bg-emerald-400 text-slate-950 border-white'
                      : voice.enabled
                        ? 'bg-amber-400 text-slate-950 border-white'
                        : 'bg-slate-800 text-slate-200 border-slate-500'
                  }`}
                >
                  {voice.enabled ? (
                    <Mic className="w-4 h-4" />
                  ) : (
                    <MicOff className="w-4 h-4" />
                  )}
                  <span>{voice.enabled ? 'Voz ON' : 'Voz OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={localMuted ? 'Activar sonido TV' : 'Silenciar TV'}
                  className="h-11 w-11 rounded-2xl bg-gradient-to-b from-[#FDE047] to-[#F59E0B] border-2 border-white text-[#0033AA] inline-flex items-center justify-center cursor-pointer"
                >
                  {localMuted ? (
                    <VolumeX className="w-5 h-5" />
                  ) : (
                    <Volume2 className="w-5 h-5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setMobileSurface('motion')}
                  className="h-11 px-3 rounded-2xl bg-white text-[#0033AA] border-2 border-[#93C5FD] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">Ver Cámara</span>
                </button>
              </div>
            </header>

            {/* Voice Status / Error Strip */}
            {(voice.error || (voice.enabled && voice.isSupported)) && (
              <div className="shrink-0 px-3 sm:px-5 py-1.5 bg-[#001F6B] border-b border-[#60A5FA]/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                {voice.error ? (
                  <span className="text-rose-300 font-bold">{voice.error}</span>
                ) : (
                  <span className="text-sky-100 font-semibold flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>
                      Comandos de voz: <strong>«Pausa»</strong> ·{' '}
                      <strong>«Seguir jugando»</strong> ·{' '}
                      <strong>«Salir del juego»</strong>
                    </span>
                  </span>
                )}
                <span className="text-[11px] font-bold text-amber-200">
                  {cameraReady && isAnyCalibrated
                    ? 'Cámara calibrada ✅'
                    : cameraReady
                      ? 'Cámara lista'
                      : 'Iniciando cámara...'}
                </span>
              </div>
            )}

            {/* Focused Active Game Mode & Countdown Launcher */}
            <main className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="max-w-3xl mx-auto space-y-4 pb-4">
                <div className="bg-white border-[4px] border-[#0044CC] rounded-[28px] overflow-hidden shadow-[0_10px_0_#002280] text-slate-900">
                  {/* Top Selected Game Banner */}
                  <div className="grid grid-cols-1 sm:grid-cols-[220px_1fr] bg-sky-50 border-b-2 border-[#93C5FD]">
                    <div
                      className={`relative aspect-video sm:aspect-auto bg-gradient-to-br ${
                        activeGameEntry?.accentGradient ?? 'from-sky-500 to-blue-700'
                      }`}
                    >
                      {activeGameEntry?.imageUrl ? (
                        <img
                          src={activeGameEntry.imageUrl}
                          alt={activeGameEntry.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white font-cartoon text-lg font-bold p-4 text-center">
                          {activeGameEntry?.shortTitle ?? tvGameState.game}
                        </div>
                      )}
                    </div>

                    <div className="p-4 flex flex-col justify-center gap-1.5">
                      <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#0055FF]">
                        {tvGameState.paused
                          ? 'Juego en Pausa en TV'
                          : tvGameState.status === 'FINISHED'
                            ? 'Partida finalizada en TV'
                            : 'Listo en TV · Configura y empieza'}
                      </span>
                      <h2 className="font-cartoon text-2xl sm:text-3xl font-bold text-[#0033AA] leading-tight">
                        {activeGameEntry?.title ?? tvGameState.game}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600">
                        {activeGameEntry?.subtitle ??
                          'Cuando pulses Empezar comenzará la cuenta atrás y el móvil activará el detector de movimiento.'}
                      </p>
                    </div>
                  </div>

                  {/* Controls Body */}
                  <div className="p-4 sm:p-5 space-y-4">
                    {tvGameState.paused ? (
                      /* PAUSE STATE REMOTE CONTROLS */
                      <div className="space-y-3">
                        <button
                          type="button"
                          onClick={() => sendRemoteCommand({ type: 'RESUME_GAME' })}
                          className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 text-white font-cartoon text-xl font-bold border-[3px] border-white shadow-[0_6px_0_#15803D] inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Play className="w-6 h-6 fill-white" />
                          Continuar y activar cámara
                        </button>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => sendRemoteCommand({ type: 'RESTART_GAME' })}
                            className="h-12 rounded-2xl bg-sky-100 hover:bg-sky-200 text-[#0044CC] font-cartoon text-base font-bold border-2 border-[#93C5FD] inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <RotateCcw className="w-5 h-5" />
                            Reiniciar partida
                          </button>

                          <button
                            type="button"
                            onClick={handleBackToMenuFromRemote}
                            className="h-12 rounded-2xl bg-rose-100 hover:bg-rose-200 text-rose-800 font-cartoon text-base font-bold border-2 border-rose-300 inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Home className="w-5 h-5" />
                            Salir al menú
                          </button>
                        </div>
                      </div>
                    ) : tvGameState.status === 'FINISHED' ? (
                      <MokoPlayAgainModal
                        compact
                        scoreLabel={
                          isGoalkeeperGame(tvGameState.game) ? 'Paradas' : 'Puntuación'
                        }
                        scoreText={
                          tvGameState.playerCount === 2 &&
                          tvGameState.jumpsP2 !== undefined
                            ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2}`
                            : String(tvGameState.jumps)
                        }
                        rightLabel="Récord"
                        rightValue={String(
                          Math.max(
                            loadMokoProgress().records[tvGameState.game]?.bestScore ?? 0,
                            tvGameState.bestScore ?? 0,
                            tvGameState.jumps +
                              (tvGameState.playerCount === 2
                                ? (tvGameState.jumpsP2 ?? 0)
                                : 0),
                          ),
                        )}
                        onYes={handlePlayAgainFromRemote}
                        onNo={handleBackToMenuFromRemote}
                      />
                    ) : (
                      /* PRE-START MODE SELECTOR & LAUNCHER */
                      <>
                        {/* Variant Selector Chips */}
                        {variantSiblings.length > 1 && (
                          <div className="space-y-1.5">
                            <div className="text-xs font-extrabold uppercase text-slate-500">
                              Modo de juego
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {variantSiblings.map((variant) => {
                                const selected = variant.id === tvGameState.game;
                                return (
                                  <button
                                    key={variant.id}
                                    type="button"
                                    onClick={() => handleLaunchGameFromRemote(variant.id)}
                                    className={`h-11 px-3.5 rounded-2xl font-cartoon text-sm font-bold border-2 transition-all cursor-pointer ${
                                      selected
                                        ? 'bg-[#0055FF] text-white border-[#0033AA] shadow'
                                        : 'bg-sky-50 hover:bg-sky-100 text-[#0044CC] border-[#93C5FD]'
                                    }`}
                                  >
                                    {variant.shortTitle}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Player Count + Levels Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <div className="text-xs font-extrabold uppercase text-slate-500">
                              Jugadores
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleSetPlayers(1)}
                                className={`h-12 rounded-2xl font-cartoon text-sm font-bold border-2 cursor-pointer ${
                                  activePlayerCount === 1
                                    ? 'bg-[#0055FF] text-white border-[#0033AA]'
                                    : 'bg-sky-50 text-[#0044CC] border-[#93C5FD]'
                                }`}
                              >
                                1 Niño
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetPlayers(2)}
                                className={`h-12 rounded-2xl font-cartoon text-sm font-bold border-2 cursor-pointer ${
                                  activePlayerCount === 2
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-700'
                                    : 'bg-sky-50 text-[#0044CC] border-[#93C5FD]'
                                }`}
                              >
                                2 Niños
                              </button>
                            </div>
                          </div>

                          {supportsLevels && (
                            <div className="space-y-1.5">
                              <div className="text-xs font-extrabold uppercase text-slate-500">
                                Nivel / Dificultad
                              </div>
                              <div className="grid grid-cols-3 gap-2">
                                {levelLabels.map((lbl, idx) => {
                                  const lvlNum = idx + 1;
                                  const selected = currentLevel === lvlNum;
                                  return (
                                    <button
                                      key={lbl}
                                      type="button"
                                      onClick={() =>
                                        sendRemoteCommand({
                                          type: 'SET_LEVEL',
                                          level: lvlNum,
                                        })
                                      }
                                      className={`h-12 px-2 rounded-2xl font-cartoon text-xs sm:text-sm font-bold border-2 cursor-pointer ${
                                        selected
                                          ? 'bg-gradient-to-b from-[#FDE047] to-[#F59E0B] text-[#0033AA] border-[#B45309]'
                                          : 'bg-sky-50 text-[#0044CC] border-[#93C5FD]'
                                      }`}
                                    >
                                      {lbl}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Calibration Readiness Mini-Box */}
                        <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-[#0033AA]">
                            <CheckCircle2
                              className={`w-4 h-4 ${
                                cameraReady && isAnyCalibrated
                                  ? 'text-emerald-600'
                                  : 'text-amber-500'
                              }`}
                            />
                            <span>
                              {cameraReady && isAnyCalibrated
                                ? 'Cámara calibrada · ¡Listo para jugar!'
                                : cameraReady
                                  ? 'Coloca el móvil en horizontal frente al jugador'
                                  : 'Activando detector de movimiento...'}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={handleRecalibrate}
                            className="h-9 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Recalibrar
                          </button>
                        </div>

                        {/* Primary CTA: Launch Countdown -> Auto Switches to Motion Visor */}
                        {tvGameState.game !== 'youtube-runner' ? (
                          <button
                            type="button"
                            onClick={() => sendRemoteCommand({ type: 'START_GAME' })}
                            className="w-full h-16 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 active:translate-y-0.5 text-white font-cartoon text-2xl font-bold border-[3px] border-white shadow-[0_7px_0_#15803D] inline-flex items-center justify-center gap-2.5 cursor-pointer"
                          >
                            <Play className="w-7 h-7 fill-white" />
                            ¡EMPEZAR!
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setMobileSurface('motion')}
                            className="w-full h-14 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 text-white font-cartoon text-xl font-bold border-[3px] border-white shadow-[0_6px_0_#15803D] inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Camera className="w-6 h-6" />
                            Activar Detector de Movimiento
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={handleBackToMenuFromRemote}
                        className="w-full h-12 rounded-2xl bg-slate-100 hover:bg-slate-200 text-[#0044CC] font-cartoon text-base font-bold border-2 border-slate-300 inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Home className="w-5 h-5" />
                        Elegir otro juego (Volver al menú)
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </main>
        </div>
        )
      )}
    </div>
  );
}
