import {
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';
import type { TelemetryPacket } from '../types/game';
import { FullBodyMotionDetector } from './FullBodyMotionDetector';

const LOCAL_WASM_URL = '/mediapipe-wasm';
const CDN_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm';
const LOCAL_MODEL_URL = '/api/mediapipe/pose_landmarker_lite.task';
const CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const SKELETON_CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [24, 26],
];

const landmarkerCache = new Map<number, Promise<PoseLandmarker>>();

async function getPoseLandmarker(numPoses: 1 | 2): Promise<PoseLandmarker> {
  const existing = landmarkerCache.get(numPoses);
  if (existing) return existing;

  const promise = (async () => {
    let vision;
    try {
      vision = await FilesetResolver.forVisionTasks(LOCAL_WASM_URL);
    } catch {
      vision = await FilesetResolver.forVisionTasks(CDN_WASM_URL);
    }

    const createWithModel = async (modelAssetPath: string, delegate: 'GPU' | 'CPU') =>
      PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath,
          delegate,
        },
        runningMode: 'VIDEO',
        numPoses,
        minPoseDetectionConfidence: 0.42,
        minPosePresenceConfidence: 0.42,
        minTrackingConfidence: 0.42,
      });

    try {
      return await createWithModel(LOCAL_MODEL_URL, 'GPU');
    } catch {
      try {
        return await createWithModel(LOCAL_MODEL_URL, 'CPU');
      } catch {
        try {
          return await createWithModel(CDN_MODEL_URL, 'GPU');
        } catch {
          return await createWithModel(CDN_MODEL_URL, 'CPU');
        }
      }
    }
  })().catch((err) => {
    landmarkerCache.delete(numPoses);
    throw err;
  });

  landmarkerCache.set(numPoses, promise);
  return promise;
}

export function mirrorLandmarks(landmarks: NormalizedLandmark[]): NormalizedLandmark[] {
  return landmarks.map((lm) => ({
    ...lm,
    x: 1 - lm.x,
  }));
}

function drawSkeletonOnCtx(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: NormalizedLandmark[] | undefined,
  activeColor: string,
  headColor: string,
): void {
  if (!landmarks || landmarks.length < 27) return;

  ctx.lineWidth = Math.max(3, width * 0.008);
  ctx.lineCap = 'round';
  ctx.strokeStyle = activeColor;

  for (const [a, b] of SKELETON_CONNECTIONS) {
    const p1 = landmarks[a];
    const p2 = landmarks[b];
    if ((p1?.visibility ?? 0) < 0.25 || (p2?.visibility ?? 0) < 0.25) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.stroke();
  }

  for (const idx of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26]) {
    const p = landmarks[idx];
    if ((p?.visibility ?? 0) < 0.25) continue;
    ctx.fillStyle = idx === 0 ? headColor : '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, idx === 0 ? 7 : 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function getPoseCenterX(landmarks: NormalizedLandmark[]): number {
  const ls = landmarks[11];
  const rs = landmarks[12];
  if (ls && rs) return (ls.x + rs.x) / 2;
  return landmarks[0]?.x ?? 0.5;
}

export interface PoseSessionController {
  stop: () => void;
  recalibrate: () => void;
  setHighQualityPreview: (enabled: boolean) => void;
  setPreviewEnabled: (enabled: boolean) => void;
}

