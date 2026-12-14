import type * as THREE from 'three';

export type PerformanceTier = 'tv-low' | 'balanced' | 'high';

let cachedIsSoftwareGl: boolean | null = null;

const SMART_TV_UA_RE =
  /SmartTV|SMART-TV|Tizen|Web0S|webOS|WebOS|NetCast|BRAVIA|Android TV|AndroidTV|AFT[A-Z0-9]+|CrKey|Roku|HbbTV|Viera|Hisense|Philips|Toshiba|AQUOS|MiTV|VIDAA|GoogleTV|Google TV|Shield|FireTV|Vizio|LG Browser|NetTV|TCL|Skyworth/i;

export function isSmartTvBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return SMART_TV_UA_RE.test(navigator.userAgent || '');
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
  return isSmartTvBrowser() || detectSoftwareWebGL() ? 'tv-low' : 'high';
}

export interface ThreeRenderConfig {
  tier: PerformanceTier;
  isSoftwareGl: boolean;
  isTv: boolean;
  antialias: boolean;
  pixelRatio: number;
  shadows: boolean;
  useEnvMap: boolean;
  useACES: boolean;
  maxInternalWidth: number;
  maxInternalHeight: number;
}

export function getThreeRenderConfig(): ThreeRenderConfig {
  const isSoftwareGl = detectSoftwareWebGL();
  const isTv = isSmartTvBrowser();
  const useLightGpuProfile = isTv || isSoftwareGl;
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  return {
    tier: useLightGpuProfile ? 'tv-low' : 'high',
    isSoftwareGl,
    isTv,
    antialias: !useLightGpuProfile,
    // Keep 1:1 native pixel sharpness on Smart TV (never < 1, zero blur)
    pixelRatio: useLightGpuProfile ? 1 : Math.min(rawDpr, 2),
    shadows: !useLightGpuProfile,
    useEnvMap: !useLightGpuProfile,
    useACES: true,
    maxInternalWidth: useLightGpuProfile ? 1920 : 3840,
    maxInternalHeight: useLightGpuProfile ? 1080 : 2160,
  };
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
