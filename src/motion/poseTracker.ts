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

const UPPER_BODY_CONNECTIONS: Array<[number, number]> = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
];

const LOWER_BODY_CONNECTIONS: Array<[number, number]> = [
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [24, 26],
];

const landmarkerCache = new Map<number, Promise<PoseLandmarker>>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error('GPU init timeout')), ms);
    promise.then(
      (val) => {
        window.clearTimeout(id);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(id);
        reject(err);
      },
    );
  });
}

async function getPoseLandmarker(numPoses: 1 | 2): Promise<PoseLandmarker> {
  const existing = landmarkerCache.get(numPoses);
  if (existing) return existing;

  const promise = (async () => {
    let vision;
    try {
      vision = await withTimeout(FilesetResolver.forVisionTasks(LOCAL_WASM_URL), 6000);
    } catch {
      vision = await FilesetResolver.forVisionTasks(CDN_WASM_URL);
    }

    const createWithModel = async (modelAssetPath: string, delegate: 'GPU' | 'CPU') => {
      const task = PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath,
          delegate,
        },
        runningMode: 'VIDEO',
        numPoses,
        minPoseDetectionConfidence: numPoses === 2 ? 0.36 : 0.48,
        minPosePresenceConfidence: numPoses === 2 ? 0.36 : 0.48,
        minTrackingConfidence: numPoses === 2 ? 0.38 : 0.5,
      });
      return delegate === 'GPU' ? withTimeout(task, 15000) : task;
    };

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

interface WristMemory {
  l: { x: number; y: number } | null;
  r: { x: number; y: number } | null;
  at: number;
}

const SYMMETRIC_BODY_PAIRS: Array<[number, number]> = [
  [11, 12],
  [13, 14],
  [15, 16],
  [23, 24],
  [25, 26],
];

function swapLandmarkPair(arr: NormalizedLandmark[], a: number, b: number): void {
  const tmp = arr[a];
  arr[a] = arr[b];
  arr[b] = tmp;
}

function sanitizeMirroredPose(
  landmarks: NormalizedLandmark[],
  memory: WristMemory,
  nowMs: number,
): NormalizedLandmark[] {
  if (landmarks.length < 27) return landmarks;
  const fixed = landmarks.slice();

  // 1. If MediaPipe flips front/back skeleton left<->right (in mirrored space, viewer-left 11 is smaller x than 12)
  const ls = fixed[11];
  const rs = fixed[12];
  if ((ls?.visibility ?? 0) >= 0.28 && (rs?.visibility ?? 0) >= 0.28 && ls.x > rs.x + 0.05) {
    for (const [a, b] of SYMMETRIC_BODY_PAIRS) {
      swapLandmarkPair(fixed, a, b);
    }
  }

  // 2. Prevent isolated left/right wrist ID swap when elbows & temporal continuity disagree
  const le = fixed[13];
  const re = fixed[14];
  const lw = fixed[15];
  const rw = fixed[16];
  const lwVis = lw?.visibility ?? 0;
  const rwVis = rw?.visibility ?? 0;

  if (lwVis >= 0.24 && rwVis >= 0.24) {
    let shouldSwapWrists = false;

    if ((le?.visibility ?? 0) >= 0.25 && (re?.visibility ?? 0) >= 0.25) {
      const dSame = Math.hypot(lw.x - le.x, lw.y - le.y) + Math.hypot(rw.x - re.x, rw.y - re.y);
      const dCross = Math.hypot(lw.x - re.x, lw.y - re.y) + Math.hypot(rw.x - le.x, rw.y - le.y);
      if (dCross + 0.14 < dSame) {
        shouldSwapWrists = true;
      } else if (
        nowMs - memory.at < 260 &&
        memory.l &&
        memory.r &&
        dCross <= dSame + 0.05
      ) {
        const tSame =
          Math.hypot(lw.x - memory.l.x, lw.y - memory.l.y) +
          Math.hypot(rw.x - memory.r.x, rw.y - memory.r.y);
        const tCross =
          Math.hypot(lw.x - memory.r.x, lw.y - memory.r.y) +
          Math.hypot(rw.x - memory.l.x, rw.y - memory.l.y);
        if (tCross + 0.22 < tSame) {
          shouldSwapWrists = true;
        }
      }
    }

    if (shouldSwapWrists) {
      swapLandmarkPair(fixed, 15, 16);
    }
  }

  const finalLw = fixed[15];
  const finalRw = fixed[16];
  memory.l = (finalLw?.visibility ?? 0) >= 0.24 ? { x: finalLw.x, y: finalLw.y } : null;
  memory.r = (finalRw?.visibility ?? 0) >= 0.24 ? { x: finalRw.x, y: finalRw.y } : null;
  memory.at = nowMs;

  return fixed;
}

