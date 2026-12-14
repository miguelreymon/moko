import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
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
  type MotionAction,
  type TelemetryPacket,
  type VideoCue,
} from '../types/game';
import { loadSavedCues, saveCuesToStorage, type YTPlayerInstance } from '../utils/youtube';
import { CartoonJumpGame } from './CartoonJumpGame';
import { JumpContestGame } from './JumpContestGame';
import { PauseChallengeOverlay } from './PauseChallengeOverlay';
import { QuickCueEditor } from './QuickCueEditor';
import { SpeedRun3DGame } from './SpeedRun3DGame';
import { VideoLoaderBar } from './VideoLoaderBar';
import { YouTubePlayerBox } from './YouTubePlayerBox';

interface SingleScreenModeProps {
  initialGame?: GameId;
  onBack: () => void;
}

export function SingleScreenMode({
  initialGame = 'jump-contest',
  onBack,
}: SingleScreenModeProps) {
  const [activeGame, setActiveGame] = useState<GameId>(initialGame);
  const [playerCount, setPlayerCount] = useState<1 | 2>(2);

  const initialPreset = PRESET_VIDEOS[0];
  const [videoId, setVideoId] = useState(initialPreset.videoId);
  const [videoTitle, setVideoTitle] = useState(initialPreset.title);
  const [analysisSource, setAnalysisSource] = useState<string>('preset');
  const [cues, setCues] = useState<VideoCue[]>(
    () => loadSavedCues(initialPreset.videoId) ?? initialPreset.cues,
  );
  const [defaultCues, setDefaultCues] = useState<VideoCue[]>(initialPreset.cues);

  const [isPlaying, setIsPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [showEditor, setShowEditor] = useState(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [fps, setFps] = useState(0);
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);

  const playerRef = useRef<YTPlayerInstance | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseCtrlRef = useRef<PoseSessionController | null>(null);

  const sync = useCueSyncEngine({
    playerRef,
    cues,
    telemetry,
    isPlaying: activeGame === 'youtube-runner' && isPlaying,
  });

  const maxPoses: 1 | 2 =
    (activeGame === 'jump-contest' || activeGame === 'speed-run-3d') && playerCount === 2
      ? 2
      : 1;

  useEffect(() => {
    if (!videoRef.current) return;
    let cancelled = false;
    setCameraReady(false);
    setCameraError(null);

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
        if (!cancelled) setTelemetry(packet);
      },
    }).then((ctrl) => {
      if (cancelled) {
        ctrl.stop();
      } else {
        poseCtrlRef.current = ctrl;
      }
    });

    return () => {
      cancelled = true;
      poseCtrlRef.current?.stop();
      poseCtrlRef.current = null;
    };
  }, [maxPoses]);

  const toggleMute = () => {
    const next = !muted;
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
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
            onClick={() => setActiveGame('speed-run-3d')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeGame === 'speed-run-3d'
                ? 'bg-[#0055FF] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Speed Run 3D
          </button>
          <button
            type="button"
            onClick={() => setActiveGame('jump-contest')}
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
            onClick={() => setActiveGame('cartoon-jump')}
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
            onClick={() => setActiveGame('youtube-runner')}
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
            onClick={toggleMute}
            aria-label={muted ? 'Activar sonido' : 'Silenciar'}
            className="h-10 w-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4">
        {activeGame === 'youtube-runner' && (
          <VideoLoaderBar
            activeVideoId={videoId}
            activeTitle={videoTitle}
            analysisSource={analysisSource}
            onSelectVideo={handleSelectVideo}
          />
        )}

        {/* Side-by-Side Game + Webcam Stage */}
        <div className="grid grid-cols-1 lg:grid-cols-[1.65fr_1fr] gap-4 items-stretch">
          {activeGame === 'speed-run-3d' ? (
            <SpeedRun3DGame
              telemetryP1={telemetry}
              playerCount={playerCount}
              onPlayerCountChange={setPlayerCount}
            />
          ) : activeGame === 'jump-contest' ? (
            <JumpContestGame
              telemetryP1={telemetry}
              playerCount={playerCount}
              onPlayerCountChange={setPlayerCount}
            />
          ) : activeGame === 'cartoon-jump' ? (
            <CartoonJumpGame telemetry={telemetry} />
          ) : (
            <div className="relative aspect-video bg-black rounded-2xl overflow-hidden border border-slate-800 shadow-2xl">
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

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs px-1">
              <span className="font-semibold text-slate-200">
                {cameraReady
                  ? maxPoses === 2
                    ? '2 jugadores · Izq Azul / Der Rojo'
                    : telemetry?.calibrated
                      ? 'Cámara lista ✅'
                      : `Calibrando ${Math.round((telemetry?.calibrationProgress ?? 0) * 100)}%`
                  : 'Iniciando cámara...'}
              </span>
              <span className="font-mono tabular-nums text-slate-400">{fps} FPS</span>
            </div>

            <div className="relative flex-1 min-h-[240px] bg-black rounded-xl overflow-hidden border border-slate-800">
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

              {!cameraReady && !cameraError && (
                <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2 p-4 text-center">
                  <Camera className="w-8 h-8 text-emerald-400" />
                  <p className="text-xs text-slate-300">
                    Activando webcam y MediaPipe Pose WASM...
                  </p>
                </div>
              )}

              {cameraError && (
                <div className="absolute inset-0 bg-slate-950/95 flex items-center justify-center p-4 text-center">
                  <p className="text-xs font-semibold text-rose-400">{cameraError}</p>
                </div>
              )}
            </div>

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
                onClick={() => poseCtrlRef.current?.recalibrate()}
                className="h-10 px-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Recalibrar postura
              </button>
            </div>
          </div>
        </div>

        {activeGame === 'youtube-runner' && showEditor && (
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
      </main>
    </div>
  );
}
