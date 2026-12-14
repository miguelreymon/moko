import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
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
import { soundFx } from '../audio/soundEffects';
import { PRESET_VIDEOS } from '../data/presets';
import { useCueSyncEngine } from '../hooks/useCueSyncEngine';
import type {
  AnalyzeYouTubeResponse,
  GameId,
  GameStateSnapshot,
  MotionAction,
  RoomPresence,
  TelemetryPacket,
  VideoCue,
} from '../types/game';
import { ACTION_META } from '../types/game';
import { RoomWebSocketClient } from '../utils/wsClient';
import { loadSavedCues, saveCuesToStorage, type YTPlayerInstance } from '../utils/youtube';
import { CartoonJumpGame } from './CartoonJumpGame';
import { JumpContestGame } from './JumpContestGame';
import { MiniSkeletonView } from './MiniSkeletonView';
import { MonkyJumpGame } from './MonkyJumpGame';
import { PauseChallengeOverlay } from './PauseChallengeOverlay';
import { QuickCueEditor } from './QuickCueEditor';
import { VideoLoaderBar } from './VideoLoaderBar';
import { YouTubePlayerBox } from './YouTubePlayerBox';

const SpeedRun3DGame = lazy(() =>
  import('./SpeedRun3DGame').then((m) => ({ default: m.SpeedRun3DGame })),
);
const FloorIsLava3DGame = lazy(() =>
  import('./FloorIsLava3DGame').then((m) => ({ default: m.FloorIsLava3DGame })),
);

interface TvScreenModeProps {
  initialGame?: GameId;
  onBack: () => void;
}

