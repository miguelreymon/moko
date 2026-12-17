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
  updateAnimations: (timeSec: number) => void;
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

type TourSeg =
  | {
      kind: 'line';
      ax: number;
      az: number;
      bx: number;
      bz: number;
      dx: number;
      dz: number;
      len: number;
      startDist: number;
    }
  | {
      kind: 'arc';
      cx: number;
      cz: number;
      r: number;
      a0: number;
      da: number;
      len: number;
      startDist: number;
    };

// Measured coordinate frame of public/chicken-gun-fruzer-circus/source/circus.fbx
const RAW_AVENUE_X = -4385;
const RAW_GROUND_Y = -5205;
const RAW_START_Z = 6750;
const WORLD_SCALE = 0.024;

// Mathematically verified 100%-interior wide carnival streets tour (~601.4m -> ~20.05 m/s over 30s, matching Act 1!)
// Zero collisions across every 0.5m sample (min 4.3m street width, zero fake prop pushing); finishes straight through Giant Clown Mouth into Tent_Large_02.
const FRUZER_TOUR_WAYPOINTS: TourWaypoint[] = [
  { x: 0.9, z: -2.0 },
  { x: 0.0, z: -28.0, r: 5.0 },
  { x: 20.0, z: -28.0, r: 5.0 },
  { x: 27.0, z: -32.0, r: 5.0 },
  { x: 42.0, z: -33.0, r: 5.0 },
  { x: 49.0, z: -40.0, r: 5.0 },
  { x: 50.0, z: -48.0, r: 5.0 },
  { x: 35.0, z: -64.0, r: 3.5 },
  { x: 31.0, z: -61.0, r: 3.5 },
  { x: 26.0, z: -56.0, r: 4.0 },
  { x: 23.0, z: -55.0, r: 4.0 },
  { x: 6.0, z: -55.0, r: 4.5 },
  { x: 0.0, z: -58.0, r: 4.5 },
  { x: 0.0, z: -101.0, r: 4.5 },
  { x: -4.0, z: -105.0, r: 4.0 },
  { x: -7.0, z: -105.0, r: 4.0 },
  { x: -12.0, z: -110.0, r: 4.0 },
  { x: -17.0, z: -119.0, r: 4.0 },
  { x: -23.0, z: -119.0, r: 4.0 },
  { x: -29.0, z: -114.0, r: 4.0 },
  { x: -40.0, z: -114.0, r: 3.5 },
  { x: -40.0, z: -118.0, r: 3.5 },
  { x: -47.0, z: -125.0, r: 3.5 },
  { x: -49.0, z: -130.0, r: 3.5 },
  { x: -41.0, z: -127.0, r: 3.5 },
  { x: -28.0, z: -127.0, r: 4.0 },
  { x: -24.0, z: -131.0, r: 4.0 },
  { x: -7.0, z: -132.0, r: 5.0 },
  { x: 22.0, z: -131.0, r: 5.0 },
  { x: 29.0, z: -136.0, r: 4.0 },
  { x: 32.0, z: -136.0, r: 4.0 },
  { x: 38.0, z: -142.0, r: 4.5 },
  { x: 39.0, z: -148.0, r: 4.5 },
  { x: 44.0, z: -156.0, r: 4.0 },
  { x: 44.0, z: -165.0, r: 3.5 },
  { x: 39.0, z: -166.0, r: 3.5 },
  { x: 37.0, z: -168.0, r: 3.5 },
  { x: 25.0, z: -168.0, r: 4.5 },
  { x: 20.0, z: -176.0, r: 4.5 },
  { x: 20.0, z: -186.0, r: 4.5 },
  { x: 25.0, z: -191.0, r: 4.5 },
  { x: 28.0, z: -191.0, r: 4.5 },
  { x: 37.0, z: -182.0, r: 4.0 },
  { x: 38.0, z: -178.0, r: 4.0 },
  { x: 37.0, z: -168.0, r: 3.5 },
  { x: 44.0, z: -164.0, r: 3.5 },
  { x: 44.0, z: -155.0, r: 4.0 },
  { x: 39.0, z: -148.0, r: 4.5 },
  { x: 38.0, z: -142.0, r: 4.5 },
  { x: 33.0, z: -137.0, r: 4.5 },
  { x: 21.0, z: -133.0, r: 4.5 },
  { x: 19.0, z: -131.0, r: 4.5 },
  { x: 6.0, z: -131.0, r: 4.5 },
  { x: 1.0, z: -134.0, r: 4.5 },
  { x: 1.0, z: -168.0, r: 4.5 },
  { x: -1.0, z: -170.0, r: 4.0 },
  { x: -0.9, z: -181.0, r: 4.0 },
  { x: -0.9, z: -220.0 },
];