function drawSkeletonOnCtx(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: NormalizedLandmark[] | undefined,
  activeColor: string,
  headColor: string,
  badgeLabel?: string,
): void {
  if (!landmarks || landmarks.length < 27) return;

  ctx.lineWidth = Math.max(3, width * 0.008);
  ctx.lineCap = 'round';
  ctx.strokeStyle = activeColor;

  // Connect head (0) smoothly to shoulder midpoint so upper-body skeleton always reads clearly
  const nose = landmarks[0];
  const ls = landmarks[11];
  const rs = landmarks[12];
  if (
    (nose?.visibility ?? 0) >= 0.3 &&
    (ls?.visibility ?? 0) >= 0.3 &&
    (rs?.visibility ?? 0) >= 0.3
  ) {
    ctx.beginPath();
    ctx.moveTo(nose.x * width, nose.y * height);
    ctx.lineTo(((ls.x + rs.x) * 0.5) * width, ((ls.y + rs.y) * 0.5) * height);
    ctx.stroke();
  }

  for (const [a, b] of UPPER_BODY_CONNECTIONS) {
    const p1 = landmarks[a];
    const p2 = landmarks[b];
    if ((p1?.visibility ?? 0) < 0.25 || (p2?.visibility ?? 0) < 0.25) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.stroke();
  }

  for (const [a, b] of LOWER_BODY_CONNECTIONS) {
    const p1 = landmarks[a];
    const p2 = landmarks[b];
    if ((p1?.visibility ?? 0) < 0.42 || (p2?.visibility ?? 0) < 0.42) continue;
    if (p1.y > 0.99 || p2.y > 0.99) continue;
    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.stroke();
  }

  for (const idx of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26]) {
    const p = landmarks[idx];
    const minVis = idx >= 23 ? 0.42 : 0.25;
    if ((p?.visibility ?? 0) < minVis) continue;
    if (idx >= 23 && p.y > 0.99) continue;
    ctx.fillStyle = idx === 0 ? headColor : '#ffffff';
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, idx === 0 ? 7 : 5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (badgeLabel && landmarks[0] && (landmarks[0].visibility ?? 0) >= 0.2) {
    const bx = landmarks[0].x * width;
    const by = Math.max(18, landmarks[0].y * height - 24);
    ctx.save();
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = 30;
    const h = 20;
    ctx.fillStyle = headColor;
    ctx.beginPath();
    ctx.roundRect(bx - w / 2, by - h / 2, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.fillText(badgeLabel, bx, by + 0.5);
    ctx.restore();
  }
}

interface StickyPoseAnchor {
  x: number;
  y: number;
  width: number;
  at: number;
}

const STICKY_IDENTITY_TTL_MS = 1400;

function extractPoseAnchor(landmarks: NormalizedLandmark[]): {
  x: number;
  y: number;
  width: number;
} {
  const ls = landmarks[11];
  const rs = landmarks[12];
  const lh = landmarks[23];
  const rh = landmarks[24];
  const nose = landmarks[0];

  const hasShoulders = Boolean(ls && rs && (ls.visibility ?? 0) >= 0.2 && (rs.visibility ?? 0) >= 0.2);
  const hasHips = Boolean(lh && rh && (lh.visibility ?? 0) >= 0.2 && (rh.visibility ?? 0) >= 0.2);

  const sx = hasShoulders ? (ls.x + rs.x) * 0.5 : (nose?.x ?? 0.5);
  const sy = hasShoulders ? (ls.y + rs.y) * 0.5 : (nose?.y ?? 0.35) + 0.1;

  const x = hasHips ? (sx + (lh.x + rh.x) * 0.5) * 0.5 : sx;
  const y = hasHips ? (sy + (lh.y + rh.y) * 0.5) * 0.5 : sy + 0.08;
  const width = hasShoulders ? Math.max(0.06, Math.abs(ls.x - rs.x)) : 0.14;

  return { x, y, width };
}

function anchorDistance(
  pose: { x: number; y: number; width: number },
  anchor: StickyPoseAnchor,
): number {
  const dx = (pose.x - anchor.x) * 1.2;
  const dy = pose.y - anchor.y;
  const dw = Math.abs(pose.width - anchor.width) * 0.45;
  return Math.hypot(dx, dy) + dw;
}

export interface PoseSessionController {
  stop: () => void;
  recalibrate: () => void;
  setHighQualityPreview: (enabled: boolean) => void;
  setPreviewEnabled: (enabled: boolean) => void;
}

// Serialize camera open/close globally so fast mode switches on Android never trigger NotReadableError
let pendingCameraRelease: Promise<void> = Promise.resolve();

async function acquireCameraStream(maxPoses: 1 | 2): Promise<MediaStream> {
  await pendingCameraRelease;
  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: 'user',
        width: { ideal: maxPoses === 1 ? 480 : 640 },
        height: { ideal: maxPoses === 1 ? 360 : 480 },
        frameRate: { ideal: 24 },
      },
      audio: false,
    },
    {
      video: { facingMode: 'user' },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];

  let lastErr: unknown = null;
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error('No se pudo abrir la cámara del dispositivo.');
}

