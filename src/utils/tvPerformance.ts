import type * as THREE from 'three';

export type PerformanceTier = 'tv-low' | 'balanced' | 'high';

let cachedIsSoftwareGl: boolean | null = null;
let cachedTier: PerformanceTier | null = null;

const SMART_TV_UA_RE =
  /SmartTV|SMART-TV|Tizen|Web0S|webOS|NetCast|BRAVIA|Android TV|AFT[A-Z0-9]+|CrKey|Roku|HbbTV|Viera|Hisense|Philips|Toshiba|AQUOS|MiTV|VIDAA|GoogleTV|Shield|FireTV/i;

export function isSmartTvBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return SMART_TV_UA_RE.test(navigator.userAgent || '');
}

export function detectSoftwareWebGL(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') {
    cachedIsSoftwareGl = false;
    return false;
  }
  try {
    const probe = document.createElement('canvas');
    const gl = (probe.getContext('webgl2') ||
      probe.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      cachedIsSoftwareGl = false;
      return false;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    let result = false;
    if (ext) {
      const rendererName = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
      result = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = result;
    return result;
  } catch {
    cachedIsSoftwareGl = false;
    return false;
  }
}

export function getPerformanceTier(): PerformanceTier {
  if (cachedTier) return cachedTier;

  if (detectSoftwareWebGL() || isSmartTvBrowser()) {
    cachedTier = 'tv-low';
    return cachedTier;
  }

  if (typeof navigator !== 'undefined') {
    const cores = navigator.hardwareConcurrency ?? 8;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    const isTouchMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)')?.matches || window.innerWidth < 900);

    if (cores <= 4 || mem <= 4) {
      cachedTier = 'tv-low';
      return cachedTier;
    }
    if (isTouchMobile || cores <= 6) {
      cachedTier = 'balanced';
      return cachedTier;
    }
  }

  cachedTier = 'high';
  return cachedTier;
}

export function getThreeRenderConfig(): {
  tier: PerformanceTier;
  isSoftwareGl: boolean;
  isTv: boolean;
  antialias: boolean;
  pixelRatio: number;
  shadows: boolean;
  useEnvMap: boolean;
  useACES: boolean;
} {
  const tier = getPerformanceTier();
  const isSoftwareGl = detectSoftwareWebGL();
  const isTv = isSmartTvBrowser();
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  return {
    tier,
    isSoftwareGl,
    isTv,
    antialias: true,
    pixelRatio: Math.min(rawDpr, 2),
    shadows: true,
    useEnvMap: true,
    useACES: true,
  };
}

/**
 * Kept as a no-op so 3D scenes preserve their full native resolution and quality.
 */
export class AdaptiveResolutionScaler {
  constructor(
    _renderer: THREE.WebGLRenderer,
    _basePixelRatio: number,
    _minScale = 1,
    _onDowngrade?: () => void,
  ) {}

  public recordFrame(_dtMs: number): void {
    // Resolution lock: preserve full crisp 3D quality.
  }
}
