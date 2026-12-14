import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, RefreshCw, Smartphone, Wifi, WifiOff } from 'lucide-react';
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
import { CalibrationGateOverlay } from './CalibrationGateOverlay';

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
  const [camMode, setCamMode] = useState<CameraPlayerMode>('dual');
  const [wsConnected, setWsConnected] = useState(false);
  const [transport, setTransport] = useState<'ws' | 'p2p'>('ws');
  const [presence, setPresence] = useState<RoomPresence | null>(null);
  const [tvGameState, setTvGameState] = useState<GameStateSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryPacket | null>(null);
  const [fps, setFps] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const poseCtrlRef = useRef<PoseSessionController | null>(null);
  const wsClientRef = useRef<RoomWebSocketClient | null>(null);
  const wasCalibratedRef = useRef(false);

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
      onGameState: (snapshot) => setTvGameState(snapshot),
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

    startPoseTrackingSession({
      videoEl: videoRef.current,
      canvasEl: canvasRef.current,
      maxPoses: camMode === 'dual' ? 2 : 1,
      playerSlot: camMode === 'p2' ? 2 : 1,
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
        if (packet.calibrated && !wasCalibratedRef.current) {
          wasCalibratedRef.current = true;
          soundFx.playResumeSuccess();
        } else if (!packet.calibrated) {
          wasCalibratedRef.current = false;
        }
        setTelemetry(packet);
        wsClientRef.current?.sendTelemetry(packet);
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
  }, [joinedRoom, camMode]);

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
    poseCtrlRef.current?.recalibrate();
  };

  const currentActionMeta =
    telemetry && telemetry.primaryAction !== 'IDLE'
      ? ACTION_META[telemetry.primaryAction]
      : null;

  return (
    <div className="h-dvh min-h-screen bg-slate-950 text-slate-50 flex flex-col overflow-hidden">
      {/* Compact Top Bar (extra slim in landscape) */}
      <header className="shrink-0 h-11 sm:h-12 px-3 sm:px-4 bg-slate-950/95 border-b border-slate-800 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Salir
        </button>

        <div className="font-display text-xs sm:text-sm font-bold text-white truncate">
          {joinedRoom ? `Sala ${joinedRoom} · Cámara Horizontal` : 'Cámara Móvil (Horizontal)'}
        </div>

        <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
          {joinedRoom ? (
            wsConnected ? (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Wifi className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">
                  {fps}fps · {transport === 'p2p' ? 'P2P' : 'WS'}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-400">
                <WifiOff className="w-3.5 h-3.5" />
                Conectando
              </span>
            )
          ) : (
            <span className="text-slate-400">Listo</span>
          )}
        </div>
      </header>

      {!joinedRoom ? (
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
      ) : (
        <main className="flex-1 min-h-0 flex flex-col landscape:grid landscape:grid-cols-[1.45fr_1fr] md:grid md:grid-cols-[1.45fr_1fr] gap-2.5 p-2.5 sm:p-4 max-w-6xl w-full mx-auto">
          {/* Portrait reminder banner only shown when phone is still held vertically */}
          <div className="portrait:flex hidden landscape:hidden md:hidden items-center justify-center bg-amber-500/15 border border-amber-400/40 rounded-xl px-3 py-1.5 text-[11px] font-bold text-amber-200 text-center">
            📱 Gira el móvil en horizontal para encuadrar mejor frente a la TV
          </div>

          {/* Left / Main Area: Horizontal Mirrored Camera + Skeleton */}
          <div className="relative flex-1 min-h-[200px] h-full bg-black rounded-2xl overflow-hidden border border-slate-800">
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
                <Camera className="w-9 h-9 text-emerald-400" />
                <p className="text-xs sm:text-sm font-semibold text-white">
                  Cargando cámara horizontal e IA corporal...
                </p>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <p className="text-xs sm:text-sm font-bold text-rose-400">{cameraError}</p>
                <p className="text-[11px] text-slate-400">
                  Asegúrate de dar permiso de cámara en tu navegador (requiere HTTPS).
                </p>
              </div>
            )}

            {/* Live Action Badge tucked cleanly in bottom corner */}
            {cameraReady && telemetry?.calibrated && (
              <div className="absolute inset-x-2.5 bottom-2.5 bg-slate-950/88 border border-slate-700/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <div className="truncate">
                  <div className="text-[10px] text-slate-400">
                    {camMode === 'dual' ? 'Izq (Azul) · Der (Rojo)' : 'Acción detectada'}
                  </div>
                  <div className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                    {currentActionMeta
                      ? `${currentActionMeta.emoji} ${currentActionMeta.label}`
                      : tvGameState?.game === 'speed-run-3d'
                        ? 'Listo · Izq / Der, ¡Salta y Agáchate!'
                        : 'Listo · ¡Salta frente a la cámara!'}
                  </div>
                </div>
                {camMode === 'dual' && telemetry.p2 && (
                  <div className="text-right text-xs font-bold text-rose-300 shrink-0">
                    {telemetry.p2.primaryAction === 'JUMP' ? '🔴 ¡SALTO!' : '🔴 Listo'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Sidebar in Horizontal Mode: Connection, Players, Calibration & Recalibrate */}
          <div className="flex flex-col justify-between gap-2 min-h-0 overflow-y-auto">
            {/* TV Status + Live Score Mirror */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs bg-slate-900 border border-slate-800 rounded-2xl px-3 py-2">
              <span className="text-slate-300 font-semibold">
                {presence?.tvConnected ? 'TV conectada ✅' : 'Esperando TV...'}
              </span>

              {tvGameState &&
                (tvGameState.game === 'speed-run-3d' ||
                  tvGameState.game === 'jump-contest' ||
                  tvGameState.game === 'cartoon-jump') && (
                  <span className="font-mono tabular-nums font-bold text-amber-300">
                    {tvGameState.game === 'speed-run-3d'
                      ? `🔵 ${tvGameState.jumps} ⭐ · 🔴 ${tvGameState.jumpsP2 ?? 0} ⭐`
                      : tvGameState.jumpsP2 !== undefined
                        ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2} · ${tvGameState.remainingSec}s`
                        : `🦘 ${tvGameState.jumps} · ${tvGameState.remainingSec}s`}
                  </span>
                )}

              <button
                type="button"
                onClick={() => setJoinedRoom(null)}
                className="text-slate-400 hover:text-white underline cursor-pointer"
              >
                Sala
              </button>
            </div>

            {/* 1 or 2 Player Mode Selector */}
            <div className="grid grid-cols-3 gap-1 bg-slate-900 border border-slate-800 rounded-2xl p-1">
              <button
                type="button"
                onClick={() => setCamMode('p1')}
                className={`h-9 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  camMode === 'p1'
                    ? 'bg-[#0055FF] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                1 Niño
              </button>
              <button
                type="button"
                onClick={() => setCamMode('dual')}
                className={`h-9 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  camMode === 'dual'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                2 Niños
              </button>
              <button
                type="button"
                onClick={() => setCamMode('p2')}
                className={`h-9 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                  camMode === 'p2'
                    ? 'bg-[#F03A17] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Rojo (J2)
              </button>
            </div>

            {/* Calibration Card in Sidebar (never covers the camera!) */}
            {(!telemetry || !telemetry.calibrated) ? (
              <CalibrationGateOverlay
                cameraReady={cameraReady}
                cameraError={cameraError}
                telemetry={telemetry}
                isDualMode={camMode === 'dual'}
                compact
              />
            ) : (
              <div className="bg-emerald-500/10 border border-emerald-500/35 rounded-2xl px-3.5 py-2.5 text-xs text-emerald-200 font-semibold">
                ✅ Calibrado correctamente. Coloca el móvil horizontal estable y ¡a jugar!
              </div>
            )}

            {/* Recalibrate button */}
            <button
              type="button"
              onClick={handleRecalibrate}
              className="w-full h-11 sm:h-12 rounded-2xl bg-amber-400 hover:bg-amber-300 active:scale-[0.98] text-slate-950 font-display font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
              Recalibrar postura
            </button>
          </div>
        </main>
      )}
    </div>
  );
}
