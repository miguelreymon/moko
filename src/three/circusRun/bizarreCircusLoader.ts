import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { freezeStaticHierarchy } from '../../utils/tvPerformance';

/**
 * Collapses static non-skinned meshes inside `root` that share the exact same Material
 * into single merged BufferGeometries (transforming into `root` local space).
 * Drastically reduces draw calls on Smart TV GPUs without changing visual appearance.
 */
function mergeStaticMeshesByMaterial(
  root: THREE.Object3D,
  ownedGeos: THREE.BufferGeometry[],
): void {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();

  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  const candidates: THREE.Mesh[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.SkinnedMesh) return;
    if (!obj.geometry || Array.isArray(obj.material) || !obj.material) return;
    candidates.push(obj);
  });

  for (const mesh of candidates) {
    const mat = mesh.material as THREE.Material;
    let bucket = buckets.get(mat);
    if (!bucket) {
      bucket = { geos: [], meshes: [] };
      buckets.set(mat, bucket);
    }
    bucket.meshes.push(mesh);
  }

  for (const [mat, bucket] of buckets) {
    if (bucket.meshes.length < 2) continue;

    // Determine common attribute layout (all must have position; keep normal/uv only if all have them)
    const wantNormal = bucket.meshes.every((m) => Boolean(m.geometry.getAttribute('normal')));
    const wantUv = bucket.meshes.every((m) => Boolean(m.geometry.getAttribute('uv')));
    const wantColor = bucket.meshes.every((m) => Boolean(m.geometry.getAttribute('color')));

    const normalized: THREE.BufferGeometry[] = [];
    let failed = false;

    for (const mesh of bucket.meshes) {
      try {
        const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
        relMat.multiplyMatrices(rootInv, mesh.matrixWorld);
        src.applyMatrix4(relMat);

        // Strip mismatched or extra attributes so mergeGeometries never fails
        for (const attrName of Object.keys(src.attributes)) {
          if (attrName === 'position') continue;
          if (attrName === 'normal' && wantNormal) continue;
          if (attrName === 'uv' && wantUv) continue;
          if (attrName === 'color' && wantColor) continue;
          src.deleteAttribute(attrName);
        }
        src.clearGroups();
        normalized.push(src);
      } catch {
        failed = true;
        break;
      }
    }

    if (failed || normalized.length < 2) {
      normalized.forEach((g) => g.dispose());
      continue;
    }

    const merged = mergeGeometries(normalized, false);
    normalized.forEach((g) => g.dispose());
    if (!merged) continue;

    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    ownedGeos.push(merged);

    for (const oldMesh of bucket.meshes) {
      oldMesh.parent?.remove(oldMesh);
    }

    const mergedMesh = new THREE.Mesh(merged, mat);
    mergedMesh.castShadow = false;
    mergedMesh.receiveShadow = false;
    mergedMesh.userData.__noOutline = true;
    root.add(mergedMesh);
  }
}

export interface BizarreCorridorRig {
  root: THREE.Group;
  chunks: THREE.Group[];
  chunkLength: number;
  updateBulbs: (timeSec: number) => void;
}

export interface BizarreCircusEnvRig {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  corridor: BizarreCorridorRig;
  eyeHeight: number;
  arenaRadius: number;
  updateBulbs: (timeSec: number) => void;
  dispose: () => void;
}

interface BulbAnimEntry {
  mat: THREE.MeshBasicMaterial;
  baseColor: THREE.Color;
  phaseOffset: number;
  speed: number;
}

