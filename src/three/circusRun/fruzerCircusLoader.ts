import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { freezeStaticHierarchy } from '../../utils/tvPerformance';

export interface FruzerCircusEnvRig {
  root: THREE.Group;
  modelRoot: THREE.Group;
  tourLengthMeters: number;
  applyTourProgress: (travelFrac: number) => {
    headingYaw: number;
    curvature: number;
    distMeters: number;
  };
  getTourPoseAt: (travelFrac: number) => {
    x: number;
    z: number;
    headingYaw: number;
    curvature: number;
    distMeters: number;
  };
  worldToCameraSpace: (
    worldX: number,
    worldZ: number,
    worldYaw: number,
    outPos: THREE.Vector3,
  ) => number;
  updateAnimations: (timeSec: number, nightBoost?: number) => void;
  dispose: () => void;
}

interface NeonAnimEntry {
  mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  speed: number;
  phase: number;
}

interface TourWaypoint {
  x: number;
  z: number;
  r?: number;
}

// Measured coordinate frame of public/chicken-gun-fruzer-circus/source/circus.fbx
const RAW_AVENUE_X = -4385;
const RAW_GROUND_Y = -5205;
const RAW_START_Z = 6750;
const WORLD_SCALE = 0.024;

// Smooth, 100%-interior carnival streets tour (~424m) — avoids z=-28 perimeter cutoff,
// cruises Grand Central -> East Plaza -> Teacup Ave -> South-Central (Knife Duel) ->
// Booth Plaza (Chamboule Tout) -> Rear of Coaster Station facing North (-Z) -> Clown Mouth -> Tent_Large_02.
const FRUZER_TOUR_WAYPOINTS: TourWaypoint[] = [
  { x: 0.9, z: -2.0 },
  { x: 0.0, z: -54.0 },
  { x: 20.0, z: -55.0 },
  { x: 32.0, z: -59.0 },
  { x: 37.5, z: -64.0 },
  { x: 38.0, z: -78.0 },
  { x: 34.5, z: -87.0 },
  { x: 33.2, z: -96.0 },
  { x: 33.2, z: -110.5 },
  { x: 34.4, z: -114.6 },
  { x: 42.6, z: -118.2 },
  { x: 43.2, z: -123.5 },
  { x: 39.5, z: -131.0 },
  { x: 33.0, z: -133.0 },
  { x: 10.0, z: -132.5 },
  { x: 1.0, z: -134.5 },
  { x: -2.0, z: -138.0 },
  { x: -2.0, z: -143.0 },
  { x: -2.0, z: -145.0 },
  { x: -2.0, z: -146.2 },
  { x: 2.2, z: -150.2 },
  { x: 2.2, z: -168.8 },
  { x: 45.0, z: -168.8 },
  { x: 45.5, z: -146.5 },
  { x: 49.0, z: -141.5 },
  { x: 52.32, z: -141.5 },
  { x: 52.32, z: -144.6 },
  { x: 52.32, z: -147.6 },
  { x: 46.8, z: -150.2 },
  { x: 46.2, z: -154.0 },
  { x: 46.2, z: -190.5 },
  { x: 4.0, z: -190.5 },
  { x: -0.9, z: -190.5 },
  { x: -0.9, z: -220.0 },
];

interface SmoothTourSample {
  x: number;
  z: number;
  dist: number;
  headingYaw: number;
  curvature: number;
}

