import * as THREE from 'three';
import { installGlobalToonInkPipeline } from '../three/tvToonInkPipeline';
import {
  applySmartTvOptimizations,
  detectLowEndTvGpu,
  detectSoftwareWebGL,
  getAutoDefaultGraphicsQuality,
  getGraphicsQuality,
  getPerformanceTier,
  isExplicitUltraPbr,
  isSmartTvBrowser,
  isToonInkQuality,
  isTvPerfMode,
  probeWebGlRenderer,
  setGraphicsQuality,
  type GraphicsQualityMode,
  type PerformanceTier,
} from './deviceProfile';

export {
  applySmartTvOptimizations,
  detectLowEndTvGpu,
  detectSoftwareWebGL,
  getAutoDefaultGraphicsQuality,
  getGraphicsQuality,
  getPerformanceTier,
  isExplicitUltraPbr,
  isSmartTvBrowser,
  isToonInkQuality,
  isTvPerfMode,
  setGraphicsQuality,
  type GraphicsQualityMode,
  type PerformanceTier,
};

export type CartoonMaterial =
  | THREE.MeshStandardMaterial
  | THREE.MeshPhongMaterial
  | THREE.MeshLambertMaterial
  | THREE.MeshToonMaterial;

let cachedToonGrad: THREE.DataTexture | null = null;

export function getSharedToonGradient(): THREE.DataTexture {
  if (cachedToonGrad) return cachedToonGrad;
  const gradColors = new Uint8Array([95, 185, 255]);
  const tex = new THREE.DataTexture(gradColors, 3, 1, THREE.RedFormat);
  tex.unpackAlignment = 1;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedToonGrad = tex;
  return tex;
}

/**
 * Freezes transform matrices on static 3D world props so Three.js does not
 * recompute hundreds of unchanged 4x4 matrices on CPU every frame.
 */
export function freezeStaticHierarchy(
  root: THREE.Object3D,
  keepRootDynamic = false,
): void {
  root.traverse((obj) => {
    if (keepRootDynamic && obj === root) return;
    obj.updateMatrix();
    obj.matrixAutoUpdate = false;
  });
}

export interface ThreeRenderConfig {
  tier: PerformanceTier;
  toonInk: boolean;
  isSoftwareGl: boolean;
  isTv: boolean;
  antialias: boolean;
  pixelRatio: number;
  shadows: boolean;
  useEnvMap: boolean;
  useACES: boolean;
  bloom: boolean;
  msaaSamples: number;
  anisotropy: number;
  maxInternalWidth: number;
  maxInternalHeight: number;
}

export function getThreeRenderConfig(): ThreeRenderConfig {
  const { isSoftwareGl, isLowEndGpu } = probeWebGlRenderer();
  const isTv = isSmartTvBrowser();
  const toonInk = isToonInkQuality();
  const forcedUltra = isExplicitUltraPbr();
  const useLightGpuProfile = forcedUltra
    ? false
    : toonInk || isTv || isSoftwareGl || isLowEndGpu;
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  // Smart TV GPUs (Mali-G31/G52, PowerVR, MediaTek) struggle with 1080p+ fill-rate.
  // Rendering at 1024x576 internally and letting the TV hardware scaler upscale to 1080p/4K
  // keeps gameplay crisp while cutting fragment shader load by >40% compared to 720p/1080p.
  const maxInternalWidth = forcedUltra
    ? 3840
    : isTv || isLowEndGpu
      ? 1024
      : isSoftwareGl
        ? 1280
        : useLightGpuProfile
          ? 1280
          : 3840;
  const maxInternalHeight = forcedUltra
    ? 2160
    : isTv || isLowEndGpu
      ? 576
      : isSoftwareGl
        ? 720
        : useLightGpuProfile
          ? 720
          : 2160;

  return {
    tier: useLightGpuProfile ? 'tv-low' : 'high',
    toonInk,
    isSoftwareGl,
    isTv,
    antialias: !useLightGpuProfile,
    pixelRatio: useLightGpuProfile ? 1 : Math.min(Math.max(rawDpr, 1.5), 2.0),
    shadows: !useLightGpuProfile,
    useEnvMap: !useLightGpuProfile,
    useACES: !useLightGpuProfile,
    bloom: !useLightGpuProfile,
    msaaSamples: useLightGpuProfile ? 0 : 2,
    anisotropy: useLightGpuProfile ? 1 : 16,
    maxInternalWidth,
    maxInternalHeight,
  };
}

export function getMaxTextureAnisotropy(renderer: THREE.WebGLRenderer): number {
  return getPerformanceTier() === 'tv-low'
    ? 1
    : Math.min(16, renderer.capabilities.getMaxAnisotropy());
}

/**
 * Resilient WebGLRenderer factory for Smart TVs & embedded browsers:
 * falls back automatically if high-performance / antialias / alpha hints are rejected.
 */