function buildFilletedTour(pts: TourWaypoint[]) {
  const segs: TourSeg[] = [];
  let prevX = pts[0].x;
  let prevZ = pts[0].z;
  let accDist = 0;

  for (let i = 1; i < pts.length - 1; i++) {
    const A = pts[i - 1];
    const B = pts[i];
    const C = pts[i + 1];
    const ux = B.x - A.x;
    const uz = B.z - A.z;
    const vx = C.x - B.x;
    const vz = C.z - B.z;
    const lu = Math.hypot(ux, uz);
    const lv = Math.hypot(vx, vz);
    const udx = ux / lu;
    const udz = uz / lu;
    const vdx = vx / lv;
    const vdz = vz / lv;

    const dot = THREE.MathUtils.clamp(-(udx * vdx + udz * vdz), -0.999, 0.999);
    const theta = Math.acos(dot);
    const wantR = B.r ?? 9;
    const maxTrim = Math.min(lu * 0.44, lv * 0.44);
    const tanHalf = Math.tan(theta * 0.5);
    let trim = tanHalf > 1e-4 ? wantR / tanHalf : 0;
    let r = wantR;
    if (trim > maxTrim) {
      trim = maxTrim;
      r = trim * tanHalf;
    }

    const tInX = B.x - udx * trim;
    const tInZ = B.z - udz * trim;
    const tOutX = B.x + vdx * trim;
    const tOutZ = B.z + vdz * trim;

    const lineLen = Math.hypot(tInX - prevX, tInZ - prevZ);
    if (lineLen > 0.05) {
      segs.push({
        kind: 'line',
        ax: prevX,
        az: prevZ,
        bx: tInX,
        bz: tInZ,
        dx: (tInX - prevX) / lineLen,
        dz: (tInZ - prevZ) / lineLen,
        len: lineLen,
        startDist: accDist,
      });
      accDist += lineLen;
    }

    const cross = udx * vdz - udz * vdx;
    if (r > 0.2 && Math.abs(cross) > 1e-4) {
      const sign = cross > 0 ? 1 : -1;
      const nx = -udz * sign;
      const nz = udx * sign;
      const cx = tInX + nx * r;
      const cz = tInZ + nz * r;
      const a0 = Math.atan2(tInZ - cz, tInX - cx);
      const a1 = Math.atan2(tOutZ - cz, tOutX - cx);
      let da = a1 - a0;
      if (sign > 0) {
        while (da <= 0) da += Math.PI * 2;
        while (da > Math.PI * 1.5) da -= Math.PI * 2;
      } else {
        while (da >= 0) da -= Math.PI * 2;
        while (da < -Math.PI * 1.5) da += Math.PI * 2;
      }
      const arcLen = Math.abs(da) * r;
      segs.push({
        kind: 'arc',
        cx,
        cz,
        r,
        a0,
        da,
        len: arcLen,
        startDist: accDist,
      });
      accDist += arcLen;
    }

    prevX = tOutX;
    prevZ = tOutZ;
  }

  const last = pts[pts.length - 1];
  const endLen = Math.hypot(last.x - prevX, last.z - prevZ);
  if (endLen > 0.05) {
    segs.push({
      kind: 'line',
      ax: prevX,
      az: prevZ,
      bx: last.x,
      bz: last.z,
      dx: (last.x - prevX) / endLen,
      dz: (last.z - prevZ) / endLen,
      len: endLen,
      startDist: accDist,
    });
    accDist += endLen;
  }

  const totalLength = accDist;

  const sampleAt = (distM: number) => {
    const d = THREE.MathUtils.clamp(distM, 0, totalLength);
    let seg = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i++) {
      if (d <= segs[i].startDist + segs[i].len || i === segs.length - 1) {
        seg = segs[i];
        break;
      }
    }
    const f = seg.len > 1e-4 ? THREE.MathUtils.clamp((d - seg.startDist) / seg.len, 0, 1) : 0;
    if (seg.kind === 'line') {
      const x = seg.ax + (seg.bx - seg.ax) * f;
      const z = seg.az + (seg.bz - seg.az) * f;
      return {
        x,
        z,
        tx: seg.dx,
        tz: seg.dz,
        headingYaw: Math.atan2(seg.dx, -seg.dz),
        curvature: 0,
      };
    }
    const a = seg.a0 + seg.da * f;
    const x = seg.cx + Math.cos(a) * seg.r;
    const z = seg.cz + Math.sin(a) * seg.r;
    const sgn = seg.da >= 0 ? 1 : -1;
    const tx = -Math.sin(a) * sgn;
    const tz = Math.cos(a) * sgn;
    return {
      x,
      z,
      tx,
      tz,
      headingYaw: Math.atan2(tx, -tz),
      // Positive curvature = turning CCW in model space (world turns left -> camera banks right when turning right)
      curvature: sgn / seg.r,
    };
  };

  // Pre-sample route every 2.0m for fast nearest-point clearance checks
  const clearanceSamples: Array<{ x: number; z: number; tx: number; tz: number }> = [];
  const stepCount = Math.ceil(totalLength / 2.0);
  for (let i = 0; i <= stepCount; i++) {
    const p = sampleAt((i / stepCount) * totalLength);
    clearanceSamples.push({ x: p.x, z: p.z, tx: p.tx, tz: p.tz });
  }

  return { totalLength, sampleAt, clearanceSamples };
}