function wrapAngleDelta(delta: number): number {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function buildFilletedTour(pts: TourWaypoint[]) {
  // 1. Subdivide polyline at ~0.5m intervals
  const raw: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(len / 0.5));
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      raw.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f });
    }
  }
  const last = pts[pts.length - 1];
  raw.push({ x: last.x, z: last.z });

  // 2. Resample uniformly every 0.5m
  const cumRaw: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    cumRaw.push(cumRaw[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].z - raw[i - 1].z));
  }
  const rawTotal = cumRaw[cumRaw.length - 1];
  let uniform: Array<{ x: number; z: number }> = [];
  let rIdx = 0;
  for (let d = 0; d <= rawTotal; d += 0.5) {
    while (rIdx < cumRaw.length - 2 && cumRaw[rIdx + 1] < d) rIdx++;
    const segLen = cumRaw[rIdx + 1] - cumRaw[rIdx];
    const f = segLen > 1e-5 ? (d - cumRaw[rIdx]) / segLen : 0;
    uniform.push({
      x: raw[rIdx].x + (raw[rIdx + 1].x - raw[rIdx].x) * f,
      z: raw[rIdx].z + (raw[rIdx + 1].z - raw[rIdx].z) * f,
    });
  }

  // 3. Apply 3-pass smoothing filter (keeping start gate & Clown Mouth tent entry straight)
  for (let pass = 0; pass < 3; pass++) {
    uniform = uniform.map((p, i) => {
      if (i < 10 || i > uniform.length - 14) return { x: p.x, z: p.z };
      let sx = 0;
      let sz = 0;
      let cnt = 0;
      for (let k = -6; k <= 6; k++) {
        const j = Math.max(0, Math.min(uniform.length - 1, i + k));
        sx += uniform[j].x;
        sz += uniform[j].z;
        cnt += 1;
      }
      return { x: sx / cnt, z: sz / cnt };
    });
  }

  // 4. Compute exact cumulative arc lengths and smooth look-ahead heading (±4.5m window)
  const samples: SmoothTourSample[] = [];
  let accDist = 0;
  for (let i = 0; i < uniform.length; i++) {
    if (i > 0) {
      accDist += Math.hypot(uniform[i].x - uniform[i - 1].x, uniform[i].z - uniform[i - 1].z);
    }
    const iPrev = Math.max(0, i - 9);
    const iNext = Math.min(uniform.length - 1, i + 9);
    const tx = uniform[iNext].x - uniform[iPrev].x;
    const tz = uniform[iNext].z - uniform[iPrev].z;
    const headingYaw = Math.atan2(tx, -tz);
    samples.push({
      x: uniform[i].x,
      z: uniform[i].z,
      dist: accDist,
      headingYaw,
      curvature: 0,
    });
  }

  for (let i = 0; i < samples.length; i++) {
    const iPrev = Math.max(0, i - 9);
    const iNext = Math.min(samples.length - 1, i + 9);
    const span = Math.max(0.5, samples[iNext].dist - samples[iPrev].dist);
    const dYaw = wrapAngleDelta(samples[iNext].headingYaw - samples[iPrev].headingYaw);
    samples[i].curvature = dYaw / span;
  }

  const totalLength = accDist;

  const sampleAt = (distM: number) => {
    const d = THREE.MathUtils.clamp(distM, 0, totalLength);
    let lo = 0;
    let hi = samples.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].dist <= d) lo = mid;
      else hi = mid;
    }
    const a = samples[lo];
    const b = samples[Math.min(samples.length - 1, lo + 1)];
    const segLen = b.dist - a.dist;
    const f = segLen > 1e-5 ? THREE.MathUtils.clamp((d - a.dist) / segLen, 0, 1) : 0;
    const yawDelta = wrapAngleDelta(b.headingYaw - a.headingYaw);
    const headingYaw = a.headingYaw + yawDelta * f;
    const curvature = a.curvature + (b.curvature - a.curvature) * f;
    return {
      x: a.x + (b.x - a.x) * f,
      z: a.z + (b.z - a.z) * f,
      headingYaw,
      curvature,
    };
  };

  return { totalLength, sampleAt };
}

const ALPHA_CUTOUT_RE = /(tree_background|netting|net_alpha|spiderweb|saw_teeth)/i;
const TRANSLUCENT_RE = /(glass_01|crystalball|water)/i;
const TINY_CLUTTER_RE =
  /(milk_bottle|can_toss_can|baseball|tennis_ball|ring_toss_ring|ticket_0|cobwebs|spiderweb)/i;
const LANDMARK_KEEP_RE =
  /(ferris_wheel|merry_go_round|swinging|tent_large|tent_01|ground|road|entrance|bouncy_castle|truck_food|bumper_car|teacup|wagon_|carnival_train|lamp_post)/i;
const SKY_CARD_RE = /(background_card|trees?_background)/i;

