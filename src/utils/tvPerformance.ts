import type * as THREE from 'three';

export type PerformanceTier = 'tv-low' | 'balanced' | 'high';

let cachedIsSoftwareGl: boolean | null = null;
let cachedTier: PerformanceTier | null = null;
let tvDprPatched = false;

const SMART_TV_UA_RE =
  /SmartTV|SMART-TV|Tizen|Web0S|webOS|NetCast|BRAVIA|Android TV|AFT[A-Z0-9]+|CrKey|Roku|HbbTV|Viera|Hisense|Philips|Toshiba|AQUOS|MiTV|VIDAA|GoogleTV|Shield|FireTV/i;

export function isSmartTvBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return SMART_TV_UA_RE.test(navigator.userAgent || '');
}

/**
 * Forces devicePixelRatio = 1 and marks <body> with `.is-smart-tv` on Smart TV
 * browsers so CSS and Canvas never allocate 4K (3840x2160) framebuffers.
 */
export function applySmartTvOptimizations(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const isTv = isSmartTvBrowser() || getPerformanceTier() === 'tv-low';
  if (!isTv) return false;

  document.body.classList.add('is-smart-tv');
  if (!tvDprPatched) {
    tvDprPatched = true;
    try {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        get: () => 1,
      });
    } catch {
      // Some webviews lock devicePixelRatio; renderers still cap pixelRatio explicitly.
    }
  }
  return true;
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
  const tier = getPerformanceTier();
  const isSoftwareGl = detectSoftwareWebGL();
  const isTv = isSmartTvBrowser();
  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  if (isSoftwareGl) {
    return {
      tier,
      isSoftwareGl,
      isTv,
      antialias: false,
      pixelRatio: 0.75,
      shadows: false,
      useEnvMap: false,
      useACES: false,
      maxInternalWidth: 960,
      maxInternalHeight: 540,
    };
  }

  if (isTv || tier === 'tv-low') {
    return {
      tier,
      isSoftwareGl,
      isTv,
      antialias: false,
      pixelRatio: 0.85,
      shadows: false,
      useEnvMap: false,
      useACES: false,
      maxInternalWidth: 1280,
      maxInternalHeight: 720,
    };
  }

  if (tier === 'balanced') {
    return {
      tier,
      isSoftwareGl,
      isTv,
      antialias: true,
      pixelRatio: Math.min(rawDpr, 1.25),
      shadows: true,
      useEnvMap: true,
      useACES: true,
      maxInternalWidth: 1600,
      maxInternalHeight: 900,
    };
  }

  return {
    tier,
    isSoftwareGl,
    isTv,
    antialias: true,
    pixelRatio: Math.min(rawDpr, 1.75),
    shadows: true,
    useEnvMap: true,
    useACES: true,
    maxInternalWidth: 1920,
    maxInternalHeight: 1080,
  };
}

/**
 * Caps internal WebGL/Canvas buffer dimensions while preserving aspect ratio so
 * 4K Smart TV screens stretch a fast 720p/540p buffer via hardware CSS scaling.
 */
export function computeCappedRenderSize(
  clientWidth: number,
  clientHeight: number,
  maxWidth: number,
  maxHeight: number,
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
 * Automatically lowers pixelRatio if sustained frame times drop below ~30 FPS,
 * preventing Smart TV browsers from stuttering during busy scenes.
 */
export class AdaptiveResolutionScaler {
  private renderer: THREE.WebGLRenderer;
  private basePixelRatio: number;
  private minScale: number;
  private currentScale = 1;
  private accumMs = 0;
  private frames = 0;
  private slowStreak = 0;
  private onDowngrade?: () => void;

  constructor(
    renderer: THREE.WebGLRenderer,
    basePixelRatio: number,
    minScale = 0.55,
    onDowngrade?: () => void,
  ) {
    this.renderer = renderer;
    this.basePixelRatio = basePixelRatio;
    this.minScale = minScale;
    this.onDowngrade = onDowngrade;
  }

  public recordFrame(dtMs: number): void {
    if (this.currentScale <= this.minScale) return;
    if (dtMs <= 0 || dtMs > 250) return;

    this.accumMs += dtMs;
    this.frames += 1;

    if (this.frames < 40) return;

    const avgMs = this.accumMs / this.frames;
    this.accumMs = 0;
    this.frames = 0;

    if (avgMs > 30) {
      this.slowStreak += 1;
      if (this.slowStreak >= 2) {
        this.slowStreak = 0;
        const nextScale = Math.max(this.minScale, +(this.currentScale - 0.15).toFixed(2));
        if (nextScale < this.currentScale) {
          this.currentScale = nextScale;
          this.renderer.setPixelRatio(Math.max(0.5, this.basePixelRatio * this.currentScale));
          this.onDowngrade?.();
        }
      }
    } else {
      this.slowStreak = 0;
    }
  }
}
