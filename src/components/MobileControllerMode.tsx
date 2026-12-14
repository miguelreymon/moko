import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, RefreshCw, Smartphone, Wifi, WifiOff } from 'lucide-react';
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
  };

  const handleRecalibrate = () => {
    poseCtrlRef.current?.recalibrate();
  };

  const currentActionMeta =
    telemetry && telemetry.primaryAction !== 'IDLE'
      ? ACTION_META[telemetry.primaryAction]
      : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-50 flex flex-col">
      {/* Compact Mobile Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 bg-slate-950/90 backdrop-blur-md border-b border-slate-800 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Salir
        </button>

        <div className="font-display text-sm font-bold text-white truncate">
          {joinedRoom ? `Sala ${joinedRoom}` : 'Cámara Móvil'}
        </div>

        <div className="flex items-center gap-1.5 text-xs font-medium shrink-0">
          {joinedRoom ? (
            wsConnected ? (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Wifi className="w-4 h-4" />
                <span className="font-mono tabular-nums">
                  {fps}fps · {transport === 'p2p' ? 'P2P' : 'WS'}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-400">
                <WifiOff className="w-4 h-4" />
                Conectando
              </span>
            )
          ) : (
            <span className="text-slate-400">Listo</span>
          )}
        </div>
      </header>

      {!joinedRoom ? (
        <main className="flex-1 flex items-center justify-center p-5">
          <form
            onSubmit={handleJoinSubmit}
            className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                <Smartphone className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-white">
                  Conectar cámara a la TV
                </h1>
                <p className="text-xs text-slate-400">
                  Coloca el móvil frente a los niños apoyado en una mesa.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="room-code-input"
                className="block text-xs font-semibold text-slate-300 mb-2"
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
                className="w-full h-16 text-center font-mono tabular-nums text-4xl font-extrabold tracking-[0.35em] rounded-2xl bg-slate-950 border border-slate-700 text-amber-300 placeholder:text-slate-700 focus:outline-none focus:border-emerald-400"
              />
            </div>

            {errorMsg && (
              <p className="text-xs font-medium text-rose-400 text-center">{errorMsg}</p>
            )}

            <button
              type="submit"
              className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-bold text-base transition-all cursor-pointer"
            >
              Activar cámara y conectar
            </button>
          </form>
        </main>
      ) : (
        <main className="flex-1 flex flex-col justify-between p-4 gap-3 max-w-3xl w-full mx-auto">
          {/* Status bar + live TV game mirror */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-900 border border-slate-800 rounded-2xl px-4 py-2.5">
            <span className="text-slate-300 font-medium">
              {presence?.tvConnected
                ? 'TV conectada ✅'
                : 'Esperando pantalla TV en la sala...'}
            </span>

            {tvGameState &&
              (tvGameState.game === 'speed-run-3d' ||
                tvGameState.game === 'jump-contest' ||
                tvGameState.game === 'cartoon-jump') && (
                <span className="font-mono tabular-nums font-bold text-amber-300">
                  {tvGameState.game === 'speed-run-3d'
                    ? `🔵 ${tvGameState.jumps} ⭐ · 🔴 ${tvGameState.jumpsP2 ?? 0} ⭐ · ${tvGameState.remainingSec}s`
                    : tvGameState.jumpsP2 !== undefined
                      ? `🔵 ${tvGameState.jumps} · 🔴 ${tvGameState.jumpsP2} · ${tvGameState.remainingSec}s`
                      : `🦘 ${tvGameState.jumps} saltos · ${tvGameState.remainingSec}s`}
                </span>
              )}

            <button
              type="button"
              onClick={() => setJoinedRoom(null)}
              className="text-slate-400 hover:text-white underline cursor-pointer"
            >
              Cambiar sala
            </button>
          </div>

          {/* 1 or 2 Player Camera Mode Selector */}
          <div className="grid grid-cols-3 gap-1.5 bg-slate-900 border border-slate-800 rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setCamMode('p1')}
              className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                camMode === 'p1'
                  ? 'bg-[#0055FF] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              1 Niño (Azul)
            </button>
            <button
              type="button"
              onClick={() => setCamMode('dual')}
              className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                camMode === 'dual'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              2 Niños · 1 Cám
            </button>
            <button
              type="button"
              onClick={() => setCamMode('p2')}
              className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                camMode === 'p2'
                  ? 'bg-[#F03A17] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Solo Rojo (J2)
            </button>
          </div>

          {/* Mirrored Camera + MediaPipe Skeleton Canvas */}
          <div className="relative flex-1 min-h-[280px] bg-black rounded-3xl overflow-hidden border border-slate-800">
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
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-3 p-6 text-center">
                <Camera className="w-10 h-10 text-emerald-400" />
                <p className="text-sm font-semibold text-white">
                  Cargando cámara e IA corporal (MediaPipe WASM)...
                </p>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-2 p-6 text-center">
                <p className="text-sm font-bold text-rose-400">{cameraError}</p>
                <p className="text-xs text-slate-400">
                  Asegúrate de dar permiso de cámara en tu navegador (requiere HTTPS).
                </p>
              </div>
            )}

            {/* Calibration progress overlay */}
            {cameraReady && telemetry && !telemetry.calibrated && (
              <div className="absolute inset-x-4 top-4 bg-slate-950/90 backdrop-blur-md border border-amber-400/60 rounded-2xl p-4 text-center space-y-2">
                <p className="text-sm font-bold text-amber-300">
                  {camMode === 'dual'
                    ? 'Poneos de pie 1 segundo (izq Azul · der Rojo)...'
                    : 'Quédate de pie 1 segundo frente a la cámara...'}
                </p>
                <div className="h-2.5 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-[width] duration-100"
                    style={{
                      width: `${Math.round(telemetry.calibrationProgress * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Live Action Readout */}
            {cameraReady && telemetry?.calibrated && (
              <div className="absolute inset-x-3 bottom-3 bg-slate-950/88 backdrop-blur-md border border-slate-700/80 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] text-slate-400">
                    {camMode === 'dual' ? 'Izq (Azul) · Der (Rojo)' : 'Movimiento detectado'}
                  </div>
                  <div className="font-display text-base sm:text-lg font-extrabold text-white">
                    {currentActionMeta
                      ? `${currentActionMeta.emoji} ${currentActionMeta.label}`
                      : tvGameState?.game === 'speed-run-3d'
                        ? 'Listo · Izq / Der, ¡Salta y Agáchate!'
                        : 'Listo · ¡Salta frente a la cámara!'}
                  </div>
                </div>
                {camMode === 'dual' && telemetry.p2 && (
                  <div className="text-right text-xs font-bold text-rose-300">
                    {telemetry.p2.primaryAction === 'JUMP' ? '🔴 ¡SALTO!' : '🔴 Listo'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Big thumb-zone Recalibrate button */}
          <button
            type="button"
            onClick={handleRecalibrate}
            className="w-full h-14 rounded-2xl bg-amber-400 hover:bg-amber-300 active:scale-[0.98] text-slate-950 font-display font-extrabold text-base inline-flex items-center justify-center gap-2.5 shadow-lg transition-all cursor-pointer"
          >
            <RefreshCw className="w-5 h-5" />
            Recalibrar postura
          </button>
        </main>
      )}
    </div>
  );
}