export function TvScreenMode({ initialGame = 'monky-jump', onBack }: TvScreenModeProps) {
  const [activeGame, setActiveGame] = useState<GameId>(initialGame);
  const [playerCount, setPlayerCount] = useState<1 | 2>(1);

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
  const [showPairingModal, setShowPairingModal] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [roomCode, setRoomCode] = useState<string>('----');
  const [transport, setTransport] = useState<'ws' | 'p2p'>('ws');
  const [presence, setPresence] = useState<RoomPresence>({
    roomCode: '----',
    tvConnected: false,
    mobileConnected: false,
  });
  const [telemetryP1, setTelemetryP1] = useState<TelemetryPacket | null>(null);
  const [telemetryP2, setTelemetryP2] = useState<TelemetryPacket | null>(null);
  const [previewFrame, setPreviewFrame] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [mobileJoinUrl, setMobileJoinUrl] = useState<string>('');

  const playerRef = useRef<YTPlayerInstance | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wsClientRef = useRef<RoomWebSocketClient | null>(null);

  const sync = useCueSyncEngine({
    playerRef,
    cues,
    telemetry: telemetryP1,
    isPlaying: activeGame === 'youtube-runner' && isPlaying,
  });

  // Connect WebSocket (or automatic PeerJS P2P fallback on Vercel) as TV
  useEffect(() => {
    const client = new RoomWebSocketClient('tv', undefined, {
      onConnectionChange: (_connected, mode) => {
        if (mode) setTransport(mode);
      },
      onJoined: (code, pres) => {
        setRoomCode(code);
        setPresence(pres);
      },
      onPresence: (pres) => {
        setPresence(pres);
        if (pres.mobileConnected) {
          setShowPairingModal(false);
        } else {
          setPreviewFrame(null);
        }
      },
      onTelemetry: (packet) => {
        if (packet.playerSlot === 2) {
          setTelemetryP2(packet);
        } else {
          setTelemetryP1(packet);
        }
      },
      onPreviewFrame: (dataUrl) => {
        setPreviewFrame(dataUrl);
      },
    });
    wsClientRef.current = client;

    return () => {
      client.disconnect();
      wsClientRef.current = null;
    };
  }, []);

  // Build QR code URL (substituting LAN IP when accessed from localhost on PC)
  useEffect(() => {
    if (!roomCode || roomCode === '----') return;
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
        // Keep window.location.origin (e.g. Vercel HTTPS domain)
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

  const handleGameStateChange = useCallback((snapshot: GameStateSnapshot) => {
    wsClientRef.current?.sendGameState(snapshot);
  }, []);

  const isFullscreenGameStage = activeGame !== 'youtube-runner';

  const pairingModal = showPairingModal && (
    <div className="fixed inset-0 z-40 bg-slate-950/90 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl p-6 sm:p-8 max-w-lg w-full text-center space-y-5 shadow-2xl">
        <div>
          <p className="text-xs font-semibold text-emerald-400">
            Paso 1 · Conecta la cámara del móvil ({transport === 'p2p' ? 'WebRTC P2P' : 'Wi-Fi WebSocket'})
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white mt-1">
            Escanea el QR o usa el código
          </h2>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
          {qrDataUrl && (
            <div className="bg-white p-3 rounded-2xl shrink-0">
              <img
                src={qrDataUrl}
                alt="Código QR para conectar el móvil"
                className="w-40 h-40 block"
              />
            </div>
          )}

          <div className="space-y-3 text-center sm:text-left">
            <div>
              <div className="text-xs text-slate-400">Código de sala</div>
              <div className="font-mono tabular-nums text-5xl font-extrabold tracking-widest text-amber-300">
                {roomCode}
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed max-w-[230px]">
              Abre esta web en tu móvil en horizontal, elige <strong>Cámara Móvil</strong> e
              introduce el código o escanea el QR.
            </p>

            <div className="text-xs font-semibold">
              {presence.mobileConnected ? (
                <span className="text-emerald-400">Móvil conectado ✅</span>
              ) : (
                <span className="text-slate-400">Esperando conexión del móvil...</span>
              )}
            </div>
          </div>
        </div>

        {mobileJoinUrl && (
          <div className="text-[11px] font-mono text-slate-400 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 break-all">
            {mobileJoinUrl}
          </div>
        )}

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setShowPairingModal(false)}
            className="h-11 px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition-colors cursor-pointer"
          >
            {presence.mobileConnected ? '¡Empezar a jugar!' : 'Jugar / Probar sin móvil'}
          </button>
        </div>
      </div>
    </div>
  );

  // Fullscreen TV stage for arcade & 3D games (edge-to-edge on Smart TVs)
  if (isFullscreenGameStage) {
    return (
      <div
        ref={stageRef}
        className="relative w-screen h-dvh min-h-screen bg-slate-950 text-slate-50 overflow-hidden"
      >
        <div className="absolute inset-0 w-full h-full">
          {activeGame === 'monky-jump' ? (
            <MonkyJumpGame
              telemetryP1={telemetryP1}
              telemetryP2={telemetryP2}
              playerCount={playerCount}
              onPlayerCountChange={setPlayerCount}
              onGameStateChange={handleGameStateChange}
              fullscreenLayout
            />
          ) : activeGame === 'floor-is-lava-3d' ? (
            <Suspense
              fallback={
                <div className="w-full h-full bg-slate-900 flex items-center justify-center text-sm font-bold text-slate-300">
                  Cargando volcán 3D...
                </div>
              }
            >
              <FloorIsLava3DGame
                telemetryP1={telemetryP1}
                telemetryP2={telemetryP2}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                fullscreenLayout
              />
            </Suspense>
          ) : activeGame === 'speed-run-3d' ? (
            <Suspense
              fallback={
                <div className="w-full h-full bg-slate-900 flex items-center justify-center text-sm font-bold text-slate-300">
                  Cargando mundo 3D...
                </div>
              }
            >
              <SpeedRun3DGame
                telemetryP1={telemetryP1}
                telemetryP2={telemetryP2}
                playerCount={playerCount}
                onPlayerCountChange={setPlayerCount}
                onGameStateChange={handleGameStateChange}
                fullscreenLayout
              />
            </Suspense>
          ) : activeGame === 'jump-contest' ? (
            <JumpContestGame
              telemetryP1={telemetryP1}
              telemetryP2={telemetryP2}
              playerCount={playerCount}
              onPlayerCountChange={setPlayerCount}
              onGameStateChange={handleGameStateChange}
              fullscreenLayout
            />
          ) : (
            <CartoonJumpGame
              telemetry={telemetryP1}
              onGameStateChange={handleGameStateChange}
              fullscreenLayout
            />
          )}
        </div>

        {/* Bottom-Center Compact Floating TV Control Dock (keeps top HUD & characters clear) */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-2 py-1.5 rounded-2xl bg-slate-950/88 border border-slate-700/80 shadow-2xl max-w-[calc(100vw-24px)] overflow-x-auto">
          <button
            type="button"
            onClick={onBack}
            className="h-8 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Inicio
          </button>

          <button
            type="button"
            onClick={() => setActiveGame('monky-jump')}
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              activeGame === 'monky-jump'
                ? 'bg-[#FFD21F] text-[#18181B]'
                : 'bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            Monos
          </button>

          <button
            type="button"
            onClick={() => setActiveGame('jump-contest')}
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              activeGame === 'jump-contest'
                ? 'bg-sky-400 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            Saltos 2D
          </button>

          <button
            type="button"
            onClick={() => setActiveGame('floor-is-lava-3d')}
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              activeGame === 'floor-is-lava-3d'
                ? 'bg-orange-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            Lava 3D
          </button>

          <button
            type="button"
            onClick={() => setActiveGame('speed-run-3d')}
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              activeGame === 'speed-run-3d'
                ? 'bg-[#0055FF] text-white'
                : 'bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            3D
          </button>

          <button
            type="button"
            onClick={() => setActiveGame('cartoon-jump')}
            className={`h-8 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap cursor-pointer ${
              activeGame === 'cartoon-jump'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            Charco
          </button>

          <button
            type="button"
            onClick={() => setActiveGame('youtube-runner')}
            className="h-8 px-2.5 rounded-xl bg-slate-900 text-slate-300 hover:text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
          >
            YouTube
          </button>

          <button
            type="button"
            onClick={() => setShowPairingModal((v) => !v)}
            className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
              presence.mobileConnected
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                : 'bg-amber-400 text-slate-950 border-amber-300'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span className="font-mono tabular-nums">{roomCode}</span>
          </button>

          {presence.mobileConnected && (
            <button
              type="button"
              onClick={() => wsClientRef.current?.sendRecalibrate()}
              title="Recalibrar móvil"
              className="h-8 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Calibrar
            </button>
          )}

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Activar sonido' : 'Silenciar efectos'}
            className="h-8 w-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Pantalla completa"
            className="h-8 w-8 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Bottom-Right Live Camera + Moving Skeleton Widget */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-30">
          <MiniSkeletonView
            connected={presence.mobileConnected}
            telemetry={telemetryP1}
            previewFrame={previewFrame}
            label="Móvil"
          />
        </div>

        {pairingModal}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* Compact TV Control Header (YouTube mode) */}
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
            SaltaPlay TV
          </span>
        </div>

        {/* Game Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveGame('monky-jump')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            Monkyplay Monos
          </button>
          <button
            type="button"
            onClick={() => setActiveGame('jump-contest')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            Concurso Saltos 2D
          </button>
          <button
            type="button"
            onClick={() => setActiveGame('floor-is-lava-3d')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            El Suelo es Lava 3D
          </button>
          <button
            type="button"
            onClick={() => setActiveGame('speed-run-3d')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            Speed Run 3D
          </button>
          <button
            type="button"
            onClick={() => setActiveGame('cartoon-jump')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            Charco Pepi
          </button>
          <button
            type="button"
            onClick={() => setActiveGame('youtube-runner')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-400 text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
          >
            YouTube Brain Break
          </button>
        </div>

        {/* Score HUD */}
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

        {/* Utility buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowPairingModal((v) => !v)}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              presence.mobileConnected
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-amber-400 text-slate-950 border-amber-300'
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
              Recalibrar móvil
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
        <VideoLoaderBar
          activeVideoId={videoId}
          activeTitle={videoTitle}
          analysisSource={analysisSource}
          onSelectVideo={handleSelectVideo}
        />

        <div
          ref={stageRef}
          className="relative w-full min-h-[420px] rounded-3xl overflow-hidden shadow-2xl"
        >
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

          <div className="pointer-events-none absolute bottom-3 right-3 z-20">
            <MiniSkeletonView
              connected={presence.mobileConnected}
              telemetry={telemetryP1}
              previewFrame={previewFrame}
              label="Móvil"
            />
          </div>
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
      </main>

      {pairingModal}
    </div>
  );
}
