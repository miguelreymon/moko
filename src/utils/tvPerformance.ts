import * as THREE from 'three';

export type PerformanceTier = 'tv-low' | 'balanced' | 'high';
export type GraphicsQualityMode = 'toon-ink' | 'ultra-pbr';

export type CartoonMaterial =
  | THREE.MeshStandardMaterial
  | THREE.MeshPhongMaterial
  | THREE.MeshLambertMaterial
  | THREE.MeshToonMaterial;

const GRAPHICS_QUALITY_STORAGE_KEY = 'moko_graphics_quality_v1';

let cachedIsSoftwareGl: boolean | null = null;
let cachedIsLowEndTvGpu: boolean | null = null;
let cachedToonGrad: THREE.DataTexture | null = null;

const SMART_TV_UA_RE =
  /SmartTV|SMART-TV|Tizen|Web0S|webOS|WebOS|NetCast|BRAVIA|Android TV|AndroidTV|AFT[A-Z0-9]+|CrKey|Roku|HbbTV|Viera|Hisense|Philips|Toshiba|AQUOS|MiTV|VIDAA|GoogleTV|Google TV|Shield|FireTV|Vizio|LG Browser|NetTV|TCL|Skyworth|WhaleTV|WhaleOS|Coolita|Vestel|Telefunken|Grundig|Panasonic|Titan|MStar|Amlogic|Zeasn|Opera TV|Maple|Orsay|Large Screen|TV Safari|\bTV\b/i;

const SOFTWARE_GL_RE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;
const LOW_END_TV_GPU_RE =
  /Mali-4|Mali-T|Mali-G31|Mali-G51|Mali-G52|Mali-G57|Mali-G610|PowerVR|VideoCore|Vivante|Imagination|IMG |BXS-|MediaTek|Realtek|Adreno \(TM\) [345]/i;

export function getAutoDefaultGraphicsQuality(): GraphicsQualityMode {
  const { isSoftwareGl, isLowEndGpu } = probeWebGlRenderer();
  if (isSmartTvBrowser() || isSoftwareGl || isLowEndGpu) {
    return 'toon-ink';
  }
  return 'ultra-pbr';
}

export function getGraphicsQuality(): GraphicsQualityMode {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY)
        : null;
    if (raw === 'ultra-pbr') return 'ultra-pbr';
    if (raw === 'toon-ink') return 'toon-ink';
  } catch {
    // Ignore storage access errors on locked-down TV browsers
  }
  return getAutoDefaultGraphicsQuality();
}

export function setGraphicsQuality(mode: GraphicsQualityMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isToonInkQuality(): boolean {
  return getGraphicsQuality() === 'toon-ink';
}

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

export function isSmartTvBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (SMART_TV_UA_RE.test(ua)) return true;
  // Many embedded TV WebViews report generic Linux/Android without touch & with <=4 CPU cores
  const noTouch = (navigator.maxTouchPoints ?? 0) === 0;
  const lowCores =
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency > 0 &&
    navigator.hardwareConcurrency <= 4;
  return noTouch && lowCores && /Android|Linux/i.test(ua) && !/Win|Mac|X11.*Ubuntu/i.test(ua);
}

/**
 * Keeps full native crispness (no blur / no DPR < 1 downgrade).
 */
export function applySmartTvOptimizations(): boolean {
  if (typeof document !== 'undefined') {
    document.body.classList.remove('is-smart-tv');
  }
  return isSmartTvBrowser();
}

function probeWebGlRenderer(): { isSoftwareGl: boolean; isLowEndGpu: boolean } {
  if (cachedIsSoftwareGl !== null && cachedIsLowEndTvGpu !== null) {
    return { isSoftwareGl: cachedIsSoftwareGl, isLowEndGpu: cachedIsLowEndTvGpu };
  }
  if (typeof document === 'undefined') {
    cachedIsSoftwareGl = false;
    cachedIsLowEndTvGpu = false;
    return { isSoftwareGl: false, isLowEndGpu: false };
  }
  try {
    const probe = document.createElement('canvas');
    const gl = (probe.getContext('webgl2') ||
      probe.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedIsSoftwareGl = false;
      cachedIsLowEndTvGpu = false;
      return { isSoftwareGl: false, isLowEndGpu: false };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    let isSoft = false;
    let isLowGpu = false;
    if (ext) {
      const rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
      isSoft = SOFTWARE_GL_RE.test(rendererName);
      isLowGpu = LOW_END_TV_GPU_RE.test(rendererName);
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = isSoft;
    cachedIsLowEndTvGpu = isLowGpu;
    return { isSoftwareGl: isSoft, isLowEndGpu: isLowGpu };
  } catch {
    cachedIsSoftwareGl = false;
    cachedIsLowEndTvGpu = false;
    return { isSoftwareGl: false, isLowEndGpu: false };
  }
}

export function detectSoftwareWebGL(): boolean {
  return probeWebGlRenderer().isSoftwareGl;
}

export function detectLowEndTvGpu(): boolean {
  return probeWebGlRenderer().isLowEndGpu;
}

export function isExplicitUltraPbr(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY) === 'ultra-pbr'
    );
  } catch {
    return false;
  }
}

export function getPerformanceTier(): PerformanceTier {
  if (isToonInkQuality()) return 'tv-low';
  if (isExplicitUltraPbr()) return 'high';
  const { isSoftwareGl, isLowEndGpu } = probeWebGlRenderer();
  return isSmartTvBrowser() || isSoftwareGl || isLowEndGpu ? 'tv-low' : 'high';
}

export function isTvPerfMode(): boolean {
  return getPerformanceTier() === 'tv-low';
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
    anisotropy: useLightGpuProfile ? 2 : 16,
    maxInternalWidth:
      forcedUltra ? 3840 : isTv || isSoftwareGl || isLowEndGpu ? 1280 : useLightGpuProfile ? 1920 : 3840,
    maxInternalHeight:
      forcedUltra ? 2160 : isTv || isSoftwareGl || isLowEndGpu ? 720 : useLightGpuProfile ? 1080 : 2160,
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
 * Preserved API: never degrades WebGL pixelRatio during gameplay so 3D graphics stay at maximum quality.
 */
export class AdaptiveResolutionScaler {
  constructor(
    _renderer: THREE.WebGLRenderer,
    _basePixelRatio: number,
    _minScale = 1,
    _onDowngrade?: () => void,
  ) {}

  public recordFrame(_dtMs: number): void {
    // Full maximum resolution locked; no runtime downgrade.
  }
}
