import type { AnimationConfigWithData } from 'lottie-web';
import lottieLightCanvas from 'lottie-web/build/player/lottie_light_canvas';
import * as THREE from 'three';

export interface LottieSpriteSequence {
  frames: THREE.CanvasTexture[];
  fps: number;
}

interface RawLottieJson {
  fr?: number;
  ip?: number;
  op?: number;
  w?: number;
  h?: number;
  layers?: unknown[];
  assets?: unknown[];
}

const BOMB_ASSET_URL = '/assets/aistudio/bomb__1__a5f09612.json';
const EXPLOSION_ASSET_URL = '/assets/aistudio/Cartoon_explosion_a5a31a6c.json';

const rawJsonCache = new Map<string, RawLottieJson>();

async function fetchLottieJson(url: string): Promise<RawLottieJson> {
  const cached = rawJsonCache.get(url);
  if (cached) return cached;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch Lottie JSON: ${url} (${res.status})`);
  }
  const json = (await res.json()) as RawLottieJson;
  rawJsonCache.set(url, json);
  return json;
}

function makeCanvasTextureFromCanvas(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function renderFallbackBombTexture(size: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const cx = size * 0.48;
    const cy = size * 0.56;
    const r = size * 0.27;

    // Outer purple bomb body matching bomb__1__a5f09612.json (#443079 / #2f2253)
    const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.15, cx, cy, r);
    grad.addColorStop(0, '#5B439E');
    grad.addColorStop(0.6, '#443079');
    grad.addColorStop(1, '#2F2253');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Specular highlight
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.36, cy - r * 0.36, r * 0.2, r * 0.12, -0.65, 0, Math.PI * 2);
    ctx.fill();

    // Cap & fuse
    ctx.fillStyle = '#2F2253';
    ctx.beginPath();
    ctx.roundRect(cx - r * 0.34, cy - r * 1.12, r * 0.55, r * 0.25, 6);
    ctx.fill();

    ctx.strokeStyle = '#18181B';
    ctx.lineWidth = Math.max(3, size * 0.032);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.05, cy - r * 1.1);
    ctx.quadraticCurveTo(cx + r * 0.12, cy - r * 1.48, cx + r * 0.38, cy - r * 1.42);
    ctx.stroke();

    // Glowing spark (#ff9600 / #ffff31)
    ctx.fillStyle = '#FF9600';
    ctx.beginPath();
    ctx.arc(cx + r * 0.42, cy - r * 1.42, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFF31';
    ctx.beginPath();
    ctx.arc(cx + r * 0.42, cy - r * 1.42, r * 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  return makeCanvasTextureFromCanvas(c);
}

function renderFallbackExplosionFrames(size: number): THREE.CanvasTexture[] {
  const colors = ['#FFF5AB', '#FFDE17', '#F47A21', '#E5451A'];
  const frames: THREE.CanvasTexture[] = [];
  const total = 10;

  for (let f = 0; f < total; f++) {
    const t = f / (total - 1);
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (ctx) {
      const cx = size * 0.5;
      const cy = size * 0.5;
      const scale = 0.28 + Math.sin(Math.min(1, t * 1.15) * (Math.PI / 2)) * 0.68;
      const alpha = t > 0.68 ? Math.max(0, 1 - (t - 0.68) / 0.32) : 1;
      ctx.globalAlpha = alpha;

      // Orange clouds + yellow starburst
      for (let ring = 3; ring >= 0; ring--) {
        const radius = size * 0.42 * scale * (0.45 + ring * 0.18);
        ctx.fillStyle = colors[ring];
        ctx.beginPath();
        const spikes = 12;
        for (let i = 0; i < spikes * 2; i++) {
          const ang = (i / (spikes * 2)) * Math.PI * 2 + ring * 0.22;
          const r = i % 2 === 0 ? radius : radius * 0.62;
          const x = cx + Math.cos(ang) * r;
          const y = cy + Math.sin(ang) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    frames.push(makeCanvasTextureFromCanvas(c));
  }
  return frames;
}

function bakeLottieFramesToTextures(
  json: RawLottieJson,
  frameSize: number,
  maxFrames: number,
): LottieSpriteSequence {
  const ip = typeof json.ip === 'number' ? json.ip : 0;
  const op = typeof json.op === 'number' ? json.op : 20;
  const fps = typeof json.fr === 'number' && json.fr > 0 ? json.fr : 25;
  const span = Math.max(1, Math.round(op - ip));
  const frameCount = Math.max(1, Math.min(maxFrames, span));

  const scratch = document.createElement('canvas');
  scratch.width = frameSize;
  scratch.height = frameSize;
  const scratchCtx = scratch.getContext('2d');
  if (!scratchCtx) {
    throw new Error('2D context unavailable for Lottie baking');
  }

  // Deep clone so lottie-web mutating animationData never pollutes the raw cache
  const clonedData = JSON.parse(JSON.stringify(json)) as Record<string, unknown>;

  const animConfig: Omit<AnimationConfigWithData<'canvas'>, 'container'> = {
    renderer: 'canvas',
    loop: false,
    autoplay: false,
    animationData: clonedData,
    rendererSettings: {
      context: scratchCtx,
      clearCanvas: true,
      dpr: 1,
      preserveAspectRatio: 'xMidYMid meet',
    },
  };

  const anim = lottieLightCanvas.loadAnimation<'canvas'>(
    animConfig as AnimationConfigWithData<'canvas'>,
  );

  const textures: THREE.CanvasTexture[] = [];
  try {
    for (let i = 0; i < frameCount; i++) {
      const targetFrame = ip + (i / frameCount) * span;
      scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
      scratchCtx.clearRect(0, 0, frameSize, frameSize);
      anim.goToAndStop(targetFrame, true);

      const frameCanvas = document.createElement('canvas');
      frameCanvas.width = frameSize;
      frameCanvas.height = frameSize;
      const fCtx = frameCanvas.getContext('2d');
      if (fCtx) {
        fCtx.drawImage(scratch, 0, 0);
      }
      textures.push(makeCanvasTextureFromCanvas(frameCanvas));
    }
  } finally {
    anim.destroy();
  }

  return {
    frames: textures,
    fps: fps * (frameCount / span),
  };
}

export interface BombAndExplosionSpriteBundle {
  bombFallback: THREE.CanvasTexture;
  explosionFallback: THREE.CanvasTexture[];
  loadLottieSequences: (
    bombSize: number,
    explosionSize: number,
    isDisposed: () => boolean,
  ) => Promise<{
    bomb: LottieSpriteSequence | null;
    explosion: LottieSpriteSequence | null;
  }>;
}

export function createBombAndExplosionSpriteBundle(
  bombFallbackSize = 128,
  explosionFallbackSize = 160,
): BombAndExplosionSpriteBundle {
  const bombFallback = renderFallbackBombTexture(bombFallbackSize);
  const explosionFallback = renderFallbackExplosionFrames(explosionFallbackSize);

  const loadLottieSequences = async (
    bombSize: number,
    explosionSize: number,
    isDisposed: () => boolean,
  ): Promise<{
    bomb: LottieSpriteSequence | null;
    explosion: LottieSpriteSequence | null;
  }> => {
    try {
      const [bombJson, explosionJson] = await Promise.all([
        fetchLottieJson(BOMB_ASSET_URL),
        fetchLottieJson(EXPLOSION_ASSET_URL),
      ]);
      if (isDisposed()) return { bomb: null, explosion: null };

      const maxBombFrames = bombSize <= 112 ? 12 : 21;
      const maxExplosionFrames = explosionSize <= 144 ? 12 : 20;

      const bomb = bakeLottieFramesToTextures(bombJson, bombSize, maxBombFrames);
      if (isDisposed()) {
        for (const t of bomb.frames) t.dispose();
        return { bomb: null, explosion: null };
      }

      const explosion = bakeLottieFramesToTextures(explosionJson, explosionSize, maxExplosionFrames);
      if (isDisposed()) {
        for (const t of bomb.frames) t.dispose();
        for (const t of explosion.frames) t.dispose();
        return { bomb: null, explosion: null };
      }

      return { bomb, explosion };
    } catch {
      return { bomb: null, explosion: null };
    }
  };

  return {
    bombFallback,
    explosionFallback,
    loadLottieSequences,
  };
}