function configureEnvMaterial(
  m: THREE.Material,
  lowMemoryMode: boolean,
  anisotropy: number,
  bulbEntries: BulbAnimEntry[],
  seenMats: Set<THREE.Material>,
): void {
  if (seenMats.has(m)) return;
  seenMats.add(m);

  const basic = m as THREE.MeshBasicMaterial;
  if (basic.map) {
    basic.map.colorSpace = THREE.SRGBColorSpace;
    basic.map.wrapS = THREE.RepeatWrapping;
    basic.map.wrapT = THREE.RepeatWrapping;
    // The Bizarre Circus GLB packs tiny 16px color swatches next to #000000 black regions
    // with negative V UVs; disabling mipmaps & high anisotropy stops black edge-bleeding on walls/props.
    basic.map.generateMipmaps = false;
    basic.map.minFilter = THREE.LinearFilter;
    basic.map.magFilter = THREE.LinearFilter;
    basic.map.anisotropy = 1;
    basic.map.needsUpdate = true;
  }

  // Ensure every interior wall, drape, banner & prop face stays visible from inside the corridor
  m.side = THREE.DoubleSide;
  const lowerName = (m.name || '').toLowerCase();

  // Register flashing bulb & lit materials for cinematic Bloom glow & blinking animation
  if (
    lowerName.includes('flashing_bulb') ||
    lowerName.includes('bizarre_flicker') ||
    lowerName === 'lit' ||
    lowerName.endsWith('_lit')
  ) {
    if ('color' in basic && basic.color) {
      // Allow HDR brightness above 1.0 in Ultra mode so UnrealBloomPass catches the bulbs
      if (!lowMemoryMode) {
        basic.toneMapped = false;
      }
      bulbEntries.push({
        mat: basic,
        baseColor: basic.color.clone(),
        phaseOffset: lowerName.includes('2') ? Math.PI : 0,
        speed: lowerName.includes('flicker') ? 7.5 : 4.2,
      });
    }
  }
}

/**
 * Slices a static mesh's BufferGeometry in normalized arena space so that:
 * 1) Anything outside [-halfLen, +halfLen] along Z is trimmed off (seamless corridor tiling).
 * 2) Anything inside the central running tunnel (|x| < tunnelHalfW, 0.35 < y < tunnelHeight)
 *    is opened up so the camera & player can run straight through the Bizarre Circus!
 */
function openCorridorMeshGeometry(
  geometry: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  halfLen: number,
  tunnelHalfW: number,
  tunnelHeight: number,
): THREE.BufferGeometry | null {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return geometry;

  const index = geometry.getIndex();
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount === 0) return null;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  const keptIndices: number[] = [];
  let droppedAny = false;

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    v0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMatrix);
    v1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
    v2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cy = (v0.y + v1.y + v2.y) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;

    // 1. Trim ends strictly outside [-halfLen, +halfLen] without punching holes in spanning side quads
    const allOutPosZ = v0.z > halfLen + 0.5 && v1.z > halfLen + 0.5 && v2.z > halfLen + 0.5;
    const allOutNegZ = v0.z < -halfLen - 0.5 && v1.z < -halfLen - 0.5 && v2.z < -halfLen - 0.5;
    const isGroundPlane = cy <= 0.35 && Math.max(v0.y, v1.y, v2.y) <= 0.55;

    if (allOutPosZ || allOutNegZ) {
      droppedAny = true;
      continue;
    }

    // 2. Open front & back doors + keep central running lane clear of walls/booths/props
    const insideTunnelX =
      Math.abs(cx) < tunnelHalfW ||
      (Math.min(v0.x, v1.x, v2.x) < 1.8 && Math.max(v0.x, v1.x, v2.x) > -1.8);
    const insideTunnelY = cy > 0.35 && cy < tunnelHeight;
    if (!isGroundPlane && insideTunnelX && insideTunnelY) {
      droppedAny = true;
      continue;
    }

    keptIndices.push(i0, i1, i2);
  }

  if (keptIndices.length === 0) return null;
  if (!droppedAny) return geometry;

  const cloned = geometry.clone();
  cloned.setIndex(keptIndices);
  cloned.computeBoundingBox();
  cloned.computeBoundingSphere();
  return cloned;
}

function createColorfulTentCanopyTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Cheerful striped Big Top circus tent palette
  const stripes = [
    '#f43f5e', // coral rose
    '#fef3c7', // warm circus cream
    '#06b6d4', // bright turquoise
    '#fbbf24', // sunny gold
    '#a855f7', // vibrant violet
    '#fef3c7', // warm circus cream
  ];
  const stripeW = canvas.width / stripes.length;
  for (let i = 0; i < stripes.length; i++) {
    const x = i * stripeW;
    const grad = ctx.createLinearGradient(x, 0, x + stripeW, 0);
    grad.addColorStop(0, stripes[i]);
    grad.addColorStop(0.5, stripes[i]);
    grad.addColorStop(1, stripes[i]);
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, stripeW + 1, canvas.height);

    // Subtle golden seam piping between tent fabric panels
    ctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
    ctx.fillRect(x, 0, 3, canvas.height);
  }

  // Soft overhead tent skylight warmth toward the center peak (vertical middle of U/V or across canvas)
  const roofShade = ctx.createLinearGradient(0, 0, 0, canvas.height);
  roofShade.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
  roofShade.addColorStop(0.5, 'rgba(255, 248, 220, 0.06)');
  roofShade.addColorStop(1, 'rgba(30, 16, 56, 0.18)');
  ctx.fillStyle = roofShade;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Decorative circus star & diamond accents along fabric bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  for (let sy = 28; sy < canvas.height; sy += 56) {
    for (let sx = stripeW * 0.5; sx < canvas.width; sx += stripeW) {
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.needsUpdate = true;
  return tex;
}

function createCircusWoodFloorTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm golden circus ring wood planks + subtle sawdust texture (eliminates black outer ground)
  ctx.fillStyle = '#b97336';
  ctx.fillRect(0, 0, 512, 512);

  const plankTones = ['#c67f3e', '#b86f30', '#cf8946', '#ad652a', '#c17939', '#b56d2f'];
  const plankCount = 8;
  const plankW = 512 / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const x = i * plankW;
    ctx.fillStyle = plankTones[i % plankTones.length];
    ctx.fillRect(x, 0, plankW, 512);

    // Subtle wood grain streaks
    ctx.fillStyle = 'rgba(255, 224, 178, 0.14)';
    ctx.fillRect(x + 8, 0, 10, 512);
    ctx.fillStyle = 'rgba(92, 42, 14, 0.14)';
    ctx.fillRect(x + plankW * 0.56, 0, 6, 512);

    // Plank seam
    ctx.fillStyle = 'rgba(72, 32, 10, 0.42)';
    ctx.fillRect(x, 0, 3, 512);

    // Cross-board staggered joints
    const jointY = ((i * 173) % 420) + 40;
    ctx.fillStyle = 'rgba(72, 32, 10, 0.36)';
    ctx.fillRect(x, jointY, plankW, 3);
  }

  // Soft warm sawdust highlight bands
  for (let s = 0; s < 140; s++) {
    const sx = (s * 83) % 512;
    const sy = (s * 137) % 512;
    const sr = 2 + (s % 4);
    ctx.fillStyle = s % 2 === 0 ? 'rgba(254, 240, 185, 0.16)' : 'rgba(138, 72, 24, 0.12)';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 6);
  tex.needsUpdate = true;
  return tex;
}

function createSideWallDraperyTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const stripes = ['#dc2626', '#fef3c7', '#e11d48', '#fef3c7', '#9333ea', '#fef3c7'];
  const stripeW = canvas.width / stripes.length;
  for (let i = 0; i < stripes.length; i++) {
    const x = i * stripeW;
    ctx.fillStyle = stripes[i];
    ctx.fillRect(x, 0, stripeW + 1, canvas.height);

    // Soft vertical drapery fold gradient
    const fold = ctx.createLinearGradient(x, 0, x + stripeW, 0);
    fold.addColorStop(0, 'rgba(30, 10, 40, 0.18)');
    fold.addColorStop(0.45, 'rgba(255, 255, 255, 0.12)');
    fold.addColorStop(1, 'rgba(30, 10, 40, 0.2)');
    ctx.fillStyle = fold;
    ctx.fillRect(x, 0, stripeW, canvas.height);

    // Gold piping
    ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.fillRect(x, 0, 3, canvas.height);
  }

  // Festive lower burgundy wainscot border + golden rail
  ctx.fillStyle = '#7f1d1d';
  ctx.fillRect(0, 416, 512, 96);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 408, 512, 12);

  // Top golden scalloped trim
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 512, 20);
  for (let sx = 0; sx < 512; sx += 64) {
    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.arc(sx + 32, 20, 28, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 4;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(5, 1);
  tex.needsUpdate = true;
  return tex;
}

function buildTentVaultGeometry(chunkLength: number, radialSegs: number): THREE.BufferGeometry {
  // Perimeter walls & pillars of bizzare_circus_environment sit within |x| <= 29.7m, y <= 15.0m;
  // place tent vault outside |x| = 31.2m so sides always stay cleanly behind the circus walls.
  const halfW = 31.2;
  const baseSideY = 4.8;
  const peakRise = 15.8;
  const halfZ = chunkLength * 0.5;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= 1; iz++) {
    const z = iz === 0 ? -halfZ : halfZ;
    const v = iz;
    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const x = -halfW + u * (halfW * 2);
      const y = baseSideY + Math.sin(u * Math.PI) * peakRise;
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const rowStride = radialSegs + 1;
  for (let ix = 0; ix < radialSegs; ix++) {
    const a = ix;
    const b = ix + 1;
    const c = rowStride + ix;
    const d = rowStride + ix + 1;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCorridorRunnerDecor(
  chunkLength: number,
  lowMemoryMode: boolean,
  ownedGeos: THREE.BufferGeometry[],
  ownedMats: THREE.Material[],
  ownedTexs: THREE.Texture[],
): {
  decorRoot: THREE.Group;
  archBulbMats: Array<{ mat: THREE.MeshBasicMaterial; phase: number; baseHex: number }>;
} {
  const decorRoot = new THREE.Group();
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  // 0. Full-width textured circus arena floor outside the 3-lane carpet (eliminates black outer ground & Z-fighting)
  const woodFloorTex = createCircusWoodFloorTexture();
  if (woodFloorTex) {
    ownedTexs.push(woodFloorTex);
  }
  const outerFloorMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: woodFloorTex ?? undefined,
      side: THREE.DoubleSide,
    }),
  );
  const outerFloorMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(68, chunkLength)),
    outerFloorMat,
  );
  outerFloorMesh.rotation.x = -Math.PI * 0.5;
  outerFloorMesh.position.set(0, -0.02, 0);
  outerFloorMesh.userData.__noOutline = true;
  decorRoot.add(outerFloorMesh);

  // 1. Alfombra de 3 carriles (velvet crimson + gold edges + matte lane lines)
  const carpetMat = trackMat(
    lowMemoryMode
      ? new THREE.MeshLambertMaterial({ color: 0x7e1037 })
      : new THREE.MeshStandardMaterial({
          color: 0x7e1037,
          roughness: 0.88,
          metalness: 0.04,
          envMapIntensity: 0.1,
        }),
  );
  const carpetBorderMat = trackMat(
    lowMemoryMode
      ? new THREE.MeshLambertMaterial({ color: 0xfacc15 })
      : new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          roughness: 0.75,
          metalness: 0.15,
          envMapIntensity: 0.15,
        }),
  );
  const laneStripeMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xeab308,
      toneMapped: true,
    }),
  );

  const carpetMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(8.4, 0.06, chunkLength)),
    carpetMat,
  );
  carpetMesh.position.set(0, 0.03, 0);
  carpetMesh.userData.__noOutline = true;
  decorRoot.add(carpetMesh);

  const borderGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.08, chunkLength));
  for (const sx of [-4.22, 4.22]) {
    const border = new THREE.Mesh(borderGeo, carpetBorderMat);
    border.position.set(sx, 0.04, 0);
    border.userData.__noOutline = true;
    decorRoot.add(border);
  }

  // 3-lane dashed golden dividers at x = -1.35 & +1.35
  const dashGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.04, 3.6));
  const dashCount = Math.max(4, Math.floor(chunkLength / 7));
  for (let d = 0; d < dashCount; d++) {
    const zPos = -chunkLength * 0.5 + (d + 0.5) * (chunkLength / dashCount);
    for (const lx of [-1.35, 1.35]) {
      const dash = new THREE.Mesh(dashGeo, laneStripeMat);
      dash.position.set(lx, 0.065, zPos);
      dash.userData.__noOutline = true;
      decorRoot.add(dash);
    }
  }

  // Side blinking carpet guide bulbs
  const archBulbMats: Array<{ mat: THREE.MeshBasicMaterial; phase: number; baseHex: number }> = [];
  const bulbPalette = [0xfef08a, 0xf472b6, 0x22d3ee, 0xfb923c];
  for (let i = 0; i < bulbPalette.length; i++) {
    const bMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: bulbPalette[i],
        toneMapped: lowMemoryMode,
      }),
    );
    archBulbMats.push({ mat: bMat, phase: i * (Math.PI * 0.5), baseHex: bulbPalette[i] });
  }

  const sideBulbGeo = trackGeo(new THREE.SphereGeometry(0.18, lowMemoryMode ? 5 : 10, lowMemoryMode ? 4 : 8));
  const sideBulbCount = lowMemoryMode ? 5 : 10;
  for (let i = 0; i < sideBulbCount; i++) {
    const bz = -chunkLength * 0.5 + (i + 0.5) * (chunkLength / sideBulbCount);
    for (const sx of [-4.45, 4.45]) {
      const bulb = new THREE.Mesh(sideBulbGeo, archBulbMats[(i + (sx > 0 ? 1 : 0)) % archBulbMats.length].mat);
      bulb.position.set(sx, 0.24, bz);
      bulb.userData.__noOutline = true;
      decorRoot.add(bulb);
    }
  }

  // 2. Arco de transición al final del chunk (z = -chunkLength * 0.5)
  const archGroup = new THREE.Group();
  archGroup.position.set(0, 0, -chunkLength * 0.5);

  const pillarMat = trackMat(
    lowMemoryMode
      ? new THREE.MeshLambertMaterial({ color: 0x3b0764 })
      : new THREE.MeshStandardMaterial({
          color: 0x3b0764,
          roughness: 0.72,
          metalness: 0.15,
          envMapIntensity: 0.15,
        }),
  );
  const goldTrimMat = trackMat(
    lowMemoryMode
      ? new THREE.MeshLambertMaterial({ color: 0xfacc15 })
      : new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          roughness: 0.65,
          metalness: 0.25,
          envMapIntensity: 0.18,
        }),
  );

  const pillarGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.54, 9.2, lowMemoryMode ? 8 : 14));
  const ringCollarGeo = trackGeo(new THREE.TorusGeometry(0.58, 0.14, 6, 14));

  for (const sx of [-5.2, 5.2]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(sx, 4.6, 0);
    pillar.userData.__noOutline = true;
    archGroup.add(pillar);

    for (const py of [1.2, 5.0, 8.6]) {
      const collar = new THREE.Mesh(ringCollarGeo, goldTrimMat);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.set(sx, py, 0);
      collar.userData.__noOutline = true;
      archGroup.add(collar);
    }
  }

  // Overhead curved marquee arch spanning across the 3-lane corridor
  const archSpanGeo = trackGeo(
    new THREE.TorusGeometry(5.35, 0.45, lowMemoryMode ? 8 : 12, lowMemoryMode ? 18 : 28, Math.PI),
  );
  const archSpan = new THREE.Mesh(archSpanGeo, pillarMat);
  archSpan.position.set(0, 8.5, 0);
  archSpan.userData.__noOutline = true;
  archGroup.add(archSpan);

  const archInnerTrimGeo = trackGeo(
    new THREE.TorusGeometry(4.88, 0.14, 6, lowMemoryMode ? 18 : 28, Math.PI),
  );
  const archInnerTrim = new THREE.Mesh(archInnerTrimGeo, goldTrimMat);
  archInnerTrim.position.set(0, 8.5, 0.25);
  archInnerTrim.userData.__noOutline = true;
  archGroup.add(archInnerTrim);

  // Blinking marquee bulbs lining the transition arch
  const archBulbGeo = trackGeo(new THREE.SphereGeometry(0.24, lowMemoryMode ? 5 : 10, lowMemoryMode ? 4 : 8));
  const archBulbCount = lowMemoryMode ? 7 : 13;
  for (let b = 0; b < archBulbCount; b++) {
    const theta = (b / (archBulbCount - 1)) * Math.PI;
    const bx = Math.cos(theta) * 5.35;
    const by = 8.5 + Math.sin(theta) * 5.35;
    const bMesh = new THREE.Mesh(archBulbGeo, archBulbMats[b % archBulbMats.length].mat);
    bMesh.position.set(bx, by, 0.48);
    bMesh.userData.__noOutline = true;
    archGroup.add(bMesh);
  }

  decorRoot.add(archGroup);

  // 3. Colorful Striped Big Top Tent Canopy overhead (eliminates scary dark sky above the corridor)
  const canopyTex = createColorfulTentCanopyTexture();
  if (canopyTex) {
    ownedTexs.push(canopyTex);
  }
  const canopyMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: canopyTex ?? undefined,
      side: THREE.DoubleSide,
    }),
  );
  const canopyGeo = trackGeo(buildTentVaultGeometry(chunkLength, lowMemoryMode ? 12 : 22));
  const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
  canopyMesh.userData.__noOutline = true;
  decorRoot.add(canopyMesh);

  // Full-height striped circus tent side curtains sealing from below floor up behind the canopy base
  const sideWallTex = createSideWallDraperyTexture();
  if (sideWallTex) {
    ownedTexs.push(sideWallTex);
  }
  const sideCurtainGeo = trackGeo(new THREE.PlaneGeometry(chunkLength, 9.2));
  const sideCurtainMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: sideWallTex ?? canopyTex ?? undefined,
      side: THREE.DoubleSide,
    }),
  );
  for (const sx of [-31.0, 31.0]) {
    const curtain = new THREE.Mesh(sideCurtainGeo, sideCurtainMat);
    curtain.position.set(sx, 3.6, 0);
    curtain.rotation.y = sx < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    curtain.userData.__noOutline = true;
    decorRoot.add(curtain);
  }

  // Cheerful festive pennant garlands & warm ceiling bulbs hanging inside the Big Top roof
  const pennantColors = [0xfef08a, 0x22d3ee, 0xf472b6, 0x4ade80, 0xfb923c];
  const pennantMats = pennantColors.map((hex) =>
    trackMat(new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide })),
  );
  const flagGeo = trackGeo(new THREE.ConeGeometry(0.46, 0.92, 3));
  const garlandRows = lowMemoryMode ? [-chunkLength * 0.18, chunkLength * 0.18] : [-chunkLength * 0.25, 0, chunkLength * 0.25];
  const flagStep = lowMemoryMode ? 2 : 1;
  for (let r = 0; r < garlandRows.length; r++) {
    const gz = garlandRows[r];
    for (let f = -6; f <= 6; f += flagStep) {
      const sag = (1 - (f * f) / 40) * 1.3;
      const flag = new THREE.Mesh(flagGeo, pennantMats[Math.abs(f + r) % pennantMats.length]);
      flag.position.set(f * 1.85, 17.8 - sag, gz);
      flag.rotation.x = Math.PI;
      flag.userData.__noOutline = true;
      decorRoot.add(flag);
    }
  }

  // Ridge string of warm ceiling bulbs along the center peak
  const ceilingBulbCount = lowMemoryMode ? 4 : 8;
  for (let i = 0; i < ceilingBulbCount; i++) {
    const bz = -chunkLength * 0.5 + (i + 0.5) * (chunkLength / ceilingBulbCount);
    const cBulb = new THREE.Mesh(archBulbGeo, archBulbMats[i % archBulbMats.length].mat);
    cBulb.position.set(0, 20.0, bz);
    cBulb.userData.__noOutline = true;
    decorRoot.add(cBulb);
  }

  // Merge all decor meshes sharing the same material (collapses ~90 draw calls/chunk down to ~12!)
  mergeStaticMeshesByMaterial(decorRoot, ownedGeos);

  return { decorRoot, archBulbMats };
}

