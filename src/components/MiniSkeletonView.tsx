import { memo, useEffect, useRef } from 'react';
import { ACTION_META, type MiniSkeletonPoint, type TelemetryPacket } from '../types/game';
import { liveTelemetryBus } from '../utils/telemetryBus';
import { isTvPerfMode } from '../utils/deviceProfile';

interface MiniSkeletonViewProps {
  connected: boolean;
  telemetry?: TelemetryPacket | null;
  previewFrame?: string | null;
  label?: string;
}

// Indices in compact 11-point skeleton array:
// 0: nose, 1: lShoulder, 2: rShoulder, 3: lElbow, 4: rElbow,
// 5: lWrist, 6: rWrist, 7: lHip, 8: rHip, 9: lKnee, 10: rKnee
const UPPER_COMPACT_LINKS: Array<[number, number]> = [
  [1, 2],
  [1, 3],
  [3, 5],
  [2, 4],
  [4, 6],
];

const LOWER_COMPACT_LINKS: Array<[number, number]> = [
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

  ctx.lineCap = 'round';
  ctx.beginPath();

  const nose = pts[0];
  const ls = pts[1];
  const rs = pts[2];
  if (nose && ls && rs && nose.v >= 0.25 && ls.v >= 0.25 && rs.v >= 0.25) {
    ctx.moveTo(nose.x * w, nose.y * h);
    ctx.lineTo(((ls.x + rs.x) * 0.5) * w, ((ls.y + rs.y) * 0.5) * h);
  }

  for (let i = 0; i < UPPER_COMPACT_LINKS.length; i++) {
    const [a, b] = UPPER_COMPACT_LINKS[i];
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.22 || p2.v < 0.22) continue;
    ctx.moveTo(p1.x * w, p1.y * h);
    ctx.lineTo(p2.x * w, p2.y * h);
  }

  for (let i = 0; i < LOWER_COMPACT_LINKS.length; i++) {
    const [a, b] = LOWER_COMPACT_LINKS[i];
    const p1 = pts[a];
    const p2 = pts[b];
    if (!p1 || !p2 || p1.v < 0.42 || p2.v < 0.42) continue;
    ctx.moveTo(p1.x * w, p1.y * h);
    ctx.lineTo(p2.x * w, p2.y * h);
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 4.5;
  ctx.stroke();

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    const minVis = i >= 7 ? 0.42 : 0.22;
    if (!p || p.v < minVis) continue;
    const x = p.x * w;
    const y = p.y * h;
    ctx.moveTo(x + 2.5, y);
    ctx.arc(x, y, 2.5, 0, Math.PI * 2);
  }
  ctx.fill();

  if (nose && nose.v >= 0.22) {
    ctx.fillStyle = headColor;
    ctx.beginPath();
    ctx.arc(nose.x * w, nose.y * h, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export const MiniSkeletonView = memo(function MiniSkeletonView({
  connected,
  telemetry = null,
  previewFrame = null,
}: MiniSkeletonViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const connectedRef = useRef<boolean>(connected);

  connectedRef.current = connected;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && !ctxRef.current) {
      ctxRef.current = canvas.getContext('2d');
    }

    const minIntervalMs = isTvPerfMode() ? 83 : 40;
    let pendingPkt: TelemetryPacket | null =
      telemetry ?? liveTelemetryBus.getLatest(1);
    let pendingPkt2: TelemetryPacket | null =
      liveTelemetryBus.getLatest(2);
    let pendingPreview: string | null =
      previewFrame ?? liveTelemetryBus.getLatestPreviewFrame();
    let dirtyTelemetry = true;
    let dirtyPreview = true;
    let rafId = 0;
    let delayTimer = 0;
    let lastDrawMs = 0;
    let lastAppliedPreview = '';

    const flushDraw = (nowMs: number) => {
      rafId = 0;
      lastDrawMs = nowMs;

      if (dirtyTelemetry) {
        dirtyTelemetry = false;
        const pkt = pendingPkt;
        const pkt2 = pendingPkt2;
        const c = canvasRef.current;
        const ctx = ctxRef.current;
        if (c && ctx) {
          const w = c.width;
          const h = c.height;
          ctx.clearRect(0, 0, w, h);

          if (connectedRef.current && (pkt || pkt2)) {
            const p2Skel = pkt?.p2?.skeleton ?? pkt2?.skeleton;
            const p2Action = pkt?.p2?.primaryAction ?? pkt2?.primaryAction ?? 'IDLE';

            if (p2Skel || pkt?.p2) {
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(w * 0.5, 4);
              ctx.lineTo(w * 0.5, h - 4);
              ctx.stroke();
            }

            if (pkt) {
              const p1Color =
                pkt.primaryAction === 'IDLE'
                  ? '#38bdf8'
                  : ACTION_META[pkt.primaryAction].accentHex;
              drawCompactSkeleton(ctx, w, h, pkt.skeleton, p1Color, '#60a5fa');
            }

            if (p2Skel) {
              const p2Color = p2Action === 'JUMP' ? '#fbbf24' : '#fb7185';
              drawCompactSkeleton(ctx, w, h, p2Skel, p2Color, '#f87171');
            }
          }
        }
      }

      if (dirtyPreview) {
        dirtyPreview = false;
        const img = imgRef.current;
        if (img) {
          if (connectedRef.current && pendingPreview) {
            if (pendingPreview !== lastAppliedPreview) {
              lastAppliedPreview = pendingPreview;
              img.src = pendingPreview;
            }
            img.style.display = 'block';
          } else {
            if (lastAppliedPreview !== '') {
              lastAppliedPreview = '';
              img.removeAttribute('src');
            }
            img.style.display = 'none';
          }
        }
      }
    };

    const scheduleDraw = () => {
      if (rafId || delayTimer) return;
      const elapsed = performance.now() - lastDrawMs;
      if (elapsed >= minIntervalMs) {
        rafId = window.requestAnimationFrame(flushDraw);
      } else {
        delayTimer = window.setTimeout(() => {
          delayTimer = 0;
          rafId = window.requestAnimationFrame(flushDraw);
        }, Math.max(4, minIntervalMs - elapsed));
      }
    };

    scheduleDraw();

    const unsubTel = liveTelemetryBus.subscribeTelemetry((pkt) => {
      if (pkt.playerSlot === 2) {
        pendingPkt2 = pkt;
      } else {
        pendingPkt = pkt;
      }
      dirtyTelemetry = true;
      scheduleDraw();
    });
    const unsubPrev = liveTelemetryBus.subscribePreviewFrame((url) => {
      pendingPreview = url;
      dirtyPreview = true;
      scheduleDraw();
    });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (delayTimer) window.clearTimeout(delayTimer);
      unsubTel();
      unsubPrev();
    };
  }, [connected, telemetry, previewFrame]);

  return (
    <div className="relative w-44 sm:w-52 aspect-video overflow-hidden select-none">
      <img
        ref={imgRef}
        alt="Vista en directo de la cámara"
        style={{ display: 'none' }}
        className="absolute inset-0 w-full h-full object-cover"
      />
      <canvas
        ref={canvasRef}
        width={192}
        height={108}
        className="relative z-10 w-full h-full block"
      />
    </div>
  );
});