export function createSafeWebGLRenderer(options: {
  alpha?: boolean;
  antialias?: boolean;
  stencil?: boolean;
  powerPreference?: WebGLPowerPreference;
}): THREE.WebGLRenderer {
  installGlobalToonInkPipeline(getSharedToonGradient);
  const cfg = getThreeRenderConfig();
  const wantAlpha = options.alpha ?? false;
  const wantAntialias = options.antialias ?? cfg.antialias;
  const wantStencil = options.stencil ?? false;
  const wantPower: WebGLPowerPreference =
    options.powerPreference ?? (cfg.tier === 'high' ? 'high-performance' : 'default');

  const attempts: THREE.WebGLRendererParameters[] = [
    {
      alpha: wantAlpha,
      antialias: wantAntialias,
      stencil: wantStencil,
      powerPreference: wantPower,
    },
    {
      alpha: wantAlpha,
      antialias: false,
      stencil: false,
      failIfMajorPerformanceCaveat: false,
    },
    {
      alpha: false,
      antialias: false,
      stencil: false,
      failIfMajorPerformanceCaveat: false,
    },
  ];

  let lastErr: unknown;
  for (const params of attempts) {
    try {
      return new THREE.WebGLRenderer(params);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('No se pudo inicializar WebGLRenderer');
}

/**
 * Returns MeshToonMaterial in global Toon+Ink mode (default for Smart TVs),
 * full PBR MeshStandardMaterial on desktop Ultra PBR mode,
 * or fast Phong/Lambert fallback on low-end GPUs.
 */
export function createCartoonMaterial(
  params: THREE.MeshStandardMaterialParameters,
): CartoonMaterial {
  if (isToonInkQuality()) {
    return new THREE.MeshToonMaterial({
      color: params.color,
      map: params.map ?? undefined,
      gradientMap: getSharedToonGradient(),
      emissive: params.emissive,
      emissiveMap: params.emissiveMap ?? undefined,
      emissiveIntensity: params.emissiveIntensity,
      transparent: params.transparent,
      opacity: params.opacity,
      depthWrite: params.depthWrite,
      alphaTest: params.alphaTest,
      side: params.side,
      vertexColors: params.vertexColors,
    });
  }

  if (getPerformanceTier() === 'high') {
    return new THREE.MeshStandardMaterial(params);
  }

  const roughness = params.roughness ?? 0.5;
  const metalness = params.metalness ?? 0;

  if (roughness >= 0.58 && metalness < 0.15) {
    return new THREE.MeshLambertMaterial({
      color: params.color,
      map: params.map ?? undefined,
      emissive: params.emissive,
      emissiveMap: params.emissiveMap ?? undefined,
      emissiveIntensity: params.emissiveIntensity,
      transparent: params.transparent,
      opacity: params.opacity,
      depthWrite: params.depthWrite,
      alphaTest: params.alphaTest,
      side: params.side,
      flatShading: params.flatShading,
    });
  }

  const shininess = Math.round((1 - Math.min(0.95, roughness)) * 88 + 14);
  const specularHex = metalness >= 0.35 ? 0x999999 : 0x3b3b3b;

  return new THREE.MeshPhongMaterial({
    color: params.color,
    map: params.map ?? undefined,
    emissive: params.emissive,
    emissiveMap: params.emissiveMap ?? undefined,
    emissiveIntensity: params.emissiveIntensity,
    shininess,
    specular: specularHex,
    transparent: params.transparent,
    opacity: params.opacity,
    depthWrite: params.depthWrite,
    alphaTest: params.alphaTest,
    side: params.side,
    flatShading: params.flatShading,
  });
}

export function computeCappedRenderSize(
  clientWidth: number,
  clientHeight: number,
  maxWidth = 3840,
  maxHeight = 2160,
): { width: number; height: number } {
  const w = Math.max(1, Math.round(clientWidth));
  const h = Math.max(1, Math.round(clientHeight));
  const scale = Math.min(1, maxWidth / w, maxHeight / h);
  return {
    width: Math.max(240, Math.round(w * scale)),
    height: Math.max(180, Math.round(h * scale)),
  };
}

/**
 * Dynamic resolution scaler active ONLY on Smart TV / tv-low devices.
 * On Desktop / YouTube Ultra 4K it remains a no-op so exported video and PC visuals stay locked at maximum quality.
 */
export class AdaptiveResolutionScaler {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly basePixelRatio: number;
  private readonly minScale: number;
  private readonly onDowngrade?: () => void;
  private readonly active: boolean;
  private currentScale = 1;
  private emaFrameMs = 16.7;
  private sampleFrames = 0;
  private cooldownFrames = 45;
  private notifiedDowngrade = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    basePixelRatio: number,
    minScale = 0.78,
    onDowngrade?: () => void,
  ) {
    this.renderer = renderer;
    this.basePixelRatio = basePixelRatio;
    this.minScale = Math.max(0.65, Math.min(1, minScale));
    this.onDowngrade = onDowngrade;
    this.active = isTvPerfMode() && this.minScale < 0.99;
  }

  public recordFrame(dtMs: number): void {
    if (!this.active) return;
    if (!Number.isFinite(dtMs) || dtMs <= 1 || dtMs > 250) return;

    this.emaFrameMs = this.emaFrameMs * 0.9 + dtMs * 0.1;
    this.sampleFrames++;
    if (this.cooldownFrames > 0) {
      this.cooldownFrames--;
      return;
    }
    if (this.sampleFrames < 24) return;

    if (this.emaFrameMs > 28 && this.currentScale > this.minScale + 0.01) {
      this.currentScale = Math.max(this.minScale, +(this.currentScale - 0.08).toFixed(2));
      this.renderer.setPixelRatio(this.basePixelRatio * this.currentScale);
      this.cooldownFrames = 60;
      if (!this.notifiedDowngrade && this.onDowngrade) {
        this.notifiedDowngrade = true;
        this.onDowngrade();
      }
    } else if (this.emaFrameMs < 18.5 && this.currentScale < 0.99) {
      this.currentScale = Math.min(1, +(this.currentScale + 0.06).toFixed(2));
      this.renderer.setPixelRatio(this.basePixelRatio * this.currentScale);
      this.cooldownFrames = 90;
    }
  }
}
