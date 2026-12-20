import { Suspense, useCallback, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PRESET_VIDEOS } from '../data/presets';
import { useCueSyncEngine } from '../hooks/useCueSyncEngine';
import {
  ACTION_META,
  type AnalyzeYouTubeResponse,
  type MotionAction,
  type VideoCue,
} from '../types/game';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { loadSavedCues, saveCuesToStorage, type YTPlayerInstance } from '../utils/youtube';
import { MiniSkeletonView } from './MiniSkeletonView';
import { MokoLoadingScreen } from './MokoLoadingScreen';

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

interface YouTubeRunnerScreenProps {
  stageRef: RefObject<HTMLDivElement | null>;
  roomCode: string;
  mobileConnected: boolean;
  muted: boolean;
  isFullscreen: boolean;
  showCameraPreview: boolean;
  pairingModal: ReactNode;
  onNavigateMenu: () => void;
  onTogglePairingModal: () => void;
  onRecalibrateMobile: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
}

export function YouTubeRunnerScreen({
  stageRef,
  roomCode,
  mobileConnected,
  muted,
  isFullscreen,
  showCameraPreview,
  pairingModal,
  onNavigateMenu,
  onTogglePairingModal,
  onRecalibrateMobile,
  onToggleMute,
  onToggleFullscreen,
}: YouTubeRunnerScreenProps) {
  const initialPreset = PRESET_VIDEOS[0];
  const [videoId, setVideoId] = useState(initialPreset.videoId);
  const [videoTitle, setVideoTitle] = useState(initialPreset.title);
  const [analysisSource, setAnalysisSource] = useState<string>('preset');
  const [cues, setCues] = useState<VideoCue[]>(
    () => loadSavedCues(initialPreset.videoId) ?? initialPreset.cues,
  );
  const [defaultCues, setDefaultCues] = useState<VideoCue[]>(initialPreset.cues);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const playerRef = useRef<YTPlayerInstance | null>(null);

  const sync = useCueSyncEngine({
    playerRef,
    cues,
    telemetry: null,
    isPlaying,
  });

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

  return (
    <div ref={stageRef} className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-950/90 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onNavigateMenu}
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
            onClick={onTogglePairingModal}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              mobileConnected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-purple-600 text-white border-purple-400'
            }`}
          >
            <QrCode className="w-4 h-4" />
            Sala <span className="font-mono tabular-nums font-bold">{roomCode}</span>
          </button>

          {mobileConnected && (
            <button
              type="button"
              onClick={onRecalibrateMobile}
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
            onClick={onToggleMute}
            aria-label={muted ? 'Activar sonido' : 'Silenciar efectos'}
            className="h-10 w-10 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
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
                  connected={mobileConnected}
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
