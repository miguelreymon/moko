import {
  Suspense,
  lazy,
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
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import {
  MOKO_GAME_BY_ID,
  MOKO_GAMES_CATALOG,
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
  type MokoMenuModalId,
  type RemoteCommand,
  type RoomPresence,
  type TelemetryPacket,
  type TorneosCategoryId,
  type TorneosModalId,
  type UiSyncState,
} from '../types/game';
import { RoomWebSocketClient } from '../utils/wsClient';
import { CalibrationGateOverlay } from './CalibrationGateOverlay';
import { MokoPlayAgainModal } from './MokoPlayAgainModal';

import type { TournamentCup } from './TorneosHubGame';

const MokoTvMenu = lazy(() =>
  import('./mokoMenu/MokoTvMenu').then((m) => ({ default: m.MokoTvMenu })),
);
const TorneosHubGame = lazy(() =>
  import('./TorneosHubGame').then((m) => ({ default: m.TorneosHubGame })),
);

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
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);
  const [localMuted, setLocalMuted] = useState(false);
  const [isMobileFullscreen, setIsMobileFullscreen] = useState(false);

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

  const sendRemoteCommand = useCallback((command: RemoteCommand) => {
    wsClientRef.current?.sendRemoteCommand(command);
  }, []);

  const sendUiSync = useCallback(
    (patch: Partial<UiSyncState>) => {
      sendRemoteCommand({ type: 'SYNC_UI', uiSync: patch });
      setTvGameState((prev) =>
        prev
          ? {
              ...prev,
              uiSync: { ...prev.uiSync, ...patch },
            }
          : prev,
      );
    },
    [sendRemoteCommand],
  );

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
    holdMs: 3000,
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

  useEffect(() => {
    const onFsChange = () => {
      setIsMobileFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const enterImmersiveFullscreen = useCallback(async () => {
    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          try {
            await el.requestFullscreen({ navigationUI: 'hide' });
          } catch {
            await el.requestFullscreen();
          }
        } else if (el.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
        }
      }
      const orientation = screen.orientation as
        | { lock?: (mode: string) => Promise<void> }
        | undefined;
      orientation?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Ignore fullscreen denial on restricted mobile browsers (e.g. iOS Safari)
    }
  }, []);

  const toggleMobileFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await enterImmersiveFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted mobile browsers (e.g. iOS Safari)
    }
  }, [enterImmersiveFullscreen]);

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
      minSendIntervalMs: 42,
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
    void enterImmersiveFullscreen();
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
    <div
      onPointerDownCapture={() => {
        if (!document.fullscreenElement) {
          void enterImmersiveFullscreen();
        }
      }}
      className="fixed inset-0 z-40 w-screen h-dvh bg-black text-slate-50 overflow-hidden select-none"
    >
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
          <div className="absolute top-2.5 inset-x-2.5 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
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
            <div className="pointer-events-none absolute bottom-2.5 inset-x-2.5 z-20 flex items-end justify-between gap-2">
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
                                    : tvGameState.game === 'topo-loco'
                                      ? `🔨 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                      : tvGameState.game === 'limpia-pantalla'
                                        ? `🟢 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                                        : tvGameState.game === 'dont-get-caught'
                                          ? `🪨 🔴 ${tvGameState.jumps} · 🔵 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                          : tvGameState.game === 'moko-dance' ||
                                              tvGameState.game === 'moko-disco'
                                            ? `🎵 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                            : tvGameState.jumpsP2 !== undefined
                                              ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2} · ${tvGameState.remainingSec}s`
                                              : `🐒 ${tvGameState.jumps} · ${tvGameState.remainingSec}s`}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ==================== SURFACE 2: EXACT TV MENU MIRROR & GAME LAUNCHER ==================== */}
      {mobileSurface === 'remote' && (
        isMenuOrHub ? (
          <div className="absolute inset-0 z-30 bg-[#061529] overflow-hidden">
            {/* Compact Top-Right Status Pill (sits in open sky, preserves menu layout) */}
            <div className="fixed top-2 right-2 z-[60] flex items-center gap-1.5">
              {stability.sensorStatus === 'needs-permission' ? (
                <button
                  type="button"
                  onClick={() => void stability.requestSensorPermission()}
                  className="h-9 px-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 border border-white text-[11px] font-extrabold shadow-lg cursor-pointer"
                >
                  Activar sensor puntero
                </button>
              ) : (
                <div
                  title="El puntero de mano en la TV solo se activa cuando el móvil está preparado y quieto durante 3 segundos"
                  className={`h-9 px-2.5 rounded-full border text-[11px] font-extrabold inline-flex items-center gap-1 shadow-lg ${
                    stability.isFixedAndPrepared
                      ? 'bg-emerald-500 text-slate-950 border-white'
                      : cameraReady && stability.isCurrentlyStill
                        ? 'bg-amber-400 text-slate-950 border-white'
                        : 'bg-slate-950/85 text-slate-200 border-white/30'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span className="whitespace-nowrap">
                    {stability.isFixedAndPrepared
                      ? 'Puntero TV ON'
                      : cameraReady && stability.isCurrentlyStill
                        ? `Fija ${stability.secondsRemaining}s...`
                        : 'En mano · Puntero OFF'}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={voice.toggleEnabled}
                title='Di "Pausa" o "Salir del juego"'
                className={`h-9 px-2.5 rounded-full border text-[11px] font-extrabold inline-flex items-center gap-1 shadow-lg cursor-pointer ${
                  voice.enabled && voice.listening
                    ? 'bg-emerald-400 text-slate-950 border-white'
                    : voice.enabled
                      ? 'bg-amber-400 text-slate-950 border-white'
                      : 'bg-slate-950/85 text-slate-200 border-white/30'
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

              {!isMobileFullscreen && (
                <button
                  type="button"
                  onClick={() => void enterImmersiveFullscreen()}
                  aria-label="Pantalla completa"
                  title="Pantalla completa"
                  className="h-9 px-2.5 rounded-full bg-slate-950/85 text-amber-300 border border-white/35 text-[11px] font-extrabold inline-flex items-center gap-1 shadow-lg cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setMobileSurface('motion')}
                aria-label="Ver cámara de movimiento"
                className="h-9 px-2.5 rounded-full bg-white text-[#0033AA] border border-[#93C5FD] text-[11px] font-extrabold inline-flex items-center gap-1 shadow-lg cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cámara</span>
              </button>
            </div>

            <Suspense fallback={null}>
              {isTorneosHub ? (
                <TorneosHubGame
                  disableHandCursor
                  externalCategory={tvGameState?.uiSync?.hubCategory}
                  onCategoryChange={(hubCategory: TorneosCategoryId) =>
                    sendUiSync({ hubCategory })
                  }
                  externalModal={tvGameState?.uiSync?.hubModal}
                  onModalChange={(hubModal: TorneosModalId) =>
                    sendUiSync({ hubModal })
                  }
                  externalFocusedIdx={tvGameState?.uiSync?.hubFocusedIdx}
                  onFocusedIdxChange={(hubFocusedIdx: number) =>
                    sendUiSync({ hubFocusedIdx })
                  }
                  onLaunchGame={handleLaunchGameFromRemote}
                  onStartCup={handleStartCupFromRemote}
                  onBackToMenu={handleBackToMenuFromRemote}
                />
              ) : (
                <MokoTvMenu
                  mirrorMode
                  disableHandCursor
                  externalModal={tvGameState?.uiSync?.menuModal}
                  onModalChange={(menuModal: MokoMenuModalId) =>
                    sendUiSync({ menuModal })
                  }
                  externalFocusedIdx={tvGameState?.uiSync?.menuFocusedIdx}
                  onFocusedIdxChange={(menuFocusedIdx: number) =>
                    sendUiSync({ menuFocusedIdx })
                  }
                  roomCode={joinedRoom}
                  transport={transport}
                  presence={{
                    roomCode: joinedRoom,
                    tvConnected: Boolean(presence?.tvConnected),
                    mobileConnected: true,
                  }}
                  qrDataUrl=""
                  mobileJoinUrl=""
                  playerCount={activePlayerCount}
                  muted={localMuted}
                  isFullscreen={isMobileFullscreen}
                  onPlayerCountChange={handleSetPlayers}
                  onToggleMute={handleToggleMute}
                  onToggleFullscreen={() => void toggleMobileFullscreen()}
                  onRecalibrateMobile={handleRecalibrate}
                  onLaunchGame={handleLaunchGameFromRemote}
                  onBackHome={onBack}
                />
              )}
            </Suspense>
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
            <header className="shrink-0 px-3 sm:px-5 py-2.5 bg-[#002880]/90 border-b-[3px] border-[#60A5FA] flex flex-wrap items-center justify-between gap-2">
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
            <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-4">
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
                      isGoalkeeperGame(tvGameState.game) ? (
                        <MokoPlayAgainModal
                          compact
                          scoreLabel="Paradas"
                          scoreText={
                            tvGameState.playerCount === 2 &&
                            tvGameState.jumpsP2 !== undefined
                              ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2}`
                              : String(tvGameState.jumps)
                          }
                          rightLabel="Récord"
                          rightValue={String(
                            tvGameState.bestScore ??
                              tvGameState.jumps +
                                (tvGameState.playerCount === 2
                                  ? (tvGameState.jumpsP2 ?? 0)
                                  : 0),
                          )}
                          onYes={handlePlayAgainFromRemote}
                          onNo={handleBackToMenuFromRemote}
                        />
                      ) : (
                        /* UNIVERSAL PLAY AGAIN PROMPT */
                        <div className="space-y-4 text-center py-2">
                          <div className="bg-sky-50 border-2 border-[#93C5FD] rounded-2xl p-4 space-y-1.5">
                            <div className="font-cartoon text-2xl sm:text-3xl font-bold text-[#0033AA]">
                              ¿Quieres jugar otra vez?
                            </div>
                            <p className="text-xs sm:text-sm font-semibold text-slate-600">
                              Di <strong>«Sí»</strong> para empezar de nuevo o{' '}
                              <strong>«No»</strong> para volver al menú. Si no contestas, el aviso esperará aquí.
                            </p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                              type="button"
                              onClick={handlePlayAgainFromRemote}
                              className="h-16 rounded-2xl bg-gradient-to-b from-lime-400 to-green-600 hover:brightness-105 active:translate-y-0.5 text-white font-cartoon text-2xl font-bold border-[3px] border-white shadow-[0_6px_0_#15803D] inline-flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <Play className="w-6 h-6 fill-white" />
                              Sí, jugar otra vez
                            </button>

                            <button
                              type="button"
                              onClick={handleBackToMenuFromRemote}
                              className="h-16 rounded-2xl bg-rose-100 hover:bg-rose-200 text-rose-800 font-cartoon text-xl font-bold border-[3px] border-rose-300 shadow-[0_6px_0_#FDA4AF] inline-flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <Home className="w-6 h-6" />
                              No, volver al menú
                            </button>
                          </div>
                        </div>
                      )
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
