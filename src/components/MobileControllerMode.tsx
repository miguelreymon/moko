import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw, Smartphone, Wifi, WifiOff } from 'lucide-react';
import { soundFx } from '../audio/soundEffects';
import {
  startPoseTrackingSession,
  type PoseSessionController,
} from '../motion/poseTracker';
import {
  ACTION_META,
  type GameStateSnapshot,
  type RoomPresence,
  type TelemetryPacket,
} from '../types/game';
import { RoomWebSocketClient } from '../utils/wsClient';
import { useRealLoadProgress } from '../utils/loadingProgress';
import { CalibrationGateOverlay } from './CalibrationGateOverlay';
import { MokoLoadingScreen } from './MokoLoadingScreen';

interface MobileControllerModeProps {
  initialRoomCode?: string;
  onBack: () => void;
}

type CameraPlayerMode = 'p1' | 'dual' | 'p2';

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

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);
  const [dualCalSkipped, setDualCalSkipped] = useState(false);
  const [fps, setFps] = useState(0);
  const cameraLoad = useRealLoadProgress({
    isChunkLoaded: true,
    isSceneReady: cameraReady,
    resetKey: joinedRoom ?? 'none',
    inheritBoot: false,
    disabled: Boolean(cameraError) || !joinedRoom,
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseCtrlRef = useRef<PoseSessionController | null>(null);
  const wsClientRef = useRef<RoomWebSocketClient | null>(null);
  const wasCalibratedRef = useRef(false);
  const lastTvPlayerCountRef = useRef<1 | 2 | undefined>(undefined);
  const lastUiPushMsRef = useRef(0);
  const lastUiActionRef = useRef<string>('IDLE');
  const latestPreviewCfgRef = useRef({ hq: false, enabled: true });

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

  // Start MediaPipe WASM pose tracking when joined (restarts cleanly if camMode changes)
  useEffect(() => {
    if (!joinedRoom || !videoRef.current) return;

    let cancelled = false;
    setCameraReady(false);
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
        wsClientRef.current?.sendTelemetry(packet);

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
    setJoinedRoom(cleaned);

    // Best-effort landscape orientation hint on Android Chrome / supported browsers
    try {
      const orientation = screen.orientation as { lock?: (mode: string) => Promise<void> } | undefined;
      orientation?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Ignore on browsers that restrict orientation lock
    }
  };

  const handleRecalibrate = () => {
    wasCalibratedRef.current = false;
    setDualCalSkipped(false);
    poseCtrlRef.current?.recalibrate();
  };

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
      ? isDualComplete || (dualCalSkipped && Boolean(telemetry?.calibrated || telemetry?.p2?.calibrated))
      : Boolean(telemetry?.calibrated);

  // Room entry view (before camera activates)
  if (!joinedRoom) {
    return (
      <div className="h-dvh min-h-screen bg-slate-950 text-slate-50 flex flex-col overflow-hidden">
        <header className="shrink-0 h-12 px-4 bg-slate-950/95 border-b border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Salir
          </button>
          <div className="font-display text-sm font-bold text-white truncate">
            Cámara Móvil (Horizontal)
          </div>
          <span className="text-xs text-slate-400">Listo</span>
        </header>

        <main className="flex-1 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <form
            onSubmit={handleJoinSubmit}
            className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-6 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Smartphone className="w-6 h-6 rotate-90" />
              </div>
              <div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-white">
                  Conectar cámara horizontal a la TV
                </h1>
                <p className="text-xs text-slate-400">
                  Coloca el móvil tumbado en <strong>horizontal</strong> frente a los niños.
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
                  onChange={(e) => setRoomInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="1234"
                  className="w-full h-14 text-center font-mono tabular-nums text-3xl font-extrabold tracking-[0.3em] rounded-2xl bg-slate-950 border border-slate-700 text-amber-300 placeholder:text-slate-700 focus:outline-none focus:border-emerald-400"
                />
              </div>

              <button
                type="submit"
                className="sm:w-52 h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-bold text-sm sm:text-base transition-all cursor-pointer shrink-0"
              >
                Activar cámara
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-rose-400 text-center">{errorMsg}</p>
            )}
          </form>
        </main>
      </div>
    );
  }

  // Fullscreen Horizontal Camera Visor (100% viewport so kids/parents see themselves clearly)
  return (
    <div className="fixed inset-0 z-40 w-screen h-dvh bg-black text-slate-50 overflow-hidden select-none">
      {/* Full-bleed Mirrored Camera + Live Skeleton Overlay */}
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

      {/* Top Floating Bar: Left Status + Right Mode/Recalibrate Controls */}
      <div className="absolute top-2.5 inset-x-2.5 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1.5 bg-slate-950/75 border border-slate-700/80 rounded-2xl px-2 py-1.5 shadow-xl">
          <button
            type="button"
            onClick={onBack}
            className="h-7 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-[11px] font-bold text-slate-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Salir
          </button>

          <button
            type="button"
            onClick={() => setJoinedRoom(null)}
            className="h-7 px-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-[11px] font-mono font-bold text-amber-300 cursor-pointer"
          >
            Sala {joinedRoom}
          </button>

          <span
            className={`text-[11px] font-bold px-1.5 ${
              presence?.tvConnected ? 'text-emerald-300' : 'text-amber-300'
            }`}
          >
            {presence?.tvConnected ? 'TV ✅' : 'TV ⏳'}
          </span>

          {wsConnected ? (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-emerald-400 pr-1">
              <Wifi className="w-3 h-3" />
              {fps}fps·{transport === 'p2p' ? 'P2P' : 'WS'}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-400 pr-1">
              <WifiOff className="w-3 h-3" />
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 bg-slate-950/75 border border-slate-700/80 rounded-2xl p-1 shadow-xl">
          <button
            type="button"
            onClick={() => setCamMode('p1')}
            className={`h-7 px-2.5 rounded-xl text-[11px] font-bold cursor-pointer ${
              camMode === 'p1' ? 'bg-[#0055FF] text-white' : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            1 Niño
          </button>
          <button
            type="button"
            onClick={() => setCamMode('dual')}
            className={`h-7 px-2.5 rounded-xl text-[11px] font-bold cursor-pointer ${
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
            className={`h-7 px-2.5 rounded-xl text-[11px] font-bold cursor-pointer ${
              camMode === 'p2' ? 'bg-[#F03A17] text-white' : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            J2
          </button>

          <button
            type="button"
            onClick={handleRecalibrate}
            className="h-7 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            Recalibrar
          </button>
        </div>
      </div>

      {/* Portrait hint pill if user hasn't rotated phone to horizontal yet */}
      <div className="portrait:flex hidden landscape:hidden absolute top-14 left-1/2 -translate-x-1/2 z-20 bg-amber-400 text-slate-950 rounded-xl px-3 py-1 text-[11px] font-extrabold shadow-lg whitespace-nowrap">
        📱 Gira el móvil en horizontal
      </div>

      {/* Camera boot or error overlay */}
      {!cameraLoad.dismissed && !cameraError && (
        <MokoLoadingScreen
          variant="contained"
          progress={cameraLoad.progress}
          fadingOut={cameraLoad.fadingOut}
          subtitle="Cargando cámara horizontal e IA corporal..."
          className="!absolute inset-0 z-30"
        />
      )}

      {cameraError && (
        <div className="absolute inset-0 z-30 bg-slate-950/95 flex flex-col items-center justify-center gap-2 p-4 text-center">
          <p className="text-sm font-bold text-rose-400">{cameraError}</p>
          <p className="text-xs text-slate-400">
            Asegúrate de dar permiso de cámara en tu navegador (requiere HTTPS).
          </p>
        </div>
      )}

      {/* Compact Calibration Card floating neatly at bottom-center so body stays visible */}
      {cameraReady && !cameraError && !isAnyCalibrated && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(92vw,390px)]">
          <CalibrationGateOverlay
            cameraReady={cameraReady}
            cameraError={cameraError}
            telemetry={telemetry}
            isDualMode={camMode === 'dual'}
            onSkip={
              camMode === 'dual' && (telemetry?.calibrated || telemetry?.p2?.calibrated)
                ? () => setDualCalSkipped(true)
                : undefined
            }
            compact
          />
        </div>
      )}

      {/* Bottom Floating Live Action + Score Pills when calibrated */}
      {cameraReady && isAnyCalibrated && (
        <div className="pointer-events-none absolute bottom-2.5 inset-x-2.5 z-20 flex items-end justify-between gap-2">
          <div className="bg-slate-950/78 border border-slate-700/80 rounded-2xl px-3 py-1.5 shadow-xl max-w-[65%]">
            <div className="text-[10px] text-slate-300 font-semibold">
              {camMode === 'dual' ? '🔵 J1 (Izq) · 🔴 J2 (Der)' : 'Movimiento detectado'}
            </div>
            {camMode === 'dual' ? (
              <div className="font-display text-xs sm:text-sm font-extrabold text-white truncate flex items-center gap-2">
                <span className="text-sky-300">
                  🔵 {telemetry && telemetry.primaryAction !== 'IDLE' ? `${ACTION_META[telemetry.primaryAction].emoji} ${ACTION_META[telemetry.primaryAction].shortLabel}` : 'Listo'}
                </span>
                <span className="text-slate-500">·</span>
                <span className="text-rose-300">
                  🔴 {p2ActionMeta ? `${p2ActionMeta.emoji} ${p2ActionMeta.shortLabel}` : telemetry?.p2?.calibrated ? 'Listo' : '⏳'}
                </span>
              </div>
            ) : (
              <div className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                {currentActionMeta
                  ? `${currentActionMeta.emoji} ${currentActionMeta.label}`
                  : 'Listo · ¡Salta frente a la cámara!'}
              </div>
            )}
          </div>

          {tvGameState &&
            (tvGameState.game === 'fruit-catcher' ||
              tvGameState.game === 'fruit-catcher-3d' ||
              tvGameState.game === 'fruit-saber' ||
              tvGameState.game === 'fruit-saber-libre' ||
              tvGameState.game === 'pose-dojo-3d' ||
              tvGameState.game === 'ar-blocks' ||
              tvGameState.game === 'super-goalkeeper' ||
              tvGameState.game === 'super-goalkeeper-2d' ||
              tvGameState.game === 'super-goalkeeper-strikers' ||
              tvGameState.game === 'topo-loco' ||
              tvGameState.game === 'limpia-pantalla' ||
              tvGameState.game === 'dont-get-caught' ||
              tvGameState.game === 'moko-dance' ||
              tvGameState.game === 'monky-jump' ||
              tvGameState.game === 'floor-is-lava-3d' ||
              tvGameState.game === 'speed-run-3d' ||
              tvGameState.game === 'huida-jurasica' ||
              tvGameState.game === 'huida-jurasica-jungla' ||
              tvGameState.game === 'jump-contest' ||
              tvGameState.game === 'cartoon-jump') && (
              <div className="bg-slate-950/78 border border-slate-700/80 rounded-2xl px-3 py-1.5 shadow-xl font-mono tabular-nums text-xs sm:text-sm font-extrabold text-amber-300 whitespace-nowrap">
                {tvGameState.game === 'speed-run-3d'
                  ? `🔵 ${tvGameState.jumps} ⭐ · 🔴 ${tvGameState.jumpsP2 ?? 0} ⭐`
                  : tvGameState.game === 'huida-jurasica'
                    ? `🦕 🔵 ${tvGameState.jumps} 🥚 · 🔴 ${tvGameState.jumpsP2 ?? 0} 🥚`
                    : tvGameState.game === 'huida-jurasica-jungla'
                      ? `🌴 ${tvGameState.jumps} pts · ${tvGameState.remainingSec}s`
                      : tvGameState.game === 'ar-blocks'
                    ? `🧱 Ronda ${tvGameState.jumps} · ${tvGameState.remainingSec}s`
                    : tvGameState.game === 'pose-dojo-3d'
                    ? `🥋 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                    : tvGameState.game === 'floor-is-lava-3d'
                      ? `🔥 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                      : tvGameState.game === 'fruit-saber' || tvGameState.game === 'fruit-saber-libre'
                        ? `⚔️ 🔵 ${tvGameState.jumps}${tvGameState.jumpsP2 !== undefined ? ` · 🔴 ${tvGameState.jumpsP2}` : ''} · ${tvGameState.remainingSec}s`
                        : tvGameState.game === 'fruit-catcher' || tvGameState.game === 'fruit-catcher-3d'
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
                              : tvGameState.game === 'moko-dance'
                                ? `🎵 🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2 ?? 0} · ${tvGameState.remainingSec}s`
                                : tvGameState.jumpsP2 !== undefined
                                  ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2} · ${tvGameState.remainingSec}s`
                                  : `🐒 ${tvGameState.jumps} · ${tvGameState.remainingSec}s`}
              </div>
            )}
        </div>
      )}
    </div>
  );
}