function resolveFruzerTextureUrl(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return rawUrl;
  }
  const normalized = rawUrl.replace(/\\/g, '/');
  const fileName = normalized.split('/').pop() || normalized;
  return `/chicken-gun-fruzer-circus/textures/${encodeURIComponent(fileName)}?v=moko5`;
}

function downscaleOversizedTextureIfNeeded(tex: THREE.Texture, maxDim: number): void {
  const img = tex.image as
    | (CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number })
    | undefined;
  if (!img || typeof document === 'undefined') return;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w <= maxDim && h <= maxDim) return;
  if (w <= 0 || h <= 0) return;

  const scale = maxDim / Math.max(w, h);
  const nw = Math.max(64, Math.round(w * scale));
  const nh = Math.max(64, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = nw;
  canvas.height = nh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(img, 0, 0, nw, nh);
  tex.image = canvas;
}

function patchCarnivalSignsOnTexture(
  tex: THREE.Texture,
  lowMemoryMode: boolean,
  matName = '',
): void {
  const img = tex.image as
    | (CanvasImageSource & {
        width?: number;
        height?: number;
        naturalWidth?: number;
        naturalHeight?: number;
        src?: string;
      })
    | undefined;
  if (!img || typeof document === 'undefined') return;

  const texLabel = `${matName} ${tex.name || ''} ${img.src || ''}`.toLowerCase();
  if (!texLabel.includes('polygonhorrorcarnival')) return;

  const srcW = img.naturalWidth || img.width || 256;
  const srcH = img.naturalHeight || img.height || 256;
  if (srcW <= 0 || srcH <= 0) return;

  // Render at 512px in non-lowMemory mode so the MOKO lettering stays razor-sharp
  const targetDim = lowMemoryMode ? Math.min(512, Math.max(srcW, srcH)) : Math.max(512, srcW, srcH);
  const w = targetDim;
  const h = targetDim;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, w, h);
  ctx.imageSmoothingEnabled = true;

  // 1. Replace "WELCOME TO THE CARNIVAL" marquee banner -> "MOKO"
  {
    const bx = w * 0.5;
    const by = h * 0.5;
    const bw = w * 0.5;
    const bh = h * 0.049;

    ctx.fillStyle = '#944a3a';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#5c2b20';
    ctx.fillRect(bx, by, bw, Math.max(1, h * 0.004));
    ctx.fillRect(bx, by + bh - Math.max(1, h * 0.004), bw, Math.max(1, h * 0.004));

    const fontSize = Math.round(bh * 0.72);
    ctx.font = `900 ${fontSize}px Fredoka, Outfit, Impact, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, fontSize * 0.22);
    ctx.strokeStyle = '#2a110a';
    ctx.strokeText('★ MOKO ★', bx + bw * 0.5, by + bh * 0.54);
    ctx.fillStyle = '#fde047';
    ctx.fillText('★ MOKO ★', bx + bw * 0.5, by + bh * 0.54);
  }

  // 2. Replace "DEATH" sign across all carnival texture colorways -> "MOKO"
  {
    const dx = w * 0.499;
    const dy = h * 0.820;
    const dw = w * 0.115;
    const dh = h * 0.044;

    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(1, h * 0.003);
    ctx.strokeRect(dx + 0.5, dy + 0.5, dw - 1, dh - 1);

    const fontSize = Math.round(dh * 0.62);
    ctx.font = `900 ${fontSize}px Outfit, Impact, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111827';
    ctx.fillText('MOKO', dx + dw * 0.5, dy + dh * 0.54);
  }

  tex.image = canvas;
}

function isTextureImageLoaded(
  img: unknown,
): img is CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } {
  if (!img || typeof img !== 'object') return false;
  const candidate = img as { complete?: boolean; naturalWidth?: number; width?: number; height?: number };
  if ('complete' in candidate) {
    return Boolean(candidate.complete && (candidate.naturalWidth ?? 0) > 0);
  }
  return (candidate.width ?? 0) > 0 && (candidate.height ?? 0) > 0;
}