export async function startPoseTrackingSession(options: {
  videoEl: HTMLVideoElement;
  canvasEl: HTMLCanvasElement | null;
  maxPoses?: 1 | 2;
  playerSlot?: 1 | 2;
  highQualityPreview?: boolean;
  enablePreviewFrames?: boolean;
  minSendIntervalMs?: number;
  onTelemetry: (packet: TelemetryPacket) => void;
  onPreviewFrame?: (dataUrl: string) => void;
  onFps?: (fps: number) => void;
  onReady?: () => void;
  onError?: (message: string) => void;
}): Promise<PoseSessionController> {
  const {
    videoEl,
    canvasEl,
    maxPoses = 1,
    playerSlot = 1,
    highQualityPreview = false,
    enablePreviewFrames = true,
    minSendIntervalMs = 28,
    onTelemetry,
    onPreviewFrame,
    onFps,
    onReady,
    onError,
  } = options;

  let stream: MediaStream | null = null;
  let rafId: number | null = null;
  let stopped = false;
  let hqPreview = highQualityPreview;
  let previewEnabled = enablePreviewFrames;

  const detectorP1 = new FullBodyMotionDetector();
  const detectorP2 = new FullBodyMotionDetector();

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite acceso a la cámara (usa HTTPS o localhost).');
    }

    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: maxPoses === 1 ? 480 : 640, max: 640 },
        height: { ideal: maxPoses === 1 ? 360 : 480, max: 480 },
        frameRate: { ideal: 24, max: 30 },
      },
      audio: false,
    });

    if (stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return {
        stop: () => {},
        recalibrate: () => {},
        setHighQualityPreview: () => {},
        setPreviewEnabled: () => {},
      };
    }

    videoEl.srcObject = stream;
    videoEl.playsInline = true;
    videoEl.muted = true;
    await videoEl.play();

    const landmarker = await getPoseLandmarker(maxPoses);
    if (stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return {
        stop: () => {},
        recalibrate: () => {},
        setHighQualityPreview: () => {},
        setPreviewEnabled: () => {},
      };
    }

    onReady?.();

    let lastVideoTime = -1;
    let lastSendMs = 0;
    let lastTelemetryEmitMs = 0;
    let lastPreviewMs = 0;
    let frameCount = 0;
    let fpsWindowStart = performance.now();
    let prevEmitSig = '';
    let prevSkel: Array<{ x: number; y: number }> | undefined;

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 128;
    previewCanvas.height = 72;
    const previewCtx = previewCanvas.getContext('2d');
    const skeletonCtx = canvasEl ? canvasEl.getContext('2d') : null;

    const tick = () => {
      if (stopped) return;

      const now = performance.now();
      if (
        videoEl.readyState >= 2 &&
        videoEl.videoWidth > 0 &&
        videoEl.currentTime !== lastVideoTime &&
        now - lastSendMs >= minSendIntervalMs
      ) {
        lastVideoTime = videoEl.currentTime;
        lastSendMs = now;

        const result = landmarker.detectForVideo(videoEl, now);
        const rawPoses = (result.landmarks ?? []).map((p) => mirrorLandmarks(p));
        const tsNow = Date.now();

        let p1Landmarks: NormalizedLandmark[] | undefined;
        let p2Landmarks: NormalizedLandmark[] | undefined;

        if (maxPoses === 1) {
          p1Landmarks = rawPoses[0];
        } else {
          // Split left (< 0.5) = P1 Blue, right (>= 0.5) = P2 Red
          for (const pose of rawPoses) {
            const cx = getPoseCenterX(pose);
            if (cx < 0.5 && !p1Landmarks) {
              p1Landmarks = pose;
            } else if (cx >= 0.5 && !p2Landmarks) {
              p2Landmarks = pose;
            }
          }
        }

        const p1Packet = detectorP1.process(p1Landmarks, tsNow);
        p1Packet.playerSlot = playerSlot;

        if (maxPoses === 2) {
          const p2Packet = detectorP2.process(p2Landmarks, tsNow);
          p1Packet.p2 = {
            calibrated: p2Packet.calibrated,
            calibrationProgress: p2Packet.calibrationProgress,
            activeActions: p2Packet.activeActions,
            primaryAction: p2Packet.primaryAction,
            jumpSeq: p2Packet.jumpSeq,
            skeleton: p2Packet.skeleton,
          };
        }

        if (canvasEl && skeletonCtx) {
          if (
            canvasEl.width !== videoEl.videoWidth ||
            canvasEl.height !== videoEl.videoHeight
          ) {
            canvasEl.width = videoEl.videoWidth;
            canvasEl.height = videoEl.videoHeight;
          }
          skeletonCtx.clearRect(0, 0, canvasEl.width, canvasEl.height);
          if (maxPoses === 2) {
            // Subtle center split guide
            skeletonCtx.save();
            skeletonCtx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
            skeletonCtx.lineWidth = 2;
            skeletonCtx.setLineDash([8, 8]);
            skeletonCtx.beginPath();
            skeletonCtx.moveTo(canvasEl.width / 2, 0);
            skeletonCtx.lineTo(canvasEl.width / 2, canvasEl.height);
            skeletonCtx.stroke();
            skeletonCtx.restore();

            drawSkeletonOnCtx(skeletonCtx, canvasEl.width, canvasEl.height, p1Landmarks, '#38bdf8', '#60a5fa');
            drawSkeletonOnCtx(skeletonCtx, canvasEl.width, canvasEl.height, p2Landmarks, '#fb7185', '#f87171');
          } else {
            const color =
              playerSlot === 2
                ? '#fb7185'
                : p1Packet.primaryAction === 'IDLE'
                  ? '#34d399'
                  : p1Packet.primaryAction === 'JUMP'
                    ? '#fbbf24'
                    : '#38bdf8';
            drawSkeletonOnCtx(skeletonCtx, canvasEl.width, canvasEl.height, p1Landmarks, color, '#fbbf24');
          }
        }

        // Skip redundant telemetry packets when user is completely stationary (send >= 5.5Hz heartbeat)
        const sig = `${p1Packet.calibrated ? 1 : 0}:${p1Packet.primaryAction}:${p1Packet.lane ?? ''}:${p1Packet.jumpSeq}:${p1Packet.p2?.primaryAction ?? ''}:${p1Packet.p2?.jumpSeq ?? ''}:${p1Packet.p2?.calibrated ? 1 : 0}`;
        let maxSkelDelta = 1;
        if (p1Packet.skeleton && prevSkel && p1Packet.skeleton.length === prevSkel.length) {
          maxSkelDelta = 0;
          for (let i = 0; i < p1Packet.skeleton.length; i++) {
            const dx = Math.abs(p1Packet.skeleton[i].x - prevSkel[i].x);
            const dy = Math.abs(p1Packet.skeleton[i].y - prevSkel[i].y);
            if (dx > maxSkelDelta) maxSkelDelta = dx;
            if (dy > maxSkelDelta) maxSkelDelta = dy;
          }
        }
        const isStationary =
          sig === prevEmitSig &&
          maxSkelDelta < 0.0045 &&
          p1Packet.calibrated &&
          p1Packet.primaryAction === 'IDLE' &&
          (!p1Packet.p2 || p1Packet.p2.primaryAction === 'IDLE');

        if (!isStationary || now - lastTelemetryEmitMs >= 180) {
          lastTelemetryEmitMs = now;
          prevEmitSig = sig;
          if (p1Packet.skeleton) {
            if (!prevSkel || prevSkel.length !== p1Packet.skeleton.length) {
              prevSkel = p1Packet.skeleton.map((pt) => ({ x: pt.x, y: pt.y }));
            } else {
              for (let i = 0; i < p1Packet.skeleton.length; i++) {
                prevSkel[i].x = p1Packet.skeleton[i].x;
                prevSkel[i].y = p1Packet.skeleton[i].y;
              }
            }
          } else {
            prevSkel = undefined;
          }
          onTelemetry(p1Packet);
        }

        // Throttled mirrored camera preview for TV:
        // Disabled during active 3D/2D gameplay (except AR camera & calibration) to keep TV/Mobile smooth.
        const shouldSendPreview = Boolean(onPreviewFrame && previewCtx && (previewEnabled || hqPreview));
        const previewIntervalMs = hqPreview ? 70 : 250;
        if (shouldSendPreview && now - lastPreviewMs >= previewIntervalMs) {
          lastPreviewMs = now;
          const targetW = hqPreview ? 480 : 128;
          const targetH = hqPreview ? 270 : 72;
          if (previewCanvas.width !== targetW || previewCanvas.height !== targetH) {
            previewCanvas.width = targetW;
            previewCanvas.height = targetH;
          }
          previewCtx!.save();
          previewCtx!.translate(previewCanvas.width, 0);
          previewCtx!.scale(-1, 1);
          previewCtx!.drawImage(videoEl, 0, 0, previewCanvas.width, previewCanvas.height);
          previewCtx!.restore();
          onPreviewFrame!(previewCanvas.toDataURL('image/jpeg', hqPreview ? 0.54 : 0.32));
        }

        frameCount++;
        if (now - fpsWindowStart >= 1000) {
          onFps?.(Math.round((frameCount * 1000) / (now - fpsWindowStart)));
          frameCount = 0;
          fpsWindowStart = now;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'No se pudo iniciar la cámara o el detector MediaPipe.';
    onError?.(msg);
  }

  return {
    stop: () => {
      stopped = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (videoEl.srcObject) {
        videoEl.srcObject = null;
      }
    },
    recalibrate: () => {
      detectorP1.resetCalibration();
      detectorP2.resetCalibration();
    },
    setHighQualityPreview: (enabled: boolean) => {
      hqPreview = enabled;
    },
    setPreviewEnabled: (enabled: boolean) => {
      previewEnabled = enabled;
    },
  };
}
