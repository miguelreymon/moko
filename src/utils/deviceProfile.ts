export type PerformanceTier = 'tv-low' | 'balanced' | 'high';
export type GraphicsQualityMode = 'toon-ink' | 'ultra-pbr';

const GRAPHICS_QUALITY_STORAGE_KEY = 'moko_graphics_quality_v1';

let cachedIsSoftwareGl: boolean | null = null;
let cachedIsLowEndTvGpu: boolean | null = null;

const SMART_TV_UA_RE =
  /SmartTV|SMART-TV|Tizen|Web0S|webOS|WebOS|NetCast|BRAVIA|Android TV|AndroidTV|AFT[A-Z0-9]+|CrKey|Roku|HbbTV|Viera|Hisense|Philips|Toshiba|AQUOS|MiTV|VIDAA|GoogleTV|Google TV|Shield|FireTV|Vizio|LG Browser|NetTV|TCL|Skyworth|WhaleTV|WhaleOS|Coolita|Vestel|Telefunken|Grundig|Panasonic|Titan|MStar|Amlogic|Zeasn|Opera TV|Maple|Orsay|Large Screen|TV Safari|\bTV\b/i;

const SOFTWARE_GL_RE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;
const LOW_END_TV_GPU_RE =
  /Mali-4|Mali-T|Mali-G31|Mali-G51|Mali-G52|Mali-G57|Mali-G610|PowerVR|VideoCore|Vivante|Imagination|IMG |BXS-|MediaTek|Realtek|Adreno \(TM\) [345]/i;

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
 * Flags Smart TV browsers on document.body so CSS disables expensive repainting
 * shadows/shine effects while preserving full crispness on desktop & mobile.
 */
export function applySmartTvOptimizations(): boolean {
  const isTv = isSmartTvBrowser();
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('is-smart-tv', isTv);
  }
  return isTv;
}

export function probeWebGlRenderer(): { isSoftwareGl: boolean; isLowEndGpu: boolean } {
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

export function getAutoDefaultGraphicsQuality(): GraphicsQualityMode {
  if (isSmartTvBrowser()) return 'toon-ink';
  const { isSoftwareGl, isLowEndGpu } = probeWebGlRenderer();
  if (isSoftwareGl || isLowEndGpu) {
    return 'toon-ink';
  }
  return 'ultra-pbr';
}

export function getGraphicsQuality(): GraphicsQualityMode {
  // Smart TVs always run in lightweight TV mode regardless of stale desktop storage
  if (isSmartTvBrowser()) return 'toon-ink';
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

export function isExplicitUltraPbr(): boolean {
  if (isSmartTvBrowser()) return false;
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
  if (isSmartTvBrowser() || isToonInkQuality()) return 'tv-low';
  if (isExplicitUltraPbr()) return 'high';
  const { isSoftwareGl, isLowEndGpu } = probeWebGlRenderer();
  return isSoftwareGl || isLowEndGpu ? 'tv-low' : 'high';
}

export function isTvPerfMode(): boolean {
  return getPerformanceTier() === 'tv-low';
}