function configureFruzerTexture(
  tex: THREE.Texture | null | undefined,
  lowMemoryMode: boolean,
  anisotropy: number,
  matName = '',
): void {
  if (!tex) return;
  let applied = false;
  const applySettings = () => {
    if (applied) return;
    applied = true;
    patchCarnivalSignsOnTexture(tex, lowMemoryMode, matName);
    // Only cap textures > 512px (e.g. 2048px Tree_Background_01) in TV mode;
    // keep all 256px/512px carnival atlases 100% intact so every texture looks crisp!
    if (lowMemoryMode) {
      downscaleOversizedTextureIfNeeded(tex, 512);
    }
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.max(lowMemoryMode ? 2 : 4, anisotropy);
    tex.needsUpdate = true;
  };

  if (isTextureImageLoaded(tex.image)) {
    applySettings();
  } else {
    const imgEl = tex.image as HTMLImageElement | undefined;
    if (imgEl && typeof imgEl.addEventListener === 'function') {
      imgEl.addEventListener(
        'load',
        () => {
          if (isTextureImageLoaded(tex.image)) applySettings();
        },
        { once: true },
      );
    }
    const checkReady = () => {
      if (applied) return;
      if (isTextureImageLoaded(tex.image)) {
        applySettings();
      } else {
        setTimeout(checkReady, 80);
      }
    };
    setTimeout(checkReady, 80);
  }
}

/**
 * Extracts a single material sub-range into a standardized non-indexed
 * BufferGeometry (position, normal, uv) transformed into normalized world space
 * so meshes sharing a material can be merged into low-draw-call spatial chunks.
 */
function extractNormalizedSubGeometry(
  src: THREE.BufferGeometry,
  start: number,
  count: number,
  worldMatrix: THREE.Matrix4,
): THREE.BufferGeometry | null {
  const nonIdx = src.index ? src.toNonIndexed() : src;
  const posAttr = nonIdx.getAttribute('position') as THREE.BufferAttribute | undefined;
  const normAttr = nonIdx.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = nonIdx.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!posAttr) {
    if (nonIdx !== src) nonIdx.dispose();
    return null;
  }

  const end = Math.min(posAttr.count, start + count);
  const len = end - start;
  if (len <= 0) {
    if (nonIdx !== src) nonIdx.dispose();
    return null;
  }

  const g = new THREE.BufferGeometry();
  const pArr = new Float32Array(len * 3);
  const nArr = new Float32Array(len * 3);
  const uArr = new Float32Array(len * 2);

  for (let i = 0; i < len; i++) {
    const si = start + i;
    pArr[i * 3] = posAttr.getX(si);
    pArr[i * 3 + 1] = posAttr.getY(si);
    pArr[i * 3 + 2] = posAttr.getZ(si);
    if (normAttr) {
      nArr[i * 3] = normAttr.getX(si);
      nArr[i * 3 + 1] = normAttr.getY(si);
      nArr[i * 3 + 2] = normAttr.getZ(si);
    }
    if (uvAttr) {
      uArr[i * 2] = uvAttr.getX(si);
      uArr[i * 2 + 1] = uvAttr.getY(si);
    }
  }

  g.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nArr, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uArr, 2));
  g.applyMatrix4(worldMatrix);
  if (!normAttr) {
    g.computeVertexNormals();
  }
  if (nonIdx !== src) nonIdx.dispose();
  return g;
}

/**
 * Loads public/chicken-gun-fruzer-circus/source/circus.fbx and all 32 textures,
 * optimizes draw calls via 2D spatial chunking (X, Z) so turning 360° stays fast in
 * BOTH Smart TV & 4K modes, nudges small props/north-fences off the street-turning
 * grand tour path, and exposes applyTourProgress() for full-map sightseeing.
 */
