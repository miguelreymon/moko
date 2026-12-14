import { useEffect, useRef } from 'react';
import { ACTION_META, type TelemetryPacket } from '../types/game';

interface MiniSkeletonViewProps {
  connected: boolean;
  telemetry: TelemetryPacket | null;
  label?: string;
}

// Indices in compact 11-point skeleton array:
// 0: nose, 1: lShoulder, 2: rShoulder, 3: lElbow, 4: rElbow,
// 5: lWrist, 6: rWrist, 7: lHip, 8: rHip, 9: lKnee, 10: rKnee
const COMPACT_LINKS: Array<[number, number]> = [
  [1, 2],
  [1, 3],
  [3, 5],
  [2, 4],
  [4, 6],
  [1, 7],
  [2, 8],
  [7, 8],
  [7, 9],
  [8, 10],
];

export function MiniSkeletonView({
  connected,
  telemetry,
  label = 'Móvil',
}: MiniSkeletonViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle reference lane guides
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.33, 4);
    ctx.lineTo(w * 0.33, h - 4);
    ctx.moveTo(w * 0.67, 4);
    ctx.lineTo(w * 0.67, h - 4);
    ctx.stroke();

    const pts = telemetry?.skeleton;
    if (!connected || !pts || pts.length < 11) return;

    const strokeColor =
      telemetry.primaryAction === 'IDLE'
        ? '#34d399'
        : ACTION_META[telemetry.primaryAction].accentHex;

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';

    for (const [a, b] of COMPACT_LINKS) {
      const p1 = pts[a];
      const p2 = pts[b];
      if (!p1 || !p2 || p1.v < 0.25 || p2.v < 0.25) continue;
      ctx.beginPath();
      ctx.moveTo(p1.x * w, p1.y * h);
      ctx.lineTo(p2.x * w, p2.y * h);
      ctx.stroke();
    }

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p || p.v < 0.25) continue;
      ctx.fillStyle = i === 0 ? '#fbbf24' : '#f8fafc';
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, i === 0 ? 4.5 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [connected, telemetry]);

  const actionMeta =
    telemetry && telemetry.primaryAction !== 'IDLE'
      ? ACTION_META[telemetry.primaryAction]
      : null;

  const statusText = !connected
    ? `Sin ${label.toLowerCase()}`
    : !telemetry?.calibrated
      ? `Calibrando ${Math.round((telemetry?.calibrationProgress ?? 0) * 100)}%`
      : 'Conectado ✅';

  return (
    <div className="bg-slate-950/90 backdrop-blur-md border border-slate-700/80 rounded-2xl p-2.5 shadow-xl w-44 select-none">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[11px] font-semibold text-slate-200 truncate">
          {statusText}
        </span>
      </div>

      <div className="relative rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
        <canvas ref={canvasRef} width={156} height={106} className="w-full h-[92px] block" />
        {!connected && (
          <div className="absolute inset-0 flex items-center justify-center text-[11px] text-slate-500 text-center px-2">
            Esperando cámara
          </div>
        )}
      </div>

      <div className="mt-1.5 flex items-center justify-between text-xs min-h-[20px]">
        <span className="text-slate-400">Acción</span>
        <span className="font-semibold text-white truncate max-w-[100px]">
          {actionMeta ? `${actionMeta.emoji} ${actionMeta.shortLabel}` : 'Listo'}
        </span>
      </div>
    </div>
  );
}