/**
 * Loads public/bizzare_circus_environment.glb, preserves its stylized KHR_materials_unlit look,
 * normalizes its Sketchfab FBX coordinate scale so the arena floor center sits cleanly at (0, 0, 0),
 * and also builds a cloned, front/back-opened looping corridor with blinking bulbs,
 * transition arches & 3-lane carpet for the dedicated "Circo Bizarro 3D · Recorrido" mode.
 */
export async function loadBizarreCircusEnvironment(options: {
  lowMemoryMode: boolean;
  targetArenaSpan?: number;
  anisotropy?: number;
  signal?: AbortSignal;
}): Promise<BizarreCircusEnvRig> {
  const targetSpan = options.targetArenaSpan ?? 68;
  const targetAnisotropy = options.lowMemoryMode ? 1 : Math.max(1, options.anisotropy ?? 16);
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/bizzare_circus_environment.glb');

  if (options.signal?.aborted) {
    disposeTree(gltf.scene);
    throw new Error('Aborted');
  }

  const root = new THREE.Group();
  const model = gltf.scene;
  const bulbEntries: BulbAnimEntry[] = [];
  const seenMats = new Set<THREE.Material>();

  model.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.userData.__noOutline = true;
      if (obj instanceof THREE.SkinnedMesh) {
        obj.frustumCulled = false;
      }

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        configureEnvMaterial(m, options.lowMemoryMode, targetAnisotropy, bulbEntries, seenMats);
      }
    }
  });

  // Measure actual world bounds of the ground plane (or full model fallback)
  model.updateMatrixWorld(true);
  const groundObj =
    model.getObjectByName('ground_001_ground_plane_0') ??
    model.getObjectByName('ground_001') ??
    model.getObjectByName('GROUND') ??
    model;

  const refBox = new THREE.Box3().setFromObject(groundObj);
  const fullBox = new THREE.Box3().setFromObject(model);
  const activeBox = !refBox.isEmpty() ? refBox : fullBox;

  let arenaRadius = targetSpan * 0.5;
  if (!activeBox.isEmpty()) {
    const size = new THREE.Vector3();
    activeBox.getSize(size);
    const maxHoriz = Math.max(size.x, size.z, 1);
    const scale = targetSpan / maxHoriz;
    model.scale.multiplyScalar(scale);
    model.updateMatrixWorld(true);

    const scaledGroundBox = new THREE.Box3().setFromObject(groundObj);
    const groundCenter = new THREE.Vector3();
    const groundSize = new THREE.Vector3();
    scaledGroundBox.getCenter(groundCenter);
    scaledGroundBox.getSize(groundSize);

    // Place exact center of arena floor at (0, 0, 0) so a 360° camera at (0, eyeHeight, 0) sees everything!
    model.position.x -= groundCenter.x;
    model.position.z -= groundCenter.z;
    model.position.y -= scaledGroundBox.max.y;

    arenaRadius = Math.max(groundSize.x, groundSize.z) * 0.5;
  }

  root.add(model);
  root.visible = false;

  // ---------------------------------------------------------------------------
  // Build Cloned Bizarre Circus Corridor ("Circo Bizarro 3D · Recorrido")
  // Opens front & back along Z, clones into looping chunks with transition arches,
  // blinking bulbs & a crisp 3-lane circus carpet!
  // ---------------------------------------------------------------------------
  const corridorRoot = new THREE.Group();
  corridorRoot.visible = false;

  const corridorOwnedGeos: THREE.BufferGeometry[] = [];
  const corridorOwnedMats: THREE.Material[] = [];
  const corridorOwnedTexs: THREE.Texture[] = [];

  const corridorChunkLength = 46;
  const halfLen = corridorChunkLength * 0.5;
  const tunnelHalfW = 4.9;
  const tunnelHeight = 9.0;

  // Clone template once using SkeletonUtils so SkinnedMeshes (giant circus hands) remain valid
  model.updateMatrixWorld(true);
  const corridorTemplate = SkeletonUtils.clone(model);
  corridorTemplate.updateMatrixWorld(true);

  const toRemove: THREE.Object3D[] = [];
  corridorTemplate.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      obj.frustumCulled = false;
      obj.userData.__noOutline = true;
      // Keep giant circus hands off the center running lanes so you run right between them
      const box = new THREE.Box3().setFromObject(obj);
      if (!box.isEmpty()) {
        const c = new THREE.Vector3();
        box.getCenter(c);
        if (Math.abs(c.z) > halfLen + 2) {
          toRemove.push(obj);
        } else if (box.min.x < tunnelHalfW && box.max.x > -tunnelHalfW) {
          // Shift side-ways if overlapping the 3-lane carpet
          obj.position.x += c.x >= 0 ? 5.8 : -5.8;
        }
      }
      return;
    }

    if (obj instanceof THREE.Mesh) {
      obj.userData.__noOutline = true;
      const lowerMeshName = (obj.name || '').toLowerCase();
      const objMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const hasDarkMat = objMats.some((m) => (m?.name || '').toLowerCase() === 'dark');

      // Remove oversized dark/black GLB ground meshes & pure-black 'dark' ribbons;
      // our seamless full-width wooden circus floor + velvet carpet replaces the ground cleanly!
      if (lowerMeshName.includes('ground_001') || hasDarkMat) {
        toRemove.push(obj);
        return;
      }

      const sliced = openCorridorMeshGeometry(
        obj.geometry,
        obj.matrixWorld,
        halfLen,
        tunnelHalfW,
        tunnelHeight,
      );
      if (!sliced) {
        toRemove.push(obj);
      } else if (sliced !== obj.geometry) {
        corridorOwnedGeos.push(sliced);
        obj.geometry = sliced;
      }
    }
  });
  for (const r of toRemove) {
    r.parent?.remove(r);
  }

  // Merge all static non-skinned corridor meshes by material to slash GPU draw calls dramatically
  mergeStaticMeshesByMaterial(corridorTemplate, corridorOwnedGeos);

  const { decorRoot: sharedDecorTemplate, archBulbMats } = buildCorridorRunnerDecor(
    corridorChunkLength,
    options.lowMemoryMode,
    corridorOwnedGeos,
    corridorOwnedMats,
    corridorOwnedTexs,
  );

  const numChunks = options.lowMemoryMode ? 3 : 5;
  const corridorChunks: THREE.Group[] = [];

  for (let i = 0; i < numChunks; i++) {
    const chunk = new THREE.Group();
    // Start chunk 0 at +0.5*chunkLength so 46m behind the camera is always seamlessly floored & walled
    chunk.position.set(0, 0, (0.5 - i) * corridorChunkLength);

    const envClone = i === 0 ? corridorTemplate : SkeletonUtils.clone(corridorTemplate);
    chunk.add(envClone);

    const decorClone = i === 0 ? sharedDecorTemplate : sharedDecorTemplate.clone();
    chunk.add(decorClone);

    // Freeze static non-skinned meshes for optimal Smart TV + 4K CPU efficiency
    chunk.traverse((child) => {
      if (child instanceof THREE.Mesh && !(child instanceof THREE.SkinnedMesh)) {
        child.userData.__noOutline = true;
      }
    });
    freezeStaticHierarchy(chunk, true);
    // Keep skinned meshes dynamic
    chunk.traverse((child) => {
      if (child instanceof THREE.SkinnedMesh || child instanceof THREE.Bone) {
        child.matrixAutoUpdate = true;
      }
    });

    corridorRoot.add(chunk);
    corridorChunks.push(chunk);
  }

  const tmpColor = new THREE.Color();
  const updateBulbs = (timeSec: number) => {
    const ultraBoost = options.lowMemoryMode ? 1.0 : 1.45;
    for (let i = 0; i < bulbEntries.length; i++) {
      const entry = bulbEntries[i];
      const pulse = 0.5 + 0.5 * Math.sin(timeSec * entry.speed + entry.phaseOffset);
      const gain = THREE.MathUtils.lerp(0.32, 1.15 * ultraBoost, pulse);
      tmpColor.copy(entry.baseColor).multiplyScalar(gain);
      entry.mat.color.copy(tmpColor);
    }
    for (let i = 0; i < archBulbMats.length; i++) {
      const ab = archBulbMats[i];
      const wave = 0.5 + 0.5 * Math.sin(timeSec * 5.2 + ab.phase);
      const gain = THREE.MathUtils.lerp(0.35, 1.25 * ultraBoost, wave > 0.45 ? 1 : 0.25);
      tmpColor.setHex(ab.baseHex).multiplyScalar(gain);
      ab.mat.color.copy(tmpColor);
    }
  };

  return {
    root,
    modelRoot: model,
    corridor: {
      root: corridorRoot,
      chunks: corridorChunks,
      chunkLength: corridorChunkLength,
      updateBulbs,
    },
    eyeHeight: 4.2,
    arenaRadius,
    updateBulbs,
    dispose: () => {
      corridorOwnedTexs.forEach((t) => t.dispose());
      corridorOwnedGeos.forEach((g) => g.dispose());
      corridorOwnedMats.forEach((m) => m.dispose());
      disposeTree(corridorRoot);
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