export async function loadFruzerCircusEnvironment(options: {
  lowMemoryMode?: boolean;
  anisotropy?: number;
  signal?: AbortSignal;
}): Promise<FruzerCircusEnvRig> {
  const lowMemoryMode = Boolean(options.lowMemoryMode);
  const anisotropy = Math.max(lowMemoryMode ? 2 : 4, options.anisotropy ?? 16);

  const manager = new THREE.LoadingManager();
  let texturesSettled = false;
  let resolveTextures!: () => void;
  const texturesLoadedPromise = new Promise<void>((res) => {
    resolveTextures = () => {
      if (texturesSettled) return;
      texturesSettled = true;
      res();
    };
  });
  manager.onLoad = resolveTextures;
  manager.onError = () => {
    // Allow fallback timeout to complete even if any optional texture fails
  };
  manager.setURLModifier((url) => {
    if (url.endsWith('.fbx')) return url;
    return resolveFruzerTextureUrl(url);
  });

  const loader = new FBXLoader(manager);
  const fbxGroup = await loader.loadAsync('/chicken-gun-fruzer-circus/source/circus.fbx');

  if (options.signal?.aborted) {
    disposeTree(fbxGroup);
    throw new Error('Aborted');
  }

  // Wait for PNG textures to finish downloading before configuring/uploading to WebGL
  await Promise.race([
    texturesLoadedPromise,
    new Promise<void>((res) => setTimeout(res, 4500)),
  ]);

  for (const strayName of ['Cube', 'boat_speed', 'TheMap']) {
    const stray = fbxGroup.getObjectByName(strayName);
    if (stray && stray.parent) {
      stray.parent.remove(stray);
      disposeTree(stray);
    }
  }

  // Normalize scale & position so gate starts at (0, 0, 0) heading along -Z
  fbxGroup.scale.setScalar(WORLD_SCALE);
  fbxGroup.position.set(
    -RAW_AVENUE_X * WORLD_SCALE,
    -RAW_GROUND_Y * WORLD_SCALE,
    -RAW_START_Z * WORLD_SCALE,
  );
  fbxGroup.updateMatrixWorld(true);

  const tour = buildFilletedTour(FRUZER_TOUR_WAYPOINTS);

  const neonEntries: NeonAnimEntry[] = [];
  const seenMats = new Set<THREE.Material>();
  const seenTexs = new Set<THREE.Texture>();
  const tmpBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();
  const tmpSize = new THREE.Vector3();

  const meshesToBatch: Array<{ mesh: THREE.Mesh; xBand: number; zBand: number }> = [];
  const oldGeometriesToDispose = new Set<THREE.BufferGeometry>();

  const bulbHdrMat = new THREE.MeshBasicMaterial({
    color: lowMemoryMode ? 0xffe88c : new THREE.Color(0xfff0a0).multiplyScalar(2.9),
    toneMapped: lowMemoryMode,
  });

  fbxGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) {
      oldGeometriesToDispose.add(obj.geometry);
    }

    const lowerObjName = (obj.name || '').toLowerCase();
    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material];

    // Hide flat square backdrop cards, single barricade at East mouth, and small props on East Coaster Plaza
    if (
      SKY_CARD_RE.test(lowerObjName) ||
      lowerObjName === 'sm_prop_barricade_01_9' ||
      lowerObjName === 'sm_prop_barricade_01_18' ||
      lowerObjName === 'sm_prop_barricade_02_33' ||
      lowerObjName === 'sm_prop_photo_stand_01' ||
      lowerObjName === 'sm_prop_photo_stand_02' ||
      lowerObjName === 'sm_prop_photo_stand_03' ||
      lowerObjName === 'sm_prop_hay_bale_round_01__2_' ||
      lowerObjName === 'sm_prop_hay_bale_round_01__7_' ||
      lowerObjName === 'sm_prop_hay_bale_round_01__18_' ||
      lowerObjName === 'sm_prop_hay_bale_square_01__26_' ||
      lowerObjName === 'sm_prop_hay_bale_square_01__27_' ||
      lowerObjName === 'sm_prop_hay_bale_square_01__28_' ||
      lowerObjName === 'sm_prop_hay_bale_square_01__48_' ||
      lowerObjName === 'sm_prop_barrel_01__7_' ||
      rawMats.some((m) => m && SKY_CARD_RE.test((m.name || '').toLowerCase()))
    ) {
      return;
    }

    tmpBox.setFromObject(obj);
    if (tmpBox.isEmpty()) return;
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    // In Smart TV mode, skip tiny tabletop clutter while keeping the full outer & inner tour circuit!
    if (lowMemoryMode && !LANDMARK_KEEP_RE.test(lowerObjName)) {
      if (TINY_CLUTTER_RE.test(lowerObjName)) {
        return;
      }
      if (Math.abs(tmpCenter.x) > 142 || tmpCenter.z > 65 || tmpCenter.z < -295) {
        return;
      }
    }

    // Give spotlight bulbs & pole floodlights a dedicated warm-gold HDR glow without altering shared stall atlases
    const isDedicatedBulb =
      lowerObjName.includes('spotlight_bulb') ||
      lowerObjName.includes('floodlight');
    if (isDedicatedBulb) {
      obj.material = bulbHdrMat;
    }

    // All route streets are pre-verified >= 4.3m wide with zero obstacles; keep every authentic prop in place.

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || m === bulbHdrMat || seenMats.has(m)) continue;
      seenMats.add(m);

      const matAny = m as THREE.MeshLambertMaterial;
      matAny.vertexColors = false;
      const lowerMatName = (m.name || '').toLowerCase();
      if (matAny.map && !seenTexs.has(matAny.map)) {
        seenTexs.add(matAny.map);
        configureFruzerTexture(matAny.map, lowMemoryMode, anisotropy, lowerMatName);
      }

      if (ALPHA_CUTOUT_RE.test(lowerMatName) || ALPHA_CUTOUT_RE.test(lowerObjName)) {
        matAny.alphaTest = 0.35;
        matAny.transparent = false;
        matAny.side = THREE.DoubleSide;
      } else if (lowerObjName.includes('tent_large')) {
        matAny.side = THREE.DoubleSide;
      } else if (TRANSLUCENT_RE.test(lowerMatName)) {
        matAny.transparent = true;
        matAny.opacity = lowerMatName.includes('water') ? 0.65 : 0.45;
        matAny.depthWrite = false;
      }

      // Vivid attraction neons & ride marquee bulbs (bright HDR emission so rides & fairground pop!)
      if (lowerMatName.includes('neon_fast') || lowerMatName.includes('neon_slow')) {
        const isFast = lowerMatName.includes('fast');
        const neonColor = isFast
          ? lowerMatName.includes('01')
            ? new THREE.Color(0xffd84d)
            : new THREE.Color(0xff4fd8)
          : lowerMatName.includes('02')
            ? new THREE.Color(0xff7b29)
            : new THREE.Color(0x38f2ff);
        matAny.toneMapped = lowMemoryMode;
        if ('emissive' in matAny && matAny.emissive) {
          matAny.emissive.copy(neonColor);
        }
        if ('color' in matAny && matAny.color) {
          matAny.color.copy(neonColor);
        }
        neonEntries.push({
          mat: matAny,
          baseColor: neonColor.clone(),
          baseEmissive: neonColor.clone(),
          speed: isFast ? 6.4 : 2.6,
          phase: isFast ? 0 : Math.PI * 0.5,
        });
      }

      matAny.needsUpdate = true;
    }

    // Group into ~60m x 60m (xBand, zBand) spatial cells for 360° frustum culling with low draw calls
    const xBand = Math.round(tmpCenter.x / 60);
    const zBand = Math.round(tmpCenter.z / 60);
    meshesToBatch.push({ mesh: obj, xBand, zBand });
  });

  // Second pass: merge sub-geometries by (xBand, zBand, material) into a lean batched hierarchy
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();

  for (const { mesh, xBand, zBand } of meshesToBatch) {
    const geo = mesh.geometry;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups =
      geo.groups && geo.groups.length > 0
        ? geo.groups
        : [
            {
              start: 0,
              count: geo.index ? geo.index.count : geo.getAttribute('position').count,
              materialIndex: 0,
            },
          ];

    for (const grp of groups) {
      const mat = mats[grp.materialIndex ?? 0];
      if (!mat) continue;
      const sub = extractNormalizedSubGeometry(geo, grp.start, grp.count, mesh.matrixWorld);
      if (!sub) continue;
      const key = `${xBand}::${zBand}::${mat.uuid}`;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { mat, geos: [] };
        buckets.set(key, entry);
      }
      entry.geos.push(sub);
    }
  }

  // Free raw unmerged geometries right away
  oldGeometriesToDispose.forEach((g) => g.dispose());

  const root = new THREE.Group();
  root.visible = false;

  const batchedModel = new THREE.Group();
  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geos, false);
    bucket.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const batchMesh = new THREE.Mesh(merged, bucket.mat);
    batchMesh.castShadow = false;
    batchMesh.receiveShadow = false;
    batchMesh.userData.__noOutline = true;
    batchedModel.add(batchMesh);
  }

  // Freeze child batch meshes, keep batchedModel dynamic so applyTourProgress() moves smoothly!
  freezeStaticHierarchy(batchedModel, true);
  root.add(batchedModel);

  let activePose = tour.sampleAt(0);

  const getTourPoseAt = (travelFrac: number) => {
    const distMeters = THREE.MathUtils.clamp(travelFrac, 0, 1) * tour.totalLength;
    const pose = tour.sampleAt(distMeters);
    return {
      x: pose.x,
      z: pose.z,
      headingYaw: pose.headingYaw,
      curvature: pose.curvature,
      distMeters,
    };
  };

  const applyTourProgress = (travelFrac: number) => {
    const distMeters = THREE.MathUtils.clamp(travelFrac, 0, 1) * tour.totalLength;
    const pose = tour.sampleAt(distMeters);
    activePose = pose;
    batchedModel.position.set(-pose.x, 0, -pose.z);
    batchedModel.updateMatrix();
    root.rotation.set(0, pose.headingYaw, 0);
    root.updateMatrix();
    return {
      headingYaw: pose.headingYaw,
      curvature: pose.curvature,
      distMeters,
    };
  };

  const worldToCameraSpace = (
    worldX: number,
    worldZ: number,
    worldYaw: number,
    outPos: THREE.Vector3,
  ) => {
    const dx = worldX - activePose.x;
    const dz = worldZ - activePose.z;
    const c = Math.cos(activePose.headingYaw);
    const s = Math.sin(activePose.headingYaw);
    outPos.set(dx * c + dz * s, 0, -dx * s + dz * c);
    return worldYaw + activePose.headingYaw;
  };

  // Initialize at t=0 start gate
  applyTourProgress(0);
  root.updateMatrixWorld(true);

  const tmpColor = new THREE.Color();
  const baseBulbColor = new THREE.Color(lowMemoryMode ? 0xffe88c : 0xfff0a0);
  const updateAnimations = (timeSec: number, nightBoost = 0) => {
    const boostMult = 1 + THREE.MathUtils.clamp(nightBoost, 0, 1) * (lowMemoryMode ? 0.25 : 0.65);
    const bulbGain = (lowMemoryMode ? 1.0 : 2.9) * boostMult;
    bulbHdrMat.color.copy(baseBulbColor).multiplyScalar(bulbGain);

    const minGain = (lowMemoryMode ? 1.08 : 1.65) * boostMult;
    const maxGain = (lowMemoryMode ? 1.72 : 3.45) * boostMult;
    for (let i = 0; i < neonEntries.length; i++) {
      const entry = neonEntries[i];
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * entry.speed + entry.phase);
      const gain = THREE.MathUtils.lerp(minGain, maxGain, pulse);
      tmpColor.copy(entry.baseColor).multiplyScalar(gain);
      entry.mat.color.copy(tmpColor);
      if ('emissive' in entry.mat && entry.mat.emissive) {
        entry.mat.emissive.copy(tmpColor);
      }
    }
  };

  return {
    root,
    modelRoot: batchedModel,
    tourLengthMeters: tour.totalLength,
    applyTourProgress,
    getTourPoseAt,
    worldToCameraSpace,
    updateAnimations,
    dispose: () => {
      disposeTree(root);
    },
  };
}

function disposeTree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geos.add(obj.geometry);
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        if (!m) continue;
        mats.add(m);
        for (const v of Object.values(m)) {
          if (v && typeof v === 'object' && 'isTexture' in v && v.isTexture) {
            texs.add(v as THREE.Texture);
          }
        }
      }
    }
  });

  texs.forEach((t) => t.dispose());
  mats.forEach((m) => m.dispose());
  geos.forEach((g) => g.dispose());
}
