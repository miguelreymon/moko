import { useEffect, useRef } from 'react';
import { ACTION_META, type MiniSkeletonPoint, type TelemetryPacket } from '../types/game';

interface MiniSkeletonViewProps {
  connected: boolean;
  telemetry: TelemetryPacket | null;
  previewFrame?: string | null;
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

function drawCompactSkeleton(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pts: MiniSkeletonPoint[] | undefined,
  strokeColor: string,
  headColor: string,
) {
  if (!pts || pts.length < 11) return;

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  for (const [a, b] of COMPACT_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.2 || p2.v < 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * w, p1.y * h);
    ctx.lineTo(p2.x * w, p2.y * h);
    ctx.stroke();
  }

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (const [a, b] of COMPACT_LINKS) {
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.2 || p2.v < 0.2) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * w, p1.y * h);
    ctx.lineTo(p2.x * w, p2.y * h);
    ctx.stroke();
  }

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p || p.v < 0.2) continue;
    ctx.fillStyle = i === 0 ? headColor : '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, i === 0 ? 4.2 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function MiniSkeletonView({
  connected,
  telemetry,
  previewFrame,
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

    if (!connected || !telemetry) return;

    // Subtle split divider when dual mode sends p2 skeleton
    if (telemetry.p2) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, 4);
      ctx.lineTo(w * 0.5, h - 4);
      ctx.stroke();
    }

    const p1Color =
      telemetry.primaryAction === 'IDLE'
        ? '#38bdf8'
        : ACTION_META[telemetry.primaryAction].accentHex;
    drawCompactSkeleton(ctx, w, h, telemetry.skeleton, p1Color, '#fbbf24');

    if (telemetry.p2?.skeleton) {
      const p2Color = telemetry.p2.primaryAction === 'JUMP' ? '#fbbf24' : '#fb7185';
      drawCompactSkeleton(ctx, w, h, telemetry.p2.skeleton, p2Color, '#fda4af');
    }
  }, [connected, telemetry]);

  const activePrimary =
    telemetry && telemetry.primaryAction !== 'IDLE'
      ? telemetry.primaryAction
      : telemetry?.p2 && telemetry.p2.primaryAction !== 'IDLE'
        ? telemetry.p2.primaryAction
        : null;

  const actionMeta = activePrimary ? ACTION_META[activePrimary] : null;
  const isAnyCalibrated = Boolean(telemetry?.calibrated || telemetry?.p2?.calibrated);
  const progressPct = Math.round(
    Math.max(telemetry?.calibrationProgress ?? 0, telemetry?.p2?.calibrationProgress ?? 0) * 100,
  );

  const statusText = !connected
    ? `Sin ${label.toLowerCase()}`
    : !isAnyCalibrated
      ? `Calibrando ${progressPct}%`
      : 'En directo ✅';

  return (
    <div className="bg-slate-950/92 border border-slate-700/90 rounded-2xl p-2 shadow-2xl w-48 sm:w-56 select-none">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-[11px] font-bold text-slate-100 truncate">
          {statusText}
        </span>
        <span className="text-[11px] font-bold text-amber-300 truncate max-w-[92px]">
          {actionMeta ? `${actionMeta.emoji} ${actionMeta.shortLabel}` : 'Listo'}
        </span>
      </div>

      <div className="relative w-full aspect-video rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
        {connected && previewFrame && (
          <img
            src={previewFrame}
            alt="Vista en directo de la cámara"
            className="absolute inset-0 w-full h-full object-cover block"
          />
        )}
        <canvas
          ref={canvasRef}
          width={192}
          height={108}
          className="relative z-10 w-full h-full block"
        />
        {!connected && (
          <div className="absolute inset-0 z-20 flex items-center justify-center text-[11px] text-slate-400 text-center px-2">
            Esperando cámara del móvil
          </div>
        )}
      </div>
    </div>
  );
}
