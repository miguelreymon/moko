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
import { PauseChallengeOverlay } from './PauseChallengeOverlay';
import { QuickCueEditor } from './QuickCueEditor';
import { VideoLoaderBar } from './VideoLoaderBar';
import { YouTubePlayerBox } from './YouTubePlayerBox';

const SpeedRun3DGame = lazy(() =>
  import('./SpeedRun3DGame').then((m) => ({ default: m.SpeedRun3DGame })),
);

interface TvScreenModeProps {
  initialGame?: GameId;
  onBack: () => void;
}

export function TvScreenMode({ initialGame = 'jump-contest', onBack }: TvScreenModeProps) {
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
        }
      },
      onTelemetry: (packet) => {
        if (packet.playerSlot === 2) {
          setTelemetryP2(packet);
        } else {
          setTelemetryP1(packet);
        }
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
    if (!stageRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await stageRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* Compact TV Control Header */}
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

        {/* Score HUD when in YouTube mode */}
        {activeGame === 'youtube-runner' && (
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
        )}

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

          {activeGame === 'youtube-runner' && (
            <>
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
            </>
          )}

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
        {activeGame === 'youtube-runner' && (
          <VideoLoaderBar
            activeVideoId={videoId}
            activeTitle={videoTitle}
            analysisSource={analysisSource}
            onSelectVideo={handleSelectVideo}
          />
        )}

        {/* Main TV Stage */}
        <div
          ref={stageRef}
          className={`relative w-full min-h-[420px] lg:min-h-[540px] rounded-3xl overflow-hidden shadow-2xl ${
            isFullscreen ? 'h-screen rounded-none flex items-center justify-center bg-slate-950' : ''
          }`}
        >
          {activeGame === 'speed-run-3d' ? (
            <Suspense
              fallback={
                <div className="w-full min-h-[380px] aspect-video max-h-[78vh] rounded-3xl bg-slate-900 border border-slate-800 flex items-center justify-center text-sm font-bold text-slate-300">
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
              />
            </Suspense>
          ) : activeGame === 'jump-contest' ? (
            <JumpContestGame
              telemetryP1={telemetryP1}
              telemetryP2={telemetryP2}
              playerCount={playerCount}
              onPlayerCountChange={setPlayerCount}
              onGameStateChange={handleGameStateChange}
            />
          ) : activeGame === 'cartoon-jump' ? (
            <CartoonJumpGame
              telemetry={telemetryP1}
              onGameStateChange={handleGameStateChange}
            />
          ) : (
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
          )}

          {/* Corner mini stick-figure & status widget */}
          <div className="pointer-events-none absolute bottom-3 right-3 z-20">
            <MiniSkeletonView
              connected={presence.mobileConnected}
              telemetry={telemetryP1}
              label="Móvil"
            />
          </div>

          {/* Pairing QR overlay when phone isn't connected yet or toggled */}
          {showPairingModal && (
            <div className="absolute inset-0 z-30 bg-slate-950/88 backdrop-blur-md flex items-center justify-center p-4">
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
                      Abre esta web en tu móvil, elige <strong>Cámara Móvil</strong> e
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
          )}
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