function releaseCameraStream(stream: MediaStream | null, videoEl: HTMLVideoElement): void {
  if (stream) {
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Ignore stop errors
      }
    });
  }
  if (videoEl.srcObject) {
    videoEl.srcObject = null;
  }
  // Brief release window so Android camera HAL frees the sensor before any immediate reopen
  pendingCameraRelease = new Promise((r) => window.setTimeout(r, 90));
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
  onAiReady?: () => void;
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
    onAiReady,
    onError,
  } = options;

  let stream: MediaStream | null = null;
  let rafId: number | null = null;
  let stopped = false;
  let hqPreview = highQualityPreview;
  let previewEnabled = enablePreviewFrames;
  let unlockPlayHandler: (() => void) | null = null;

  const detectorP1 = new FullBodyMotionDetector();
  const detectorP2 = new FullBodyMotionDetector();
  let stickyP1: StickyPoseAnchor | null = null;
  let stickyP2: StickyPoseAnchor | null = null;
  const wristMemP1: WristMemory = { l: null, r: null, at: 0 };
  const wristMemP2: WristMemory = { l: null, r: null, at: 0 };

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite acceso a la cámara (usa HTTPS o localhost).');
    }

    // Load MediaPipe AI in parallel with camera stream acquisition (never block video live preview)
    let landmarker: PoseLandmarker | null = null;
    const landmarkerPromise = getPoseLandmarker(maxPoses)
      .then((lm) => {
        if (!stopped) {
          landmarker = lm;
          onAiReady?.();
        }
        return lm;
      })
      .catch(() => null);
    void landmarkerPromise;

    stream = await acquireCameraStream(maxPoses);

    if (stopped) {
      releaseCameraStream(stream, videoEl);
      return {
        stop: () => {},
        recalibrate: () => {},
        setHighQualityPreview: () => {},
        setPreviewEnabled: () => {},
      };
    }

    videoEl.srcObject = stream;
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.muted = true;
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('webkit-playsinline', '');

    try {
      await videoEl.play();
    } catch {
      // Some mobile browsers defer autoplay until metadata or first touch; keep session alive and auto-resume
      unlockPlayHandler = () => {
        if (stopped) return;
        void videoEl.play().catch(() => {});
      };
      videoEl.addEventListener('loadedmetadata', unlockPlayHandler, { once: true });
      window.addEventListener('pointerdown', unlockPlayHandler, { once: true, passive: true });
    }

    if (stopped) {
      releaseCameraStream(stream, videoEl);
      return {
        stop: () => {},
        recalibrate: () => {},
        setHighQualityPreview: () => {},
        setPreviewEnabled: () => {},
      };
    }

    // Camera live immediately!
    onReady?.();

    let lastVideoTime = -1;
    let lastSendMs = 0;
    let lastTelemetryEmitMs = 0;
    let lastPreviewMs = 0;
    let frameCount = 0;
    let fpsWindowStart = performance.now();
    let prevEmitSig = '';
    let prevSkel: Array<{ x: number; y: number }> | undefined;
    let prevSkelP2: Array<{ x: number; y: number }> | undefined;

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 128;
    previewCanvas.height = 72;
    const previewCtx = previewCanvas.getContext('2d');
    const skeletonCtx = canvasEl ? canvasEl.getContext('2d') : null;

    const tick = () => {
      if (stopped) return;

      const now = performance.now();
      if (
        landmarker &&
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
          // Sticky identity tracking so P1 (left/blue) and P2 (right/red) stay locked per child
          const p1Fresh =
            stickyP1 !== null && tsNow - stickyP1.at <= STICKY_IDENTITY_TTL_MS ? stickyP1 : null;
          const p2Fresh =
            stickyP2 !== null && tsNow - stickyP2.at <= STICKY_IDENTITY_TTL_MS ? stickyP2 : null;

          const candidates = rawPoses.map((pose) => ({
            pose,
            anchor: extractPoseAnchor(pose),
          }));

          // If extra background bodies ever appear, keep the 2 closest to known anchors / largest in foreground
          if (candidates.length > 2) {
            candidates.sort((a, b) => {
              const scoreA =
                (p1Fresh ? Math.min(anchorDistance(a.anchor, p1Fresh), 1) : 0) +
                (p2Fresh ? Math.min(anchorDistance(a.anchor, p2Fresh), 1) : 0) -
                a.anchor.width * 1.5;
              const scoreB =
                (p1Fresh ? Math.min(anchorDistance(b.anchor, p1Fresh), 1) : 0) +
                (p2Fresh ? Math.min(anchorDistance(b.anchor, p2Fresh), 1) : 0) -
                b.anchor.width * 1.5;
              return scoreA - scoreB;
            });
            candidates.length = 2;
          }

          if (candidates.length === 2) {
            const [c0, c1] = candidates;
            const sepX = Math.abs(c0.anchor.x - c1.anchor.x);
            if (p1Fresh && p2Fresh && sepX < 0.22) {
              const cost01 =
                anchorDistance(c0.anchor, p1Fresh) + anchorDistance(c1.anchor, p2Fresh);
              const cost10 =
                anchorDistance(c1.anchor, p1Fresh) + anchorDistance(c0.anchor, p2Fresh);
              if (cost01 <= cost10) {
                p1Landmarks = c0.pose;
                p2Landmarks = c1.pose;
              } else {
                p1Landmarks = c1.pose;
                p2Landmarks = c0.pose;
              }
            } else if (sepX >= 0.22) {
              // Clearly side-by-side: always keep viewer-left -> P1, viewer-right -> P2
              if (c0.anchor.x <= c1.anchor.x) {
                p1Landmarks = c0.pose;
                p2Landmarks = c1.pose;
              } else {
                p1Landmarks = c1.pose;
                p2Landmarks = c0.pose;
              }
            } else if (p1Fresh) {
              const d0 = anchorDistance(c0.anchor, p1Fresh);
              const d1 = anchorDistance(c1.anchor, p1Fresh);
              if (d0 <= d1) {
                p1Landmarks = c0.pose;
                p2Landmarks = c1.pose;
              } else {
                p1Landmarks = c1.pose;
                p2Landmarks = c0.pose;
              }
            } else if (p2Fresh) {
              const d0 = anchorDistance(c0.anchor, p2Fresh);
              const d1 = anchorDistance(c1.anchor, p2Fresh);
              if (d0 <= d1) {
                p2Landmarks = c0.pose;
                p1Landmarks = c1.pose;
              } else {
                p2Landmarks = c1.pose;
                p1Landmarks = c0.pose;
              }
            } else {
              // Fresh start: always pair leftmost -> P1, rightmost -> P2 (never drop either pose)
              if (c0.anchor.x <= c1.anchor.x) {
                p1Landmarks = c0.pose;
                p2Landmarks = c1.pose;
              } else {
                p1Landmarks = c1.pose;
                p2Landmarks = c0.pose;
              }
            }
          } else if (candidates.length === 1) {
            const [c0] = candidates;
            if (p1Fresh && p2Fresh) {
              const d1 = anchorDistance(c0.anchor, p1Fresh);
              const d2 = anchorDistance(c0.anchor, p2Fresh);
              if (Math.min(d1, d2) < 0.48) {
                if (d1 <= d2) p1Landmarks = c0.pose;
                else p2Landmarks = c0.pose;
              } else if (c0.anchor.x < 0.5) {
                p1Landmarks = c0.pose;
              } else {
                p2Landmarks = c0.pose;
              }
            } else if (p1Fresh) {
              if (anchorDistance(c0.anchor, p1Fresh) < 0.46 || c0.anchor.x < 0.55) {
                p1Landmarks = c0.pose;
              } else {
                p2Landmarks = c0.pose;
              }
            } else if (p2Fresh) {
              if (anchorDistance(c0.anchor, p2Fresh) < 0.46 || c0.anchor.x > 0.45) {
                p2Landmarks = c0.pose;
              } else {
                p1Landmarks = c0.pose;
              }
            } else {
              if (c0.anchor.x < 0.5) p1Landmarks = c0.pose;
              else p2Landmarks = c0.pose;
            }
          }

          if (p1Landmarks) {
            const a1 = extractPoseAnchor(p1Landmarks);
            stickyP1 = stickyP1
              ? {
                  x: stickyP1.x * 0.45 + a1.x * 0.55,
                  y: stickyP1.y * 0.45 + a1.y * 0.55,
                  width: stickyP1.width * 0.65 + a1.width * 0.35,
                  at: tsNow,
                }
              : { ...a1, at: tsNow };
          }
          if (p2Landmarks) {
            const a2 = extractPoseAnchor(p2Landmarks);
            stickyP2 = stickyP2
              ? {
                  x: stickyP2.x * 0.45 + a2.x * 0.55,
                  y: stickyP2.y * 0.45 + a2.y * 0.55,
                  width: stickyP2.width * 0.65 + a2.width * 0.35,
                  at: tsNow,
                }
              : { ...a2, at: tsNow };
          }
        }

        if (p1Landmarks) {
          p1Landmarks = sanitizeMirroredPose(p1Landmarks, wristMemP1, tsNow);
        }
        if (p2Landmarks) {
          p2Landmarks = sanitizeMirroredPose(p2Landmarks, wristMemP2, tsNow);
        }

        const p1Packet = detectorP1.process(p1Landmarks, tsNow);
        p1Packet.playerSlot = playerSlot;

        if (maxPoses === 2) {
          const p2Packet = detectorP2.process(p2Landmarks, tsNow);
          p1Packet.p2 = {
            calibrated: p2Packet.calibrated,
            calibrationProgress: p2Packet.calibrationProgress,
            calibrationStatus: p2Packet.calibrationStatus,
            lane: p2Packet.lane,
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
            // Subtle center guide ticks (kids stay tracked by sticky identity even if arms cross center)
            skeletonCtx.save();
            skeletonCtx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
            skeletonCtx.lineWidth = 2;
            skeletonCtx.setLineDash([6, 8]);
            skeletonCtx.beginPath();
            skeletonCtx.moveTo(canvasEl.width / 2, 12);
            skeletonCtx.lineTo(canvasEl.width / 2, 54);
            skeletonCtx.moveTo(canvasEl.width / 2, canvasEl.height - 54);
            skeletonCtx.lineTo(canvasEl.width / 2, canvasEl.height - 12);
            skeletonCtx.stroke();
            skeletonCtx.restore();

            drawSkeletonOnCtx(skeletonCtx, canvasEl.width, canvasEl.height, p1Landmarks, '#38bdf8', '#60a5fa', 'J1');
            drawSkeletonOnCtx(skeletonCtx, canvasEl.width, canvasEl.height, p2Landmarks, '#fb7185', '#f87171', 'J2');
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

        // Skip redundant telemetry packets when ALL tracked players are stationary (send >= 10Hz heartbeat)
        const sig = `${p1Packet.calibrated ? 1 : 0}:${p1Packet.primaryAction}:${p1Packet.lane ?? ''}:${p1Packet.jumpSeq}:${p1Packet.p2?.primaryAction ?? ''}:${p1Packet.p2?.lane ?? ''}:${p1Packet.p2?.jumpSeq ?? ''}:${p1Packet.p2?.calibrated ? 1 : 0}`;
        let maxSkelDelta = p1Packet.skeleton || p1Packet.p2?.skeleton ? 0 : 1;
        if (p1Packet.skeleton && prevSkel && p1Packet.skeleton.length === prevSkel.length) {
          for (let i = 0; i < p1Packet.skeleton.length; i++) {
            const dx = Math.abs(p1Packet.skeleton[i].x - prevSkel[i].x);
            const dy = Math.abs(p1Packet.skeleton[i].y - prevSkel[i].y);
            if (dx > maxSkelDelta) maxSkelDelta = dx;
            if (dy > maxSkelDelta) maxSkelDelta = dy;
          }
        } else if (Boolean(p1Packet.skeleton) !== Boolean(prevSkel)) {
          maxSkelDelta = 1;
        }
        if (p1Packet.p2?.skeleton && prevSkelP2 && p1Packet.p2.skeleton.length === prevSkelP2.length) {
          for (let i = 0; i < p1Packet.p2.skeleton.length; i++) {
            const dx = Math.abs(p1Packet.p2.skeleton[i].x - prevSkelP2[i].x);
            const dy = Math.abs(p1Packet.p2.skeleton[i].y - prevSkelP2[i].y);
            if (dx > maxSkelDelta) maxSkelDelta = dx;
            if (dy > maxSkelDelta) maxSkelDelta = dy;
          }
        } else if (Boolean(p1Packet.p2?.skeleton) !== Boolean(prevSkelP2)) {
          maxSkelDelta = 1;
        }
        const isStationary =
          sig === prevEmitSig &&
          maxSkelDelta < 0.0008 &&
          p1Packet.calibrated &&
          p1Packet.primaryAction === 'IDLE' &&
          (!p1Packet.p2 || (p1Packet.p2.calibrated && p1Packet.p2.primaryAction === 'IDLE'));

        if (!isStationary || now - lastTelemetryEmitMs >= 100) {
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
          if (p1Packet.p2?.skeleton) {
            if (!prevSkelP2 || prevSkelP2.length !== p1Packet.p2.skeleton.length) {
              prevSkelP2 = p1Packet.p2.skeleton.map((pt) => ({ x: pt.x, y: pt.y }));
            } else {
              for (let i = 0; i < p1Packet.p2.skeleton.length; i++) {
                prevSkelP2[i].x = p1Packet.p2.skeleton[i].x;
                prevSkelP2[i].y = p1Packet.p2.skeleton[i].y;
              }
            }
          } else {
            prevSkelP2 = undefined;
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
      if (unlockPlayHandler) {
        videoEl.removeEventListener('loadedmetadata', unlockPlayHandler);
        window.removeEventListener('pointerdown', unlockPlayHandler);
        unlockPlayHandler = null;
      }
      releaseCameraStream(stream, videoEl);
      stream = null;
    },
    recalibrate: () => {
      stickyP1 = null;
      stickyP2 = null;
      wristMemP1.l = null;
      wristMemP1.r = null;
      wristMemP1.at = 0;
      wristMemP2.l = null;
      wristMemP2.r = null;
      wristMemP2.at = 0;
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