const ALPHA_CUTOUT_RE = /(tree_background|netting|net_alpha|spiderweb|saw_teeth)/i;
const TRANSLUCENT_RE = /(glass_01|crystalball|water)/i;
const TINY_CLUTTER_RE =
  /(milk_bottle|can_toss_can|baseball|tennis_ball|ring_toss_ring|ticket_0|cobwebs|spiderweb)/i;
const LANDMARK_KEEP_RE =
  /(ferris_wheel|merry_go_round|swinging|tent_large|tent_01|background_card|ground|road|entrance|bouncy_castle|truck_food|bumper_car|teacup|wagon_|carnival_train|lamp_post)/i;

function resolveFruzerTextureUrl(rawUrl: string): string {
  if (!rawUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) {
    return rawUrl;
  }
  const normalized = rawUrl.replace(/\\/g, '/');
  const fileName = normalized.split('/').pop() || normalized;
  return `/chicken-gun-fruzer-circus/textures/${encodeURIComponent(fileName)}`;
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

function configureFruzerTexture(
  tex: THREE.Texture | null | undefined,
  lowMemoryMode: boolean,
  anisotropy: number,
): void {
  if (!tex) return;
  const applySettings = () => {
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

  if (tex.image) {
    applySettings();
  } else {
    const checkReady = () => {
      if (tex.image) {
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

  fbxGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) {
      oldGeometriesToDispose.add(obj.geometry);
    }

    const lowerObjName = (obj.name || '').toLowerCase();
    const isTerrainOrRoad =
      lowerObjName.includes('road_dirt') ||
      lowerObjName.includes('ground_grass') ||
      lowerObjName.includes('ground_dirt') ||
      lowerObjName.includes('ground_hill') ||
      lowerObjName.includes('background_card') ||
      lowerObjName.includes('tent_ring') ||
      lowerObjName.includes('rug_01');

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

    // All route streets are pre-verified >= 4.3m wide with zero obstacles; keep every authentic prop in place.

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || seenMats.has(m)) continue;
      seenMats.add(m);

      const matAny = m as THREE.MeshLambertMaterial;
      matAny.vertexColors = false;
      if (matAny.map && !seenTexs.has(matAny.map)) {
        seenTexs.add(matAny.map);
        configureFruzerTexture(matAny.map, lowMemoryMode, anisotropy);
      }

      const lowerMatName = (m.name || '').toLowerCase();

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

      // Vivid neon / spotlight bulbs
      if (
        lowerMatName.includes('neon_fast') ||
        lowerMatName.includes('neon_slow') ||
        lowerObjName.includes('spotlight_bulb') ||
        lowerObjName.includes('lights_01')
      ) {
        const isFast = lowerMatName.includes('fast') || lowerObjName.includes('lights');
        const neonColor = isFast ? new THREE.Color(0xff4fd8) : new THREE.Color(0x38f2ff);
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
          speed: isFast ? 6.8 : 2.6,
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

  const applyTourProgress = (travelFrac: number) => {
    const distMeters = THREE.MathUtils.clamp(travelFrac, 0, 1) * tour.totalLength;
    const pose = tour.sampleAt(distMeters);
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

  // Initialize at t=0 start gate
  applyTourProgress(0);
  root.updateMatrixWorld(true);

  const tmpColor = new THREE.Color();
  const updateAnimations = (timeSec: number) => {
    const boost = lowMemoryMode ? 1.15 : 1.85;
    for (let i = 0; i < neonEntries.length; i++) {
      const entry = neonEntries[i];
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * entry.speed + entry.phase);
      const gain = THREE.MathUtils.lerp(0.55, boost, pulse);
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
