import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import { PRESET_VIDEOS } from '../data/presets';
import { useCueSyncEngine } from '../hooks/useCueSyncEngine';
import {
  startPoseTrackingSession,
  type PoseSessionController,
} from '../motion/poseTracker';
import {
  ACTION_META,
  type AnalyzeYouTubeResponse,
  type GameId,
  type GameStateSnapshot,
  type MotionAction,
  type TelemetryPacket,
  type VideoCue,
} from '../types/game';
import {
  buildSingleUrl,
  cleanNavigateTo,
  getStoredMuted,
  getStoredPlayerCount,
  registerMemoryCleanup,
  saveStoredMuted,
  saveStoredPlayerCount,
} from '../utils/memoryCleanup';
import { loadMokoProgress, recordMokoGameResult } from '../utils/mokoProgress';
import { remoteCommandBus } from '../utils/remoteCommandBus';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { useRealLoadProgress } from '../utils/loadingProgress';
import { loadSavedCues, saveCuesToStorage, type YTPlayerInstance } from '../utils/youtube';
import { CalibrationGateOverlay } from './CalibrationGateOverlay';
import { MokoLoadingScreen, MountReadyBeacon } from './MokoLoadingScreen';
import { MokoPlayAgainModal, preloadMokoVictoryArt } from './MokoPlayAgainModal';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const SpeedRun3DGame = lazyWithRetry(() =>
  import('./SpeedRun3DGame').then((m) => ({ default: m.SpeedRun3DGame })),
);
const CitySpeedRun3DGame = lazyWithRetry(() =>
  import('./CitySpeedRun3DGame').then((m) => ({ default: m.CitySpeedRun3DGame })),
);
const WildWestRun3DGame = lazyWithRetry(() =>
  import('./WildWestRun3DGame').then((m) => ({ default: m.WildWestRun3DGame })),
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
const PauseChallengeOverlay = lazyWithRetry(() =>
  import('./PauseChallengeOverlay').then((m) => ({ default: m.PauseChallengeOverlay })),
);
const QuickCueEditor = lazyWithRetry(() =>
  import('./QuickCueEditor').then((m) => ({ default: m.QuickCueEditor })),
);
const VideoLoaderBar = lazyWithRetry(() =>
  import('./VideoLoaderBar').then((m) => ({ default: m.VideoLoaderBar })),
);
const YouTubePlayerBox = lazyWithRetry(() =>
  import('./YouTubePlayerBox').then((m) => ({ default: m.YouTubePlayerBox })),
);

interface SingleScreenModeProps {
  initialGame?: GameId;
  initialPlayers?: 1 | 2;
  initialMuted?: boolean;
  onBack: () => void;
}

export function SingleScreenMode({
  initialGame = 'speed-run-3d',
  initialPlayers,
  initialMuted,
  onBack,
}: SingleScreenModeProps) {
  const activeGame: GameId = initialGame;
  const [playerCount, setPlayerCountState] = useState<1 | 2>(
    () => initialPlayers ?? getStoredPlayerCount(),
  );

  // Start directly in edge-to-edge fullscreen gameplay without requiring a manual expand button
  const [isFullscreenPlay, setIsFullscreenPlay] = useState<boolean>(true);
  const [showMiniCam, setShowMiniCam] = useState(true);
  const [calibrationSkipped, setCalibrationSkipped] = useState(false);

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
  const [showEditor, setShowEditor] = useState(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseCtrlRef = useRef<PoseSessionController | null>(null);
  const wasCalibratedRef = useRef(false);
  const lastUiPushMsRef = useRef(0);
  const lastUiActionRef = useRef<string>('IDLE');

  const [gameInstanceKey, setGameInstanceKey] = useState(0);
  const [finishedSnapshot, setFinishedSnapshot] = useState<GameStateSnapshot | null>(null);
  const autoStartOnRemountRef = useRef(false);
  const recordedFinishKeyRef = useRef('');

  const [stageChunkLoaded, setStageChunkLoaded] = useState(false);
  const [stageSceneReady, setStageSceneReady] = useState(false);
  useEffect(() => {
    setStageChunkLoaded(false);
    setStageSceneReady(false);
    setFinishedSnapshot(null);
  }, [activeGame]);
  useEffect(() => {
    preloadMokoVictoryArt();
  }, []);
  const markStageChunkLoaded = useCallback(() => setStageChunkLoaded(true), []);
  const markStageSceneReady = useCallback(() => {
    setStageSceneReady(true);
    if (autoStartOnRemountRef.current) {
      autoStartOnRemountRef.current = false;
      window.setTimeout(() => {
        remoteCommandBus.publish({ type: 'START_GAME' });
      }, 90);
    }
  }, []);
  const stageLoad = useRealLoadProgress({
    isChunkLoaded: stageChunkLoaded,
    isSceneReady: stageSceneReady,
    resetKey: activeGame,
    inheritBoot: true,
  });

  const handleGameStateChange = useCallback((snapshot: GameStateSnapshot) => {
    if (snapshot.status === 'FINISHED') {
      setFinishedSnapshot(snapshot);
      const key = `${snapshot.game}-${snapshot.jumps}-${snapshot.jumpsP2 ?? 0}-${snapshot.durationSec}`;
      if (recordedFinishKeyRef.current !== key) {
        recordedFinishKeyRef.current = key;
        if (
          snapshot.game === 'speed-run-3d' ||
          snapshot.game === 'speed-run-ciudad' ||
          snapshot.game === 'wild-west-run-3d' ||
          snapshot.game === 'floor-is-lava-3d' ||
          snapshot.game === 'monky-jump' ||
          snapshot.game === 'jump-contest' ||
          snapshot.game === 'cartoon-jump'
        ) {
          recordMokoGameResult({
            game: snapshot.game,
            score: Math.max(snapshot.jumps, snapshot.jumpsP2 ?? 0),
            playerCount: snapshot.playerCount ?? 1,
          });
        }
      }
    } else {
      setFinishedSnapshot((cur) => (cur ? null : cur));
      if (snapshot.status === 'PLAYING') {
        recordedFinishKeyRef.current = '';
      }
    }
  }, []);

  useEffect(() => {
    soundFx.setMuted(muted);
  }, [muted]);

  const setPlayerCount = useCallback((count: 1 | 2) => {
    saveStoredPlayerCount(count);
    setPlayerCountState(count);
  }, []);

  const switchGameClean = useCallback(
    (nextGame: GameId) => {
      cleanNavigateTo(
        buildSingleUrl({
          game: nextGame,
          playerCount,
          muted,
        }),
      );
    },
    [muted, playerCount],
  );

  const sync = useCueSyncEngine({
    playerRef,
    cues,
    telemetry: null,
    isPlaying: activeGame === 'youtube-runner' && isPlaying,
  });

  const maxPoses: 1 | 2 =
    (activeGame === 'fruit-catcher' ||
      activeGame === 'fruit-catcher-3d' ||
      activeGame === 'fruit-saber' ||
      activeGame === 'fruit-saber-libre' ||
      activeGame === 'super-goalkeeper' ||
      activeGame === 'super-goalkeeper-2d' ||
      activeGame === 'super-goalkeeper-strikers' ||
      activeGame === 'moko-basket' ||
      activeGame === 'moko-laberinto' ||
      activeGame === 'topo-loco' ||
      activeGame === 'limpia-pantalla' ||
      activeGame === 'dont-get-caught' ||
      activeGame === 'moko-dance' ||
      activeGame === 'moko-disco' ||
      activeGame === 'moko-remo' ||
      activeGame === 'espejo-loco' ||
      activeGame === 'monky-jump' ||
      activeGame === 'floor-is-lava-3d' ||
      activeGame === 'jump-contest' ||
      activeGame === 'pose-dojo-3d' ||
      activeGame === 'pose-dojo-2d' ||
      activeGame === 'ar-blocks' ||
      activeGame === 'speed-run-3d' ||
      activeGame === 'speed-run-ciudad' ||
      activeGame === 'wild-west-run-3d' ||
      activeGame === 'huida-jurasica' ||
      activeGame === 'huida-jurasica-jungla') &&
    playerCount === 2
      ? 2
      : 1;

  useEffect(() => {
    if (!videoRef.current) return;
    let cancelled = false;
    setCameraReady(false);
    setCameraError(null);
    wasCalibratedRef.current = false;

    startPoseTrackingSession({
      videoEl: videoRef.current,
      canvasEl: canvasRef.current,
      maxPoses,
      onReady: () => {
        if (!cancelled) setCameraReady(true);
      },
      onFps: (val) => {
        if (!cancelled) setFps(val);
      },
      onError: (msg) => {
        if (!cancelled) setCameraError(msg);
      },
      onTelemetry: (packet) => {
        if (cancelled) return;
        liveTelemetryBus.publishTelemetry(packet);

        const isCalDone =
          maxPoses === 2
            ? Boolean(packet.calibrated && packet.p2?.calibrated)
            : Boolean(packet.calibrated);
        const calChanged = isCalDone !== wasCalibratedRef.current;
        if (isCalDone && !wasCalibratedRef.current) {
          wasCalibratedRef.current = true;
          soundFx.playResumeSuccess();
        } else if (!isCalDone) {
          wasCalibratedRef.current = false;
        }

        const now = performance.now();
        const actionKey = `${packet.primaryAction}:${packet.p2?.primaryAction ?? ''}:${packet.calibrated ? 1 : 0}:${packet.p2?.calibrated ? 1 : 0}`;
        const actionChanged = actionKey !== lastUiActionRef.current;
        if (
          calChanged ||
          (!isCalDone && now - lastUiPushMsRef.current >= 140) ||
          (isCalDone && actionChanged)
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
      }
    });

    const unregister = registerMemoryCleanup(() => {
      poseCtrlRef.current?.stop();
      poseCtrlRef.current = null;
      soundFx.close();
    });

    return () => {
      cancelled = true;
      unregister();
      poseCtrlRef.current?.stop();
      poseCtrlRef.current = null;
      liveTelemetryBus.clear();
    };
  }, [maxPoses]);

  useEffect(() => {
    if (!isFullscreenPlay) return;
    let requested = false;
    const enterFsOnce = () => {
      if (requested) return;
      requested = true;
      if (document.fullscreenElement) return;
      const target = stageContainerRef.current ?? document.documentElement;
      target.requestFullscreen?.().catch(() => {});
    };
    window.addEventListener('pointerdown', enterFsOnce, { passive: true, once: true });
    window.addEventListener('keydown', enterFsOnce, { once: true });
    return () => {
      window.removeEventListener('pointerdown', enterFsOnce);
      window.removeEventListener('keydown', enterFsOnce);
    };
  }, [isFullscreenPlay]);

  const toggleFullscreenPlay = async () => {
    const next = !isFullscreenPlay;
    setIsFullscreenPlay(next);
    try {
      if (next && stageContainerRef.current?.requestFullscreen) {
        await stageContainerRef.current.requestFullscreen();
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // iOS Safari & restricted webviews use CSS fixed inset-0 fullscreen seamlessly
    }
  };

  const handleRecalibrate = () => {
    wasCalibratedRef.current = false;
    setCalibrationSkipped(false);
    poseCtrlRef.current?.recalibrate();
  };

  const toggleMute = () => {
    const next = !muted;
    saveStoredMuted(next);
    setMuted(next);
    soundFx.setMuted(next);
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

  const activeMeta =
    telemetry && telemetry.primaryAction !== 'IDLE'
      ? ACTION_META[telemetry.primaryAction]
      : null;

  const showCalibrationGate =
    !calibrationSkipped &&
    (playerCount === 2
      ? !(telemetry?.calibrated && telemetry?.p2?.calibrated)
      : !telemetry?.calibrated);

  return (
    <div
      ref={stageContainerRef}
      className={
        isFullscreenPlay
          ? 'fixed inset-0 z-40 bg-slate-950 text-slate-50 flex flex-col overflow-hidden'
          : 'min-h-screen bg-slate-950 text-slate-50 flex flex-col'
      }
    >
      {/* Compact Header when NOT in Fullscreen Play */}
      {!isFullscreenPlay && (
        <header className="border-b border-slate-800/80 bg-slate-950/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Inicio
            </button>
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              Modo 1 Pantalla
            </span>
          </div>

          {/* Game Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <button
              type="button"
              onClick={() => switchGameClean('speed-run-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'speed-run-3d'
                  ? 'bg-[#0055FF] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Speed Run
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('speed-run-ciudad')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'speed-run-ciudad'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🏙️ Ciudad 30s
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('wild-west-run-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'wild-west-run-3d'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🤠 Oeste 1m
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('action-fit-city')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'action-fit-city'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🔥 Action Fit HIIT
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('circus-run-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'circus-run-3d'
                  ? 'bg-yellow-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🎪 Gran Circo 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('circus-bizarre-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'circus-bizarre-3d'
                  ? 'bg-fuchsia-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🌀 Circo Bizarro 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('huida-jurasica')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'huida-jurasica'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🦕 Huida Jurásica
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('huida-jurasica-jungla')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'huida-jurasica-jungla'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              🌴 Templo Jungla
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('pose-dojo-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'pose-dojo-3d'
                  ? 'bg-blue-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Dojo Poses 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('pose-dojo-2d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'pose-dojo-2d'
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Dojo Fondo + 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('ar-blocks')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'ar-blocks'
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Bloques Cámara
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('fruit-catcher')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'fruit-catcher'
                  ? 'bg-red-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Cazafrutas 2D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('fruit-catcher-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'fruit-catcher-3d'
                  ? 'bg-rose-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Cazafrutas 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('fruit-saber')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'fruit-saber'
                  ? 'bg-sky-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Sable Mágico
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('fruit-saber-libre')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'fruit-saber-libre'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Sable Sin Flechas
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('super-goalkeeper')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'super-goalkeeper'
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Súper Portero 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('super-goalkeeper-2d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'super-goalkeeper-2d'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Portero v2 (Estadio)
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('super-goalkeeper-strikers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'super-goalkeeper-strikers'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Portero Chutadores
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('moko-basket')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'moko-basket'
                  ? 'bg-orange-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Moko Basket 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('moko-laberinto')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'moko-laberinto'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Laberinto Moko
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('topo-loco')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'topo-loco'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              ¡Topo Loco!
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('limpia-pantalla')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'limpia-pantalla'
                  ? 'bg-lime-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Limpia la Pantalla
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('dont-get-caught')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'dont-get-caught'
                  ? 'bg-orange-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Que no te pille
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('moko-dance')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'moko-dance'
                  ? 'bg-fuchsia-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Moko Dance 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('moko-disco')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'moko-disco'
                  ? 'bg-pink-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Moko Disco 2D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('moko-remo')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'moko-remo'
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Moko Remo
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('espejo-loco')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'espejo-loco'
                  ? 'bg-pink-500 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Espejo Loco
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('monky-jump')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'monky-jump'
                  ? 'bg-[#FFD21F] text-[#18181B]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Monos
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('floor-is-lava-3d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'floor-is-lava-3d'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Lava 3D
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('jump-contest')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'jump-contest'
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Concurso Saltos
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('cartoon-jump')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'cartoon-jump'
                  ? 'bg-amber-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Charco Pepi
            </button>
            <button
              type="button"
              onClick={() => switchGameClean('youtube-runner')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeGame === 'youtube-runner'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              YouTube Brain Break
            </button>
          </div>

          {activeGame === 'youtube-runner' && (
            <div className="flex items-center gap-5 text-xs sm:text-sm">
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
          )}

          <div className="flex items-center gap-2">
            {activeGame === 'youtube-runner' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowEditor((v) => !v)}
                  className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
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
                  title="Reiniciar partida"
                  className="h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={toggleFullscreenPlay}
              className="h-10 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              Pantalla completa
            </button>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Activar sonido' : 'Silenciar'}
              className="h-10 w-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </header>
      )}

      {/* Floating Compact Bar in Fullscreen Mobile Play */}
      {isFullscreenPlay && (
        <div className="fixed top-2 right-2 z-50 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              switchGameClean(
                activeGame === 'monky-jump'
                  ? 'floor-is-lava-3d'
                  : activeGame === 'floor-is-lava-3d'
                    ? 'jump-contest'
                    : activeGame === 'jump-contest'
                      ? 'speed-run-3d'
                      : activeGame === 'speed-run-3d'
                        ? 'wild-west-run-3d'
                        : activeGame === 'wild-west-run-3d'
                          ? 'speed-run-ciudad'
                          : activeGame === 'speed-run-ciudad'
                            ? 'huida-jurasica'
                          : activeGame === 'huida-jurasica'
                          ? 'huida-jurasica-jungla'
                          : activeGame === 'huida-jurasica-jungla'
                            ? 'pose-dojo-3d'
                            : activeGame === 'pose-dojo-3d'
                          ? 'ar-blocks'
                          : activeGame === 'ar-blocks'
                            ? 'topo-loco'
                            : activeGame === 'topo-loco'
                              ? 'limpia-pantalla'
                              : activeGame === 'limpia-pantalla'
                                ? 'moko-basket'
                                : activeGame === 'moko-basket'
                                  ? 'moko-laberinto'
                                  : activeGame === 'moko-laberinto'
                                    ? 'moko-remo'
                                    : activeGame === 'moko-remo'
                                      ? 'espejo-loco'
                                      : activeGame === 'espejo-loco'
                                        ? 'cartoon-jump'
                                        : 'monky-jump',
              )
            }
            className="h-8 px-2.5 rounded-xl bg-slate-950/85 border border-white/30 text-[11px] font-bold text-white cursor-pointer"
          >
            Cambiar juego
          </button>
          <button
            type="button"
            onClick={handleRecalibrate}
            title="Recalibrar postura vertical"
            className="h-8 px-2.5 rounded-xl bg-amber-400 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Calibrar
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label="Silenciar"
            className="h-8 w-8 rounded-xl bg-slate-950/85 border border-white/30 text-white inline-flex items-center justify-center cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (document.fullscreenElement) {
                document.exitFullscreen().catch(() => {});
              }
              onBack();
            }}
            aria-label="Salir"
            className="h-8 px-2.5 rounded-xl bg-slate-950/85 border border-white/30 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            Salir
          </button>
        </div>
      )}

      <main
        className={
          isFullscreenPlay
            ? 'relative flex-1 w-full h-full overflow-hidden'
            : 'flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4'
        }
      >
        {!isFullscreenPlay && activeGame === 'youtube-runner' && (
          <Suspense fallback={null}>
            <VideoLoaderBar
              activeVideoId={videoId}
              activeTitle={videoTitle}
              analysisSource={analysisSource}
              onSelectVideo={handleSelectVideo}
            />
          </Suspense>
        )}

        {/* Main Game + Camera Container */}
        <div
          className={
            isFullscreenPlay
              ? 'relative w-full h-full'
              : 'grid grid-cols-1 lg:grid-cols-[1.65fr_1fr] gap-4 items-stretch'
          }
        >
          {/* Game Stage (fills 100% of screen in Fullscreen Play) */}
          <div key={gameInstanceKey} className={isFullscreenPlay ? 'relative w-full h-full' : 'relative w-full'}>
            <Suspense fallback={null}>
              <MountReadyBeacon
                onChunkMounted={markStageChunkLoaded}
                onSceneReady={markStageSceneReady}
              />
              {activeGame === 'fruit-catcher' ? (
                <CazafrutasGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  onSwitchTo3D={() => switchGameClean('fruit-catcher-3d')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'fruit-catcher-3d' ? (
                <Cazafrutas3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  onSwitchTo2D={() => switchGameClean('fruit-catcher')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'fruit-saber' ? (
                <FruitSaberGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  variant="arrows"
                  onSwitchVariant={() => switchGameClean('fruit-saber-libre')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'fruit-saber-libre' ? (
                <FruitSaberGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  variant="libre"
                  onSwitchVariant={() => switchGameClean('fruit-saber')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'super-goalkeeper' ? (
                <SuperPorteroGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  variant="3d"
                  onSwitchVariant={() => switchGameClean('super-goalkeeper-strikers')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'super-goalkeeper-strikers' ? (
                <SuperPorteroGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  variant="strikers"
                  onSwitchVariant={() => switchGameClean('super-goalkeeper-2d')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'super-goalkeeper-2d' ? (
                <SuperPorteroGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  variant="2d"
                  onSwitchVariant={() => switchGameClean('super-goalkeeper')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'moko-basket' ? (
                <MokoBasketGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'moko-laberinto' ? (
                <MokoLaberintoGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'topo-loco' ? (
                <TopoLocoGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'limpia-pantalla' ? (
                <LimpiaPantallaGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'dont-get-caught' ? (
                <QueNoTePilleGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'moko-dance' ? (
                <MokoDanceGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'moko-disco' ? (
                <MokoDiscoGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  onSwitchTo3D={() => switchGameClean('moko-dance')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'moko-remo' ? (
                <MokoRemoGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'espejo-loco' ? (
                <EspejoLocoGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'monky-jump' ? (
                <MonkyJumpGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'floor-is-lava-3d' ? (
                <FloorIsLava3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'speed-run-3d' ? (
                <SpeedRun3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'speed-run-ciudad' ? (
                <CitySpeedRun3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'wild-west-run-3d' ? (
                <WildWestRun3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'action-fit-city' ? (
                <ActionFitCityGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'circus-run-3d' ? (
                <CircusRun3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  initialCircusVariant="classic"
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'circus-bizarre-3d' ? (
                <CircusRun3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  initialCircusVariant="bizarre-corridor"
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'huida-jurasica' ? (
                <JurassicEscapeGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'huida-jurasica-jungla' ? (
                <JurassicJungleEscapeGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  onSwitchToClassic={() => switchGameClean('huida-jurasica')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'pose-dojo-3d' ? (
                <PoseDojo3DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'pose-dojo-2d' ? (
                <PoseDojo2DGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  onSwitchTo3D={() => switchGameClean('pose-dojo-3d')}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'ar-blocks' ? (
                <ArBlocksGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                  localVideoRef={videoRef}
                />
              ) : activeGame === 'jump-contest' ? (
                <JumpContestGame
                  telemetryP1={null}
                  playerCount={playerCount}
                  onPlayerCountChange={setPlayerCount}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : activeGame === 'cartoon-jump' ? (
                <CartoonJumpGame
                  telemetry={null}
                  onGameStateChange={handleGameStateChange}
                  fullscreenLayout={isFullscreenPlay}
                />
              ) : (
                <div
                  className={
                    isFullscreenPlay
                      ? 'relative w-full h-full bg-black'
                      : 'relative aspect-video bg-black rounded-2xl overflow-hidden border border-slate-800 shadow-2xl'
                  }
                >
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
              )}
            </Suspense>

            {!stageLoad.dismissed && (
              <MokoLoadingScreen
                variant={isFullscreenPlay ? 'fullscreen' : 'contained'}
                progress={stageLoad.progress}
                fadingOut={stageLoad.fadingOut}
                className={isFullscreenPlay ? 'z-[60]' : '!absolute inset-0 z-40 rounded-3xl'}
              />
            )}
          </div>

          {/* Camera Preview: Full-center Vertical Calibration Gate BEFORE start, then tiny non-intrusive PiP corner box! */}
          <div
            className={
              isFullscreenPlay
                ? showCalibrationGate
                  ? 'fixed inset-0 z-50 bg-slate-950/92 flex flex-col items-center justify-center p-4 gap-3'
                  : activeGame === 'ar-blocks'
                    ? 'hidden'
                    : 'fixed bottom-3 right-3 z-50 flex flex-col items-end gap-1.5'
                : 'bg-slate-900 border border-slate-800 rounded-2xl p-3 flex flex-col gap-3'
            }
          >
            {!isFullscreenPlay && (
              <div className="flex items-center justify-between text-xs px-1">
                <span className="font-semibold text-slate-200">
                  {cameraReady
                    ? maxPoses === 2
                      ? '2 jugadores · Izq Azul / Der Rojo'
                      : telemetry?.calibrated
                        ? 'Cámara calibrada ✅'
                        : 'Calibrando postura vertical...'
                    : 'Iniciando cámara...'}
                </span>
                <span className="font-mono tabular-nums text-slate-400">{fps} FPS</span>
              </div>
            )}

            {/* Video + Skeleton Box (either large calibration preview or tiny floating PiP corner box) */}
            <div
              className={
                isFullscreenPlay
                  ? showCalibrationGate
                    ? 'relative w-full max-w-xs aspect-[3/4] sm:aspect-[4/3] bg-black rounded-3xl overflow-hidden border-4 border-amber-400/80 shadow-2xl'
                    : showMiniCam
                      ? 'relative w-24 h-32 sm:w-36 sm:h-28 bg-black rounded-2xl overflow-hidden border-2 border-white/80 shadow-2xl'
                      : 'hidden'
                  : 'relative flex-1 min-h-[240px] bg-black rounded-xl overflow-hidden border border-slate-800'
              }
            >
              <video
                ref={videoRef}
                playsInline
                muted
                style={{ transform: 'scaleX(-1)' }}
                className="w-full h-full object-cover"
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
              />

              {/* Subtle vertical framing guide during calibration */}
              {showCalibrationGate && cameraReady && (
                <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-emerald-400/50 rounded-2xl" />
              )}

              {!cameraReady && !cameraError && (
                <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 p-3 text-center">
                  <Camera className="w-6 h-6 text-emerald-400" />
                  <p className="text-[11px] text-slate-300">Activando cámara...</p>
                </div>
              )}

              {/* Action pill inside mini PiP */}
              {isFullscreenPlay && !showCalibrationGate && activeMeta && (
                <div className="pointer-events-none absolute inset-x-1 bottom-1 bg-slate-950/85 rounded-lg px-1.5 py-0.5 text-center text-[10px] font-extrabold text-amber-300 truncate">
                  {activeMeta.emoji} {activeMeta.shortLabel}
                </div>
              )}
            </div>

            {/* Calibration Gate Card */}
            {showCalibrationGate && (
              <div className={isFullscreenPlay ? 'w-full max-w-xs' : 'w-full'}>
                <CalibrationGateOverlay
                  cameraReady={cameraReady}
                  cameraError={cameraError}
                  telemetry={telemetry}
                  isDualMode={maxPoses === 2}
                  onSkip={() => setCalibrationSkipped(true)}
                  compact
                />
              </div>
            )}

            {/* Mini PiP quick toggle buttons in Fullscreen mode */}
            {isFullscreenPlay && !showCalibrationGate && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowMiniCam((v) => !v)}
                  className="h-7 px-2 rounded-lg bg-slate-950/85 border border-white/30 text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  {showMiniCam ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  {showMiniCam ? 'Ocultar' : 'Cámara'}
                </button>
              </div>
            )}

            {/* Desktop side-panel action readout */}
            {!isFullscreenPlay && (
              <div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5">
                <div>
                  <div className="text-[11px] text-slate-400">
                    {maxPoses === 2 ? 'Azul (Izq) · Rojo (Der)' : 'Acción detectada'}
                  </div>
                  <div className="font-display text-base font-bold text-white">
                    {activeMeta ? `${activeMeta.emoji} ${activeMeta.label}` : 'Listo'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRecalibrate}
                  className="h-10 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Recalibrar postura
                </button>
              </div>
            )}
          </div>
        </div>

        {!isFullscreenPlay && activeGame === 'youtube-runner' && showEditor && (
          <Suspense fallback={null}>
            <QuickCueEditor
              cues={cues}
              cueStatuses={sync.cueStatuses}
              currentMs={sync.currentMs}
              onAddCueAtNow={handleAddCueAtNow}
              onDeleteCue={handleDeleteCue}
              onSeekTo={handleSeekTo}
              onResetToAuto={handleResetToAuto}
            />
          </Suspense>
        )}
      </main>

      {finishedSnapshot && (
        <MokoPlayAgainModal
          scoreLabel={
            finishedSnapshot.game === 'super-goalkeeper' ||
            finishedSnapshot.game === 'super-goalkeeper-2d' ||
            finishedSnapshot.game === 'super-goalkeeper-strikers'
              ? 'Paradas'
              : 'Puntuación'
          }
          scoreText={
            finishedSnapshot.playerCount === 2 && finishedSnapshot.jumpsP2 !== undefined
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
            setFinishedSnapshot(null);
            autoStartOnRemountRef.current = true;
            setGameInstanceKey((k) => k + 1);
          }}
          onNo={() => {
            if (document.fullscreenElement) {
              document.exitFullscreen().catch(() => {});
            }
            onBack();
          }}
        />
      )}
    </div>
  );
}
