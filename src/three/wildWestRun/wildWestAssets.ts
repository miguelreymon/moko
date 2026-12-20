import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { TDSLoader } from 'three/addons/loaders/TDSLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export type WildWestBuildingKey =
  | 'saloon'
  | 'sheriff'
  | 'bank'
  | 'restaurant'
  | 'hotel'
  | 'store'
  | 'prison'
  | 'blacksmith'
  | 'gravedigger'
  | 'capella'
  | 'windmill'
  | 'watertower';

export type CowboyPoseKind = 'wave' | 'idle' | 'cheer' | 'driver';
export type CowboyOutfitKey = 'sheriff' | 'vaquero' | 'conductor';

export interface WildWestCowboyActor {
  root: THREE.Group;
  pose: CowboyPoseKind;
  outfit: CowboyOutfitKey;
  phase: number;
  z: number;
  bones: {
    hips?: THREE.Bone;
    chest?: THREE.Bone;
    head?: THREE.Bone;
    upperArmL?: THREE.Bone;
    forearmL?: THREE.Bone;
    upperArmR?: THREE.Bone;
    forearmR?: THREE.Bone;
    thighL?: THREE.Bone;
    thighR?: THREE.Bone;
    shinL?: THREE.Bone;
    shinR?: THREE.Bone;
  };
  rest: {
    hipsY: number;
    chest?: THREE.Quaternion;
    head?: THREE.Quaternion;
    upperArmL?: THREE.Quaternion;
    forearmL?: THREE.Quaternion;
    upperArmR?: THREE.Quaternion;
    forearmR?: THREE.Quaternion;
    thighL?: THREE.Quaternion;
    thighR?: THREE.Quaternion;
    shinL?: THREE.Quaternion;
    shinR?: THREE.Quaternion;
  };
}

export interface WildWestAssetLibrary {
  buildings: Partial<Record<WildWestBuildingKey, THREE.BufferGeometry>>;
  cityPortal: THREE.BufferGeometry | null;
  partyDecora: THREE.BufferGeometry | null;
  cacti: THREE.BufferGeometry[];
  barrel: THREE.BufferGeometry | null;
  buggy: THREE.BufferGeometry | null;
  wheel: THREE.BufferGeometry | null;
  mineBuggy: THREE.BufferGeometry | null;
  woodBox: THREE.BufferGeometry | null;
  rocks: THREE.BufferGeometry[];
  tree: THREE.BufferGeometry | null;
  cowboyTemplate: THREE.Group | null;
  isLoaded: boolean;
}

export interface WildWestMaterials {
  desertGround: THREE.Material;
  roadDirt: THREE.Material;
  boardwalk: THREE.Material;
  /** Exact UV-atlas textured materials matching public/oeste/*.png */
  buildings: Record<WildWestBuildingKey, THREE.Material>;
  cityPortalMat: THREE.Material;
  partyDecoraMat: THREE.Material;
  woodPropMat: THREE.Material;
  treeMat: THREE.Material;
  cowboyMat: THREE.Material;
  darkTimber: THREE.Material;
  rustIron: THREE.Material;
  cactusGreen: THREE.Material;
  cactusFlower: THREE.Material;
  tntBarrel: THREE.Material;
  fuseSpark: THREE.MeshBasicMaterial;
  wagonWood: THREE.Material;
  wagonCloth: THREE.Material;
  canyonRock: THREE.Material;
  canyonRockGrey: THREE.Material;
  tumbleweed: THREE.Material;
  sheriffGold: THREE.Material;
  turboGlow: THREE.MeshBasicMaterial;
  dustPuff: THREE.MeshBasicMaterial;
  saloonSignTex: THREE.CanvasTexture;
  wantedSignTex: THREE.CanvasTexture;
  sheriffSignTex: THREE.CanvasTexture;
  startBannerTex: THREE.CanvasTexture;
  finishBannerTex: THREE.CanvasTexture;
  dispose: () => void;
}

// Module-level cached geometries & pack textures so restarts/level switches are instant
let cachedLibraryPromise: Promise<WildWestAssetLibrary> | null = null;
let cachedLibrary: WildWestAssetLibrary | null = null;
const cachedPackTextures = new Map<string, THREE.Texture>();
const sharedTextureLoader = new THREE.TextureLoader();

// 1x1 transparent pixel so TDSLoader never attempts broken relative paths during .3ds parse
const BLANK_PIXEL_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * Loads and caches a real PNG texture from /oeste/.
 * Wild+West.3ds and Wild+West.fbx UVs use standard OpenGL bottom-left origin (v=0 bottom, v=1 top),
 * verified across Hotel, Bank, Sheriff, Prision, Capella, CityPortal, WindMill, Party Decora & Tree,
 * so flipY MUST be true (Three.js default).
 */
function getPackTexture(filename: string, flipY = true): THREE.Texture {
  const key = `${filename}:${flipY ? '1' : '0'}`;
  const existing = cachedPackTextures.get(key);
  if (existing) return existing;

  const tex = sharedTextureLoader.load(`/oeste/${filename}`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = flipY;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;

  cachedPackTextures.set(key, tex);
  return tex;
}

function flipGeometryWinding(geo: THREE.BufferGeometry): void {
  const index = geo.getIndex();
  if (index) {
    const arr = index.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    index.needsUpdate = true;
  } else {
    const pos = geo.attributes.position;
    if (pos) {
      for (let i = 0; i < pos.count; i += 3) {
        const x1 = pos.getX(i + 1);
        const y1 = pos.getY(i + 1);
        const z1 = pos.getZ(i + 1);
        pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
        pos.setXYZ(i + 2, x1, y1, z1);
      }
      pos.needsUpdate = true;
    }
    const uv = geo.attributes.uv;
    if (uv) {
      for (let i = 0; i < uv.count; i += 3) {
        const u1 = uv.getX(i + 1);
        const v1 = uv.getY(i + 1);
        uv.setXY(i + 1, uv.getX(i + 2), uv.getY(i + 2));
        uv.setXY(i + 2, u1, v1);
      }
      uv.needsUpdate = true;
    }
  }
}

/**
 * Extracts a single .3ds mesh into a clean, Y-up, bottom-center pivoted BufferGeometry
 * scaled to a target height (or width if fitAxis === 'width').
 */
function normalize3dsMeshGeometry(
  mesh: THREE.Mesh,
  targetSize: number,
  fitAxis: 'height' | 'width' = 'height',
  extraRotateY = 0,
): THREE.BufferGeometry {
  const geo = mesh.geometry.clone();

  // Bake object rotation + scale (drop scene translation so each template sits at origin)
  const mat = mesh.matrixWorld.clone();
  mat.setPosition(0, 0, 0);
  const det = mat.determinant();
  geo.applyMatrix4(mat);

  // Convert 3ds Max Z-up to Three.js Y-up
  geo.rotateX(-Math.PI / 2);

  if (extraRotateY !== 0) {
    geo.rotateY(extraRotateY);
  }

  if (det < 0) {
    flipGeometryWinding(geo);
  }

  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bb.getSize(size);
  bb.getCenter(center);

  // Center on X/Z, sit flush on Y = 0
  geo.translate(-center.x, -bb.min.y, -center.z);

  const refDim = fitAxis === 'height' ? Math.max(0.001, size.y) : Math.max(0.001, size.x);
  const s = targetSize / refDim;
  geo.scale(s, s, s);

  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();

  return geo;
}

export interface StylizedDesertSkyRig {
  group: THREE.Group;
  clouds: THREE.InstancedMesh;
  dispose: () => void;
}

/**
 * Infinite-resolution stylized Wild West sky dome (per-pixel GLSL gradient, crisp desert sun,
 * Monument Valley mesa silhouettes) + single-draw-call 3D low-poly cartoon clouds.
 * Razor sharp at 1080p & 4K with zero blurry JPEG skybox textures and tiny Smart TV GPU cost.
 */
export function createStylizedDesertSkyDome(
  radius: number,
  isSmartTv: boolean,
): StylizedDesertSkyRig {
  const group = new THREE.Group();

  const skyGeo = new THREE.SphereGeometry(radius, isSmartTv ? 24 : 32, isSmartTv ? 16 : 22);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.32, 0.34, -0.88).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vDir;

      // Crisp stylized flat-topped Monument Valley mesa profile around 360 deg azimuth
      float mesaProfile(float angle, float seed, float baseH, float peakH) {
        float w1 = sin(angle * 3.0 + seed) * 0.5 + 0.5;
        float w2 = sin(angle * 7.0 - seed * 1.7) * 0.5 + 0.5;
        float w3 = sin(angle * 13.0 + seed * 2.3) * 0.5 + 0.5;
        float raw = w1 * 0.52 + w2 * 0.33 + w3 * 0.15;
        // Terrace-clamp peaks into iconic flat-topped Western mesas
        float plateau = smoothstep(0.36, 0.50, raw) * 0.65 + smoothstep(0.68, 0.78, raw) * 0.35;
        return baseH + plateau * peakH;
      }

      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        float az = atan(d.x, -d.z);

        // 1. Vibrant, razor-sharp stylized Western sky gradient
        vec3 colGround  = vec3(0.95, 0.78, 0.44); // warm golden desert sand below horizon
        vec3 colHorizon = vec3(1.00, 0.86, 0.64); // sunlit warm peach-gold horizon
        vec3 colMidSky  = vec3(0.45, 0.82, 0.99); // bright sunny turquoise-sky
        vec3 colZenith  = vec3(0.16, 0.62, 0.94); // crisp deep azure zenith

        vec3 sky = mix(colHorizon, colMidSky, smoothstep(0.0, 0.28, max(y, 0.0)));
        sky = mix(sky, colZenith, smoothstep(0.22, 0.78, max(y, 0.0)));
        // Blend smoothly below horizon into warm desert gold
        sky = mix(colGround, sky, smoothstep(-0.08, 0.02, y));

        // 2. Crisp stylized desert Sun + sunlit golden halo
        float sunDot = max(dot(d, uSunDir), 0.0);
        // Broad warm sunlight glow around the sun hemisphere
        sky += vec3(1.0, 0.78, 0.45) * pow(sunDot, 5.0) * 0.24;
        // Stylized concentric halo ring
        float halo = smoothstep(0.985, 0.995, sunDot) * 0.42;
        sky = mix(sky, vec3(1.0, 0.95, 0.72), halo);
        // Razor-sharp sun disc
        float disc = smoothstep(0.9972, 0.9982, sunDot);
        sky = mix(sky, vec3(1.0, 0.99, 0.90), disc);

        // 3. Distant layered Monument Valley mesas & red-rock silhouettes (crisp vector edges!)
        float farMesaH = mesaProfile(az, 1.1, 0.008, 0.072);
        float farMask = 1.0 - smoothstep(farMesaH - 0.003, farMesaH + 0.003, y);
        float aboveGround = smoothstep(-0.03, 0.002, y);
        vec3 farMesaCol = mix(vec3(0.93, 0.66, 0.46), vec3(0.84, 0.53, 0.37), smoothstep(0.0, 0.07, y));
        sky = mix(sky, farMesaCol, farMask * aboveGround * 0.88);

        float nearMesaH = mesaProfile(az + 0.85, 4.2, -0.002, 0.044);
        float nearMask = 1.0 - smoothstep(nearMesaH - 0.0025, nearMesaH + 0.0025, y);
        vec3 nearMesaCol = mix(vec3(0.88, 0.56, 0.34), vec3(0.76, 0.41, 0.24), smoothstep(0.0, 0.045, y));
        sky = mix(sky, nearMesaCol, nearMask * aboveGround * 0.92);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const domeMesh = new THREE.Mesh(skyGeo, skyMat);
  domeMesh.frustumCulled = false;
  domeMesh.renderOrder = -100;
  group.add(domeMesh);

  // Crisp 3D low-poly stylized cartoon clouds floating high in the blue sky (1 single draw call!)
  const puffGeo = new THREE.IcosahedronGeometry(1, isSmartTv ? 1 : 2);
  const puffMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    depthWrite: false,
    fog: false,
  });

  const cloudClusters = isSmartTv ? 10 : 16;
  const puffsPerCloud = 5;
  const totalPuffs = cloudClusters * puffsPerCloud;
  const clouds = new THREE.InstancedMesh(puffGeo, puffMat, totalPuffs);
  clouds.frustumCulled = false;
  clouds.renderOrder = -95;

  const dummy = new THREE.Object3D();
  const topColor = new THREE.Color(0xffffff);
  const midColor = new THREE.Color(0xfff9ee);
  const baseColor = new THREE.Color(0xffe7c8);

  const cloudDist = radius * 0.78;
  let idx = 0;
  for (let c = 0; c < cloudClusters; c++) {
    const angle = (c / cloudClusters) * Math.PI * 2 + (c % 2) * 0.16;
    const elev = 0.24 + ((c * 37) % 10) * 0.028; // crisp mid-upper sky band
    const cx = Math.sin(angle) * Math.cos(elev) * cloudDist;
    const cy = Math.sin(elev) * cloudDist;
    const cz = -Math.cos(angle) * Math.cos(elev) * cloudDist;
    const baseScale = radius * (0.045 + (c % 3) * 0.012);

    // Local tangent basis so cloud stretches horizontally along the horizon
    const tx = Math.cos(angle);
    const tz = Math.sin(angle);

    const offsets: [number, number, number, number, number, THREE.Color][] = [
      [0, 0.25, 1.35, 0.92, 1.05, topColor],
      [-1.15, -0.05, 1.05, 0.72, 0.85, midColor],
      [1.15, -0.02, 1.08, 0.74, 0.88, midColor],
      [-0.55, -0.22, 1.12, 0.56, 0.82, baseColor],
      [0.6, -0.22, 1.15, 0.56, 0.82, baseColor],
    ];

    for (const [ox, oy, sx, sy, sz, col] of offsets) {
      dummy.position.set(cx + tx * ox * baseScale, cy + oy * baseScale, cz + tz * ox * baseScale);
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(sx * baseScale, sy * baseScale, sz * baseScale);
      dummy.updateMatrix();
      clouds.setMatrixAt(idx, dummy.matrix);
      clouds.setColorAt(idx, col);
      idx++;
    }
  }
  clouds.instanceMatrix.needsUpdate = true;
  if (clouds.instanceColor) clouds.instanceColor.needsUpdate = true;
  group.add(clouds);

  return {
    group,
    clouds,
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      puffGeo.dispose();
      puffMat.dispose();
    },
  };
}

async function loadWildWest3ds(): Promise<Omit<WildWestAssetLibrary, 'isLoaded' | 'cowboyTemplate'>> {
  const empty: Omit<WildWestAssetLibrary, 'isLoaded' | 'cowboyTemplate'> = {
    buildings: {},
    cityPortal: null,
    partyDecora: null,
    cacti: [],
    barrel: null,
    buggy: null,
    wheel: null,
    mineBuggy: null,
    woodBox: null,
    rocks: [],
    tree: null,
  };

  return new Promise((resolve) => {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (url.toLowerCase().endsWith('.3ds')) return url;
      return BLANK_PIXEL_DATA_URI;
    });

    const loader = new TDSLoader(manager);
    loader.load(
      '/oeste/Wild+West.3ds',
      (group) => {
        group.updateMatrixWorld(true);

        const byName = new Map<string, THREE.Mesh>();
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.name && !obj.name.startsWith('UCX_')) {
            if (!byName.has(obj.name)) {
              byName.set(obj.name, obj);
            }
          }
        });

        const pick = (name: string) => byName.get(name) ?? null;

        // Every building is normalized so its street-facing FRONT FACADE (+porch/sign) faces +Z!
        // Original town layout in Wild+West.3ds:
        // - Bank, Saloon, Store, Restaurant (z ~ -550) already face +Z (extraRotateY = 0)
        // - Hotel, Sheriff, Prision, Blacksmith, Gravedigger (z ~ +200) face -Z (extraRotateY = PI)
        // - Capella faces -X down the street (extraRotateY = +PI / 2)
        const saloonMesh = pick('Saloon');
        if (saloonMesh) empty.buildings.saloon = normalize3dsMeshGeometry(saloonMesh, 9.8, 'height', 0);

        const bankMesh = pick('Bank');
        if (bankMesh) empty.buildings.bank = normalize3dsMeshGeometry(bankMesh, 11.2, 'height', 0);

        const restaurantMesh = pick('Restaurant');
        if (restaurantMesh) {
          empty.buildings.restaurant = normalize3dsMeshGeometry(restaurantMesh, 10.2, 'height', 0);
        }

        const storeMesh = pick('Store');
        if (storeMesh) empty.buildings.store = normalize3dsMeshGeometry(storeMesh, 7.6, 'height', 0);

        const hotelMesh = pick('Hotel');
        if (hotelMesh) empty.buildings.hotel = normalize3dsMeshGeometry(hotelMesh, 12.2, 'height', Math.PI);

        const sheriffMesh = pick('Sheriff');
        if (sheriffMesh) empty.buildings.sheriff = normalize3dsMeshGeometry(sheriffMesh, 7.8, 'height', Math.PI);

        const prisonMesh = pick('Prision');
        if (prisonMesh) empty.buildings.prison = normalize3dsMeshGeometry(prisonMesh, 8.0, 'height', Math.PI);

        const smithMesh = pick('Blacksmith');
        if (smithMesh) empty.buildings.blacksmith = normalize3dsMeshGeometry(smithMesh, 8.6, 'height', Math.PI);

        const graveMesh = pick('Gravedigger');
        if (graveMesh) empty.buildings.gravedigger = normalize3dsMeshGeometry(graveMesh, 7.8, 'height', Math.PI);

        const capellaMesh = pick('Capella');
        if (capellaMesh) {
          empty.buildings.capella = normalize3dsMeshGeometry(capellaMesh, 12.8, 'height', -Math.PI / 2);
        }

        const windMesh = pick('WindMill');
        if (windMesh) empty.buildings.windmill = normalize3dsMeshGeometry(windMesh, 13.0, 'height', 0);

        const waterMesh = pick('WaterBox');
        if (waterMesh) empty.buildings.watertower = normalize3dsMeshGeometry(waterMesh, 11.5, 'height', 0);

        // CityPortal: "MONTAIN COUNTRY" sign is on +X face -> rotate -PI/2 so it faces +Z (toward runner!)
        const portalMesh = pick('CityPortal');
        if (portalMesh) {
          empty.cityPortal = normalize3dsMeshGeometry(portalMesh, 13.4, 'width', -Math.PI / 2);
        }

        // Party Decora: festive overhead bunting garlands crisscrossing the Western street!
        const partyMesh = pick('Party Decora');
        if (partyMesh) {
          empty.partyDecora = normalize3dsMeshGeometry(partyMesh, 15.6, 'width', -Math.PI / 2);
        }

        // 3 distinct Saguaro Cactus silhouettes
        for (const cName of ['Cactus.022', 'Cactus.002', 'Cactus.005']) {
          const cMesh = pick(cName);
          if (cMesh) {
            empty.cacti.push(normalize3dsMeshGeometry(cMesh, 1.55, 'height'));
          }
        }

        const barrelMesh = pick('Barrel.001') ?? pick('Barrel');
        if (barrelMesh) {
          empty.barrel = normalize3dsMeshGeometry(barrelMesh, 1.15, 'height');
        }

        const buggyMesh = pick('Buggy') ?? pick('Buggy.001');
        if (buggyMesh) {
          empty.buggy = normalize3dsMeshGeometry(buggyMesh, 2.25, 'width');
        }

        const wheelMesh = pick('Whell');
        if (wheelMesh) {
          empty.wheel = normalize3dsMeshGeometry(wheelMesh, 1.05, 'height');
        }

        // Mine Buggy is longest along X -> rotate PI/2 so it rides lengthwise along Z mine rails
        const mineBuggyMesh = pick('Mine Buggy');
        if (mineBuggyMesh) {
          empty.mineBuggy = normalize3dsMeshGeometry(mineBuggyMesh, 1.9, 'width', Math.PI / 2);
        }

        const woodBoxMesh = pick('Wood Box.028') ?? pick('Wood Box.004');
        if (woodBoxMesh) {
          empty.woodBox = normalize3dsMeshGeometry(woodBoxMesh, 1.1, 'height');
        }

        for (const rName of ['Rocks.024', 'Rocks.022', 'Rocks.008']) {
          const rMesh = pick(rName);
          if (rMesh) {
            empty.rocks.push(normalize3dsMeshGeometry(rMesh, 4.5, 'height'));
          }
        }

        const treeMesh = pick('Tree.001') ?? pick('Tree');
        if (treeMesh) {
          empty.tree = normalize3dsMeshGeometry(treeMesh, 6.8, 'height');
        }

        // Dispose original temporary .3ds raw geometries & materials (our cloned normalized ones remain)
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) {
              obj.material.forEach((m) => m.dispose());
            } else if (obj.material) {
              obj.material.dispose();
            }
          }
        });

        resolve(empty);
      },
      undefined,
      () => {
        resolve(empty);
      },
    );
  });
}

async function loadTinyCowboyFbx(): Promise<THREE.Group | null> {
  return new Promise((resolve) => {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (url.toLowerCase().endsWith('.fbx')) return url;
      return BLANK_PIXEL_DATA_URI;
    });

    const loader = new FBXLoader(manager);
    loader.load(
      '/oeste/tinycowboy01.fbx',
      (fbx) => {
        fbx.updateMatrixWorld(true);
        // Strip internal lights/cameras if any
        const toRemove: THREE.Object3D[] = [];
        fbx.traverse((o) => {
          if (o instanceof THREE.Light || o instanceof THREE.Camera) toRemove.push(o);
          if (o instanceof THREE.Mesh) {
            o.castShadow = false;
            o.receiveShadow = false;
            o.frustumCulled = false;
          }
        });
        toRemove.forEach((o) => o.parent?.remove(o));
        resolve(fbx);
      },
      undefined,
      () => resolve(null),
    );
  });
}

// Reusable scratch math objects so bone animation produces ZERO garbage collection per frame
const _qTmp = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

function applyBoneOffset(
  bone: THREE.Bone | undefined,
  rest: THREE.Quaternion | undefined,
  rx: number,
  ry: number,
  rz: number,
): void {
  if (!bone || !rest) return;
  bone.quaternion.copy(rest);
  if (rx !== 0) bone.quaternion.multiply(_qTmp.setFromAxisAngle(_axisX, rx));
  if (ry !== 0) bone.quaternion.multiply(_qTmp.setFromAxisAngle(_axisY, ry));
  if (rz !== 0) bone.quaternion.multiply(_qTmp.setFromAxisAngle(_axisZ, rz));
}

interface CowboyOutfitPalette {
  skin: number;
  cheek: number;
  hair: number;
  shirt: number;
  shirtPlaid: number;
  vest: number;
  vestTrim: number;
  pants: number;
  chaps: number;
  belt: number;
  buckle: number;
  boots: number;
  bootCuff: number;
  bandana: number;
  hat: number;
  hatBand: number;
  hasStarBadge: boolean;
  browTilt: number;
}

const COWBOY_OUTFITS: Record<CowboyOutfitKey, CowboyOutfitPalette> = {
  sheriff: {
    skin: 0xffcfa3,
    cheek: 0xf48c78,
    hair: 0x42210b,
    shirt: 0x38bdf8,
    shirtPlaid: 0x0ea5e9,
    vest: 0x6b3a1f,
    vestTrim: 0x92542d,
    pants: 0x1e3a5f,
    chaps: 0x172c48,
    belt: 0x3b1f10,
    buckle: 0xfacc15,
    boots: 0x3a1e0f,
    bootCuff: 0xc28e54,
    bandana: 0xdc2626,
    hat: 0x6e3a1e,
    hatBand: 0xf59e0b,
    hasStarBadge: true,
    browTilt: 0.14,
  },
  vaquero: {
    skin: 0xfcc394,
    cheek: 0xf2846e,
    hair: 0x7c4319,
    shirt: 0xef4444,
    shirtPlaid: 0xb91c1c,
    vest: 0x9a4a12,
    vestTrim: 0xc26520,
    pants: 0x2563eb,
    chaps: 0x1d4ed8,
    belt: 0x451a03,
    buckle: 0xfde047,
    boots: 0x6b3310,
    bootCuff: 0xd69e5c,
    bandana: 0xfacc15,
    hat: 0xd49b57,
    hatBand: 0xb91c1c,
    hasStarBadge: false,
    browTilt: 0.04,
  },
  conductor: {
    skin: 0xf5b989,
    cheek: 0xe67a63,
    hair: 0x231712,
    shirt: 0xfde68a,
    shirtPlaid: 0xd97706,
    vest: 0x334155,
    vestTrim: 0x475569,
    pants: 0x475569,
    chaps: 0x334155,
    belt: 0x27272a,
    buckle: 0xf59e0b,
    boots: 0x271c16,
    bootCuff: 0x78553a,
    bandana: 0x06b6d4,
    hat: 0x2c221e,
    hatBand: 0x0891b2,
    hasStarBadge: false,
    browTilt: -0.18,
  },
};

// Shared low-poly face & accessory geometries (1 copy reused across all cowboys -> zero memory bloat!)
let sharedCowboyExtras: {
  eyeWhiteGeo: THREE.SphereGeometry;
  eyePupilGeo: THREE.SphereGeometry;
  eyeGlintGeo: THREE.SphereGeometry;
  browGeo: THREE.BoxGeometry;
  noseGeo: THREE.SphereGeometry;
  mustacheWingGeo: THREE.BoxGeometry;
  smileGeo: THREE.TorusGeometry;
  cheekGeo: THREE.SphereGeometry;
  bandanaGeo: THREE.ConeGeometry;
  buttonGeo: THREE.CylinderGeometry;
  starBadgeGeo: THREE.CylinderGeometry;
  buckleGeo: THREE.BoxGeometry;
  buckleInnerGeo: THREE.BoxGeometry;
  whiteMat: THREE.MeshBasicMaterial;
  pupilMat: THREE.MeshBasicMaterial;
  mouthMat: THREE.MeshBasicMaterial;
  goldMat: THREE.MeshBasicMaterial;
} | null = null;

function getSharedCowboyExtras() {
  if (sharedCowboyExtras) return sharedCowboyExtras;
  sharedCowboyExtras = {
    eyeWhiteGeo: new THREE.SphereGeometry(0.036, 8, 6),
    eyePupilGeo: new THREE.SphereGeometry(0.022, 7, 6),
    eyeGlintGeo: new THREE.SphereGeometry(0.0085, 5, 4),
    browGeo: new THREE.BoxGeometry(0.068, 0.019, 0.024),
    noseGeo: new THREE.SphereGeometry(0.029, 7, 6),
    mustacheWingGeo: new THREE.BoxGeometry(0.088, 0.028, 0.032),
    smileGeo: new THREE.TorusGeometry(0.042, 0.01, 5, 10, Math.PI),
    cheekGeo: new THREE.SphereGeometry(0.024, 6, 5),
    bandanaGeo: new THREE.ConeGeometry(0.115, 0.14, 4),
    buttonGeo: new THREE.CylinderGeometry(0.014, 0.014, 0.016, 6),
    starBadgeGeo: new THREE.CylinderGeometry(0.044, 0.044, 0.016, 5),
    buckleGeo: new THREE.BoxGeometry(0.092, 0.068, 0.028),
    buckleInnerGeo: new THREE.BoxGeometry(0.048, 0.034, 0.032),
    whiteMat: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    pupilMat: new THREE.MeshBasicMaterial({ color: 0x111827 }),
    mouthMat: new THREE.MeshBasicMaterial({ color: 0x7f1d1d }),
    goldMat: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
  };
  return sharedCowboyExtras;
}

const _cTmp = new THREE.Color();

/**
 * Paints crisp stylized Western clothes (boots, jeans, belt, vest, shirt, sleeves, bandana,
 * skin, hat & hatband) directly onto the cloned geometry's vertex colors — ZERO extra textures
 * and zero UV bleeding!
 */
function paintCowboyBodyGeometry(
  geo: THREE.BufferGeometry,
  boneNames: string[],
  palette: CowboyOutfitPalette,
): THREE.BufferGeometry {
  const g = geo.clone();
  const pos = g.attributes.position;
  const skinIdx = g.attributes.skinIndex;
  const skinW = g.attributes.skinWeight;
  const colors = new Float32Array(pos.count * 3);

  const setColor = (i: number, hex: number) => {
    _cTmp.setHex(hex);
    colors[i * 3] = _cTmp.r;
    colors[i * 3 + 1] = _cTmp.g;
    colors[i * 3 + 2] = _cTmp.b;
  };

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    let domBone = '';
    if (skinIdx && skinW) {
      let bestW = -1;
      let bestIdx = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinW.getComponent(i, k);
        if (w > bestW) {
          bestW = w;
          bestIdx = skinIdx.getComponent(i, k);
        }
      }
      domBone = boneNames[bestIdx] ?? '';
    }

    // 1. Hands & Head -> Warm sunlit peach skin!
    if (domBone === 'handL' || domBone === 'handR' || y >= 1.035) {
      setColor(i, palette.skin);
      continue;
    }

    // 2. Bandana kerchief wrapped snugly around the neck collar!
    if (domBone === 'neck' || (y >= 0.965 && y < 1.035 && Math.abs(x) < 0.165)) {
      setColor(i, palette.bandana);
      continue;
    }

    // 3. Sleeves & Cuffs (arms)
    if (
      domBone === 'upper_armL' ||
      domBone === 'upper_armR' ||
      domBone === 'forearmL' ||
      domBone === 'forearmR'
    ) {
      const isCuff = Math.abs(x) > 0.36;
      const isStripe = Math.floor(Math.abs(x) * 20) % 2 === 0;
      setColor(i, isCuff ? palette.vestTrim : isStripe ? palette.shirt : palette.shirtPlaid);
      continue;
    }

    // 4. Cowboy Boots & Boot Cuffs
    if (domBone === 'footL' || domBone === 'footR' || domBone === 'heelL' || domBone === 'heelR' || y < 0.24) {
      if (y >= 0.185) {
        setColor(i, palette.bootCuff);
      } else if (y < 0.04) {
        setColor(i, 0x1c120c); // dark boot sole
      } else {
        setColor(i, palette.boots);
      }
      continue;
    }

    // 5. Leather Belt + Golden Center Buckle
    if (y >= 0.59 && y < 0.67) {
      if (z > 0.08 && Math.abs(x) < 0.075) {
        setColor(i, palette.buckle);
      } else {
        setColor(i, palette.belt);
      }
      continue;
    }

    // 6. Jeans / Trousers with subtle side chaps trim
    if (y >= 0.24 && y < 0.59) {
      setColor(i, Math.abs(x) > 0.185 ? palette.chaps : palette.pants);
      continue;
    }

    // 7. Torso: Open Western Vest over Bright Buttoned Shirt!
    const isCenterShirtOpen = z > 0.04 && Math.abs(x) < 0.068;
    const isShoulderShirt = Math.abs(x) > 0.175;
    if (isCenterShirtOpen || isShoulderShirt) {
      const plaidBand = Math.floor((y + Math.abs(x)) * 14) % 2 === 0;
      setColor(i, plaidBand ? palette.shirt : palette.shirtPlaid);
    } else if (y < 0.72) {
      setColor(i, palette.vestTrim);
    } else {
      setColor(i, palette.vest);
    }
  }

  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Paints cowboy hat leather + bright contrasting crown hatband! */
function paintCowboyHatGeometry(
  hatMesh: THREE.Mesh,
  palette: CowboyOutfitPalette,
): THREE.BufferGeometry {
  const g = hatMesh.geometry.clone();
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(hatMesh.matrixWorld);
    const r = Math.hypot(v.x, v.z);
    const isBand = v.y >= 1.275 && v.y <= 1.385 && r < 0.29;
    _cTmp.setHex(isBand ? palette.hatBand : palette.hat);
    colors[i * 3] = _cTmp.r;
    colors[i * 3 + 1] = _cTmp.g;
    colors[i * 3 + 2] = _cTmp.b;
  }

  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

interface CachedOutfitMaterials {
  bodyLam: THREE.MeshLambertMaterial;
  bodyStd: THREE.MeshStandardMaterial;
  skin: THREE.MeshBasicMaterial;
  cheek: THREE.MeshBasicMaterial;
  hair: THREE.MeshBasicMaterial;
  bandana: THREE.MeshBasicMaterial;
  belt: THREE.MeshBasicMaterial;
}

const cachedOutfitMats = new Map<CowboyOutfitKey, CachedOutfitMaterials>();

function getOutfitMaterials(outfit: CowboyOutfitKey): CachedOutfitMaterials {
  const existing = cachedOutfitMats.get(outfit);
  if (existing) return existing;
  const p = COWBOY_OUTFITS[outfit];
  const created: CachedOutfitMaterials = {
    bodyLam: new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }),
    bodyStd: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.04,
    }),
    skin: new THREE.MeshBasicMaterial({ color: p.skin }),
    cheek: new THREE.MeshBasicMaterial({ color: p.cheek }),
    hair: new THREE.MeshBasicMaterial({ color: p.hair }),
    bandana: new THREE.MeshBasicMaterial({ color: p.bandana }),
    belt: new THREE.MeshBasicMaterial({ color: p.belt }),
  };
  cachedOutfitMats.set(outfit, created);
  return created;
}

/** Attaches crisp 3D cartoon eyes, eyebrows, nose, mustache, smile & rosy cheeks onto the head bone! */
function attachCowboyFace(
  headBone: THREE.Bone,
  palette: CowboyOutfitPalette,
  mats: CachedOutfitMaterials,
): void {
  const ex = getSharedCowboyExtras();

  const face = new THREE.Group();
  // Head bone world origin is (0, 1.053, 0.025); local +X/+Y/+Z aligns with world axes!
  // Surface raycasted at front of face: eye z≈0.197 (local 0.172), nose z≈0.225 (local 0.200)

  for (const side of [-1, 1]) {
    // Expressive cartoon eye (white sclera + dark glossy pupil + glint dot)
    const eye = new THREE.Mesh(ex.eyeWhiteGeo, ex.whiteMat);
    eye.scale.set(0.95, 1.15, 0.55);
    eye.position.set(side * 0.072, 0.168, 0.172);
    face.add(eye);

    const pupil = new THREE.Mesh(ex.eyePupilGeo, ex.pupilMat);
    pupil.scale.set(0.9, 1.05, 0.6);
    pupil.position.set(side * 0.072, 0.165, 0.191);
    face.add(pupil);

    const glint = new THREE.Mesh(ex.eyeGlintGeo, ex.whiteMat);
    glint.position.set(side * 0.072 + 0.008, 0.177, 0.202);
    face.add(glint);

    // Expressive eyebrow (friendly arched or bold angled)
    const brow = new THREE.Mesh(ex.browGeo, mats.hair);
    brow.position.set(side * 0.072, 0.214, 0.178);
    brow.rotation.z = side * palette.browTilt;
    face.add(brow);

    // Subtle rosy cheek for lively cartoon appeal
    const cheek = new THREE.Mesh(ex.cheekGeo, mats.cheek);
    cheek.scale.set(1.15, 0.68, 0.45);
    cheek.position.set(side * 0.112, 0.105, 0.162);
    face.add(cheek);

    // Handlebar mustache wing curving outward
    const wing = new THREE.Mesh(ex.mustacheWingGeo, mats.hair);
    wing.position.set(side * 0.044, 0.088, 0.205);
    wing.rotation.z = side * 0.22;
    wing.rotation.y = side * -0.18;
    face.add(wing);
  }

  // Cute rounded 3D nose
  const nose = new THREE.Mesh(ex.noseGeo, mats.skin);
  nose.scale.set(1.05, 0.9, 1.05);
  nose.position.set(0, 0.125, 0.208);
  face.add(nose);

  // Friendly smiling mouth tucked right below the mustache
  const smile = new THREE.Mesh(ex.smileGeo, ex.mouthMat);
  smile.rotation.z = Math.PI;
  smile.position.set(0, 0.068, 0.198);
  face.add(smile);

  headBone.add(face);
}

/** Attaches bandana triangle bib, golden vest buttons, Sheriff Star badge & belt buckle! */
function attachCowboyClothingDetails(
  chestBone: THREE.Bone | undefined,
  hipsBone: THREE.Bone | undefined,
  palette: CowboyOutfitPalette,
  mats: CachedOutfitMaterials,
): void {
  const ex = getSharedCowboyExtras();

  if (chestBone) {
    // Classic V-shaped bandana bib draped cleanly down the front chest
    const bib = new THREE.Mesh(ex.bandanaGeo, mats.bandana);
    bib.rotation.x = Math.PI;
    bib.rotation.y = Math.PI * 0.25;
    bib.scale.set(1.0, 1.0, 0.42);
    bib.position.set(0, 0.115, 0.184);
    chestBone.add(bib);

    // Twin shiny golden vest buttons
    for (const by of [0.025, -0.045]) {
      const btn = new THREE.Mesh(ex.buttonGeo, ex.goldMat);
      btn.rotation.x = Math.PI / 2;
      btn.position.set(0.056, by, 0.186);
      chestBone.add(btn);
    }

    // Shiny golden 5-point Sheriff Star badge on chest!
    if (palette.hasStarBadge) {
      const badge = new THREE.Mesh(ex.starBadgeGeo, ex.goldMat);
      badge.rotation.x = Math.PI / 2;
      badge.position.set(-0.095, 0.055, 0.168);
      chestBone.add(badge);
    }
  }

  if (hipsBone) {
    // Bold Western golden belt buckle at waist center
    const buckle = new THREE.Mesh(ex.buckleGeo, ex.goldMat);
    buckle.position.set(0, 0.035, 0.192);
    hipsBone.add(buckle);

    const inner = new THREE.Mesh(ex.buckleInnerGeo, mats.belt);
    inner.position.set(0, 0.035, 0.195);
    hipsBone.add(inner);
  }
}

/**
 * Instantiates a richly dressed, expressive skinned Tiny Cowboy clone using the shared FBX template
 * with custom outfit vertex colors, 3D cartoon face, bandana, vest buttons, sheriff star & belt buckle.
 */
export function spawnTinyCowboy(
  template: THREE.Group,
  useSimpleLambert: boolean,
  outfit: CowboyOutfitKey,
  pose: CowboyPoseKind,
  scale: number,
  phase: number,
  z: number,
): WildWestCowboyActor {
  const clone = cloneSkinned(template) as THREE.Group;
  clone.scale.setScalar(scale);
  clone.updateMatrixWorld(true);

  const palette = COWBOY_OUTFITS[outfit];
  const outfitMats = getOutfitMaterials(outfit);
  const outfitMat = useSimpleLambert ? outfitMats.bodyLam : outfitMats.bodyStd;

  const findBone = (name: string): THREE.Bone | undefined => {
    let found: THREE.Bone | undefined;
    clone.traverse((o) => {
      if (!found && o instanceof THREE.Bone && o.name === name) found = o;
    });
    return found;
  };

  // Paint crisp clothes directly onto Cowboy & Hat vertex colors
  template.updateMatrixWorld(true);
  let rawHatRef: THREE.Mesh | null = null;
  template.traverse((o) => {
    if (o instanceof THREE.Mesh && o.name === 'Hat') rawHatRef = o;
  });

  clone.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh && o.name === 'Cowboy') {
      const boneNames = o.skeleton.bones.map((b) => b.name);
      o.geometry = paintCowboyBodyGeometry(o.geometry, boneNames, palette);
      o.material = outfitMat;
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false;
    } else if (o instanceof THREE.Mesh && o.name === 'Hat') {
      if (rawHatRef) {
        o.geometry = paintCowboyHatGeometry(rawHatRef, palette);
      }
      o.material = outfitMat;
      // Tilt hat slightly back so the cowboy's expressive eyes & face shine brightly!
      o.rotation.x -= 0.14;
      o.position.y += 0.025;
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false;
    }
  });

  const bones = {
    hips: findBone('hips'),
    chest: findBone('chest'),
    head: findBone('head'),
    upperArmL: findBone('upper_armL'),
    forearmL: findBone('forearmL'),
    upperArmR: findBone('upper_armR'),
    forearmR: findBone('forearmR'),
    thighL: findBone('thighL'),
    thighR: findBone('thighR'),
    shinL: findBone('shinL'),
    shinR: findBone('shinR'),
  };

  // Mount crisp 3D face (eyes, brows, nose, mustache, smile, cheeks) & clothing details!
  if (bones.head) {
    attachCowboyFace(bones.head, palette, outfitMats);
  }
  attachCowboyClothingDetails(bones.chest, bones.hips, palette, outfitMats);

  const rest = {
    hipsY: bones.hips ? bones.hips.position.y : 0,
    chest: bones.chest?.quaternion.clone(),
    head: bones.head?.quaternion.clone(),
    upperArmL: bones.upperArmL?.quaternion.clone(),
    forearmL: bones.forearmL?.quaternion.clone(),
    upperArmR: bones.upperArmR?.quaternion.clone(),
    forearmR: bones.forearmR?.quaternion.clone(),
    thighL: bones.thighL?.quaternion.clone(),
    thighR: bones.thighR?.quaternion.clone(),
    shinL: bones.shinL?.quaternion.clone(),
    shinR: bones.shinR?.quaternion.clone(),
  };

  const actor: WildWestCowboyActor = { root: clone, pose, outfit, phase, z, bones, rest };
  updateTinyCowboyPose(actor, 0);
  return actor;
}

/** Updates a cowboy actor's real 21-bone rig smoothly (zero GC allocations). */
export function updateTinyCowboyPose(actor: WildWestCowboyActor, elapsedSec: number): void {
  const t = elapsedSec + actor.phase;
  const { bones, rest, pose } = actor;

  if (pose === 'wave') {
    const wave = Math.sin(t * 5.2);
    if (bones.hips) bones.hips.position.y = rest.hipsY + Math.sin(t * 2.6) * 0.014;
    applyBoneOffset(bones.chest, rest.chest, 0, Math.sin(t * 1.4) * 0.08, Math.sin(t * 2.6) * 0.04);
    applyBoneOffset(bones.head, rest.head, Math.sin(t * 2.0) * 0.06, Math.sin(t * 1.5) * 0.14, Math.sin(t * 2.6) * 0.05);
    // Raise right arm high & wave forearm happily!
    applyBoneOffset(bones.upperArmR, rest.upperArmR, 0.25, 0, -1.65 + wave * 0.14);
    applyBoneOffset(bones.forearmR, rest.forearmR, 0, 0, -0.45 + wave * 0.48);
    // Left arm relaxed swaying slightly
    applyBoneOffset(bones.upperArmL, rest.upperArmL, Math.sin(t * 1.8) * 0.08, 0, -0.18);
    applyBoneOffset(bones.forearmL, rest.forearmL, 0.15, 0, 0);
  } else if (pose === 'cheer') {
    const jumpBob = Math.abs(Math.sin(t * 4.4));
    const sway = Math.sin(t * 6.0);
    if (bones.hips) bones.hips.position.y = rest.hipsY + jumpBob * 0.06;
    applyBoneOffset(bones.chest, rest.chest, -0.06, 0, sway * 0.06);
    applyBoneOffset(bones.head, rest.head, -0.08 + jumpBob * 0.08, sway * 0.1, 0);
    // Both arms raised high celebrating!
    applyBoneOffset(bones.upperArmL, rest.upperArmL, 0.22, 0, 1.72 + sway * 0.18);
    applyBoneOffset(bones.forearmL, rest.forearmL, 0, 0, 0.35 - sway * 0.35);
    applyBoneOffset(bones.upperArmR, rest.upperArmR, 0.22, 0, -1.72 - sway * 0.18);
    applyBoneOffset(bones.forearmR, rest.forearmR, 0, 0, -0.35 + sway * 0.35);
  } else if (pose === 'driver') {
    const bump = Math.sin(t * 8.5) * 0.02;
    if (bones.hips) bones.hips.position.y = rest.hipsY - 0.12 + bump;
    applyBoneOffset(bones.chest, rest.chest, 0.12, Math.sin(t * 2.1) * 0.06, bump * 2.5);
    applyBoneOffset(bones.head, rest.head, -0.08 + bump * 1.5, Math.sin(t * 1.7) * 0.16, 0);
    // Both arms forward holding covered-wagon reins!
    applyBoneOffset(bones.upperArmL, rest.upperArmL, 0.95 + bump * 3.0, 0, 0.12);
    applyBoneOffset(bones.forearmL, rest.forearmL, 0.35, 0, 0);
    applyBoneOffset(bones.upperArmR, rest.upperArmR, 0.95 - bump * 3.0, 0, -0.12);
    applyBoneOffset(bones.forearmR, rest.forearmR, 0.35, 0, 0);
    // Seated legs bent forward cleanly
    applyBoneOffset(bones.thighL, rest.thighL, -1.25, 0, 0);
    applyBoneOffset(bones.thighR, rest.thighR, -1.25, 0, 0);
    applyBoneOffset(bones.shinL, rest.shinL, 1.15, 0, 0);
    applyBoneOffset(bones.shinR, rest.shinR, 1.15, 0, 0);
  } else {
    // Relaxed friendly townsperson idle breathing & looking around
    const breath = Math.sin(t * 2.1);
    if (bones.hips) bones.hips.position.y = rest.hipsY + breath * 0.012;
    applyBoneOffset(bones.chest, rest.chest, breath * 0.035, Math.sin(t * 0.9) * 0.08, 0);
    applyBoneOffset(bones.head, rest.head, breath * 0.03, Math.sin(t * 0.85) * 0.28, Math.sin(t * 1.1) * 0.04);
    applyBoneOffset(bones.upperArmL, rest.upperArmL, 0.08 + breath * 0.05, 0, -0.12);
    applyBoneOffset(bones.upperArmR, rest.upperArmR, 0.08 - breath * 0.05, 0, 0.12);
  }
}

export function loadWildWestAssetLibrary(): Promise<WildWestAssetLibrary> {
  if (cachedLibrary) return Promise.resolve(cachedLibrary);
  if (cachedLibraryPromise) return cachedLibraryPromise;

  cachedLibraryPromise = Promise.all([loadWildWest3ds(), loadTinyCowboyFbx()]).then(
    ([pack, cowboyTemplate]) => {
      const lib: WildWestAssetLibrary = {
        ...pack,
        cowboyTemplate,
        isLoaded: true,
      };
      cachedLibrary = lib;
      return lib;
    },
  );
  return cachedLibraryPromise;
}

// ---------------------------------------------------------------------------
// Stylized Track, TNT & Western Hanging Sign Textures
// ---------------------------------------------------------------------------

function makeWoodPlankTexture(
  baseHex: string,
  darkHex: string,
  grainHex: string,
  repeatX = 2,
  repeatY = 2,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  const plankH = 32;
  for (let i = 0; i < 8; i++) {
    const y = i * plankH;
    ctx.fillStyle = i % 2 === 0 ? baseHex : darkHex;
    ctx.globalAlpha = 0.3;
    ctx.fillRect(0, y, 256, plankH);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = grainHex;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.2;
    for (let g = 0; g < 2; g++) {
      ctx.beginPath();
      ctx.moveTo(0, y + 9 + g * 12);
      ctx.bezierCurveTo(85, y + 6 + g * 12, 170, y + 13 + g * 12, 256, y + 9 + g * 12);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#5c3317';
    ctx.fillRect(0, y, 256, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

function makeDirtRoadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Bright warm stylized terracotta-ochre western road (matches reference town street!)
  ctx.fillStyle = '#e5a462';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle wagon wheel tracks along the 3 lanes
  const trackPositions = [42, 128, 214];
  for (const tx of trackPositions) {
    const grad = ctx.createLinearGradient(tx - 24, 0, tx + 24, 0);
    grad.addColorStop(0, 'rgba(182, 102, 52, 0)');
    grad.addColorStop(0.5, 'rgba(182, 102, 52, 0.34)');
    grad.addColorStop(1, 'rgba(182, 102, 52, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(tx - 24, 0, 48, 256);
  }

  // Clean sunlit cream lane dashes so the 3 lanes read effortlessly on Smart TV
  ctx.fillStyle = 'rgba(255, 247, 218, 0.52)';
  for (let y = 10; y < 256; y += 42) {
    ctx.fillRect(83, y, 4, 20);
    ctx.fillRect(169, y, 4, 20);
  }

  // Soft stylized desert pebbles
  for (let i = 0; i < 120; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53 + 17) % 256;
    const r = 1 + (i % 3);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(155, 84, 38, 0.22)' : 'rgba(255, 236, 186, 0.32)';
    ctx.fillRect(x, y, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 38);
  return tex;
}

function makeTntBarrelTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Crimson dynamite barrel body
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 256, 256);

  // Vertical stave seams
  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = 3;
  for (let x = 0; x < 256; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  // Dark steel hoops top & bottom
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 28, 256, 20);
  ctx.fillRect(0, 208, 256, 20);

  // Bold yellow warning band in center
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 92, 256, 72);
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 88, 256, 6);
  ctx.fillRect(0, 162, 256, 6);

  // Repeated TNT labels around the barrel circumference
  ctx.fillStyle = '#111827';
  ctx.font = '900 44px "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TNT', 64, 129);
  ctx.fillText('TNT', 192, 129);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function makeWesternSignTexture(
  title: string,
  subtitle: string,
  bgColor: string,
  borderColor: string,
  textColor: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 512, 192);

  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 48, 512, 3);
  ctx.fillRect(0, 96, 512, 3);
  ctx.fillRect(0, 144, 512, 3);

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, 464, 144);

  ctx.fillStyle = borderColor;
  for (const [cx, cy] of [
    [34, 34],
    [478, 34],
    [34, 158],
    [478, 158],
  ]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = textColor;
  ctx.font = '900 72px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 86);

  ctx.fillStyle = borderColor;
  ctx.font = '900 28px "Arial Black", sans-serif';
  ctx.fillText(subtitle, 256, 144);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWildWestMaterials(useSimpleLambert: boolean): WildWestMaterials {
  const ownedTextures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackOwnedTex = <T extends THREE.Texture>(t: T): T => {
    ownedTextures.push(t);
    return t;
  };

  const makeMat = (opts: {
    color: number;
    map?: THREE.Texture;
    roughness?: number;
    metalness?: number;
    emissive?: number;
    emissiveIntensity?: number;
    side?: THREE.Side;
  }): THREE.Material => {
    const m = useSimpleLambert
      ? new THREE.MeshLambertMaterial({
          color: opts.color,
          map: opts.map,
          emissive: opts.emissive ?? 0x000000,
          emissiveIntensity: opts.emissiveIntensity ?? 0,
          side: opts.side ?? THREE.FrontSide,
        })
      : new THREE.MeshStandardMaterial({
          color: opts.color,
          map: opts.map,
          roughness: opts.roughness ?? 0.78,
          metalness: opts.metalness ?? 0.02,
          emissive: opts.emissive ?? 0x000000,
          emissiveIntensity: opts.emissiveIntensity ?? 0,
          side: opts.side ?? THREE.FrontSide,
        });
    materials.push(m);
    return m;
  };

  // Real UV-mapped palette atlases from public/oeste/ (cached across sessions, flipY = true!)
  const tex01 = getPackTexture('01.png'); // Bank, Restaurant & Sheriff (navy/cornflower blue + yellow star + cyan windows)
  const tex02 = getPackTexture('02.png'); // Hotel (coral pink & red + yellow HOTEL + cyan windows)
  const tex03 = getPackTexture('03.png'); // Saloon (crimson red + wood + cyan windows)
  const tex04 = getPackTexture('04.png'); // Prison (crisp light-grey adobe + dark doors)
  const tex05 = getPackTexture('05.png'); // Store (bright green + yellow sign + cyan windows)
  const tex06 = getPackTexture('06.png'); // Blacksmith (burnt orange-brown timber)
  const tex07 = getPackTexture('07.png'); // Gravedigger & WaterTower (golden ochre & warm wood + slate hoops)
  const tex08 = getPackTexture('08.png'); // Capella (sunny yellow chapel + cyan arched windows)
  const texMoinho = getPackTexture('Moinho.png'); // WindMill, CityPortal, Party Decora, Buggy, Whell, Mine Buggy, WoodBox
  const texCactus = getPackTexture('Cactus.png');
  const texTree = getPackTexture('Tree.png'); // Brown trunk (top) + bright green canopy (bottom)
  const texRock01 = getPackTexture('Rock01.png');
  const texRock02 = getPackTexture('Rock02.png');
  const texCowboy = getPackTexture('tinycowboy_color.png', true); // verified flipY=true -> brown hat & orange bandana!

  const roadTex = trackOwnedTex(makeDirtRoadTexture());
  const boardwalkTex = trackOwnedTex(makeWoodPlankTexture('#cf955a', '#b67a42', '#7a4a21', 1, 24));
  const tntTex = trackOwnedTex(makeTntBarrelTexture());

  const saloonSignTex = trackOwnedTex(
    makeWesternSignTexture('★ SALOON ★', '▼ ¡AGÁCHATE! ▼', '#6e2c14', '#fde047', '#fff7dc'),
  );
  const wantedSignTex = trackOwnedTex(
    makeWesternSignTexture('WANTED', '▼ ¡AGÁCHATE! ▼', '#854d0e', '#fef08a', '#ffffff'),
  );
  const sheriffSignTex = trackOwnedTex(
    makeWesternSignTexture('★ SHERIFF ★', '▼ ¡AGÁCHATE! ▼', '#1e3a8a', '#facc15', '#fef9c3'),
  );
  const startBannerTex = trackOwnedTex(
    makeWesternSignTexture('LEJANO OESTE', '★ SALIDA · 60 SEG ★', '#5c2b0e', '#fde047', '#fef3c7'),
  );
  const finishBannerTex = trackOwnedTex(
    makeWesternSignTexture('★ META ★', '¡GRAN PUEBLO OESTE!', '#15803d', '#fde047', '#ffffff'),
  );

  const fuseSpark = new THREE.MeshBasicMaterial({ color: 0xffe066 });
  const turboGlow = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const dustPuff = new THREE.MeshBasicMaterial({
    color: 0xf6d5a8,
    transparent: true,
    opacity: 0.72,
  });
  materials.push(fuseSpark, turboGlow, dustPuff);

  // Shared textured building materials (color: 0xffffff so PNG atlas colors stay 100% pure & vibrant!)
  const matBank = makeMat({ color: 0xffffff, map: tex01, roughness: 0.76 });
  const matHotel = makeMat({ color: 0xffffff, map: tex02, roughness: 0.76 });
  const matSaloon = makeMat({ color: 0xffffff, map: tex03, roughness: 0.76 });
  const matPrison = makeMat({ color: 0xffffff, map: tex04, roughness: 0.82 });
  const matStore = makeMat({ color: 0xffffff, map: tex05, roughness: 0.76 });
  const matBlacksmith = makeMat({ color: 0xffffff, map: tex06, roughness: 0.8 });
  const matGravedigger = makeMat({ color: 0xffffff, map: tex07, roughness: 0.8 });
  const matCapella = makeMat({ color: 0xffffff, map: tex08, roughness: 0.76 });
  const matMoinho = makeMat({ color: 0xffffff, map: texMoinho, roughness: 0.78 });
  const matParty = makeMat({
    color: 0xffffff,
    map: texMoinho,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });

  return {
    // Bright sunlit golden-sand desert floor matching the stylized reference town!
    desertGround: makeMat({ color: 0xf5c869, roughness: 0.94 }),
    roadDirt: makeMat({ color: 0xffffff, map: roadTex, roughness: 0.92 }),
    boardwalk: makeMat({ color: 0xffffff, map: boardwalkTex, roughness: 0.82 }),
    buildings: {
      bank: matBank,
      restaurant: matBank,
      hotel: matHotel,
      saloon: matSaloon,
      prison: matPrison,
      store: matStore,
      blacksmith: matBlacksmith,
      gravedigger: matGravedigger,
      capella: matCapella,
      sheriff: matBank,
      windmill: matMoinho,
      watertower: matGravedigger,
    },
    cityPortalMat: matMoinho,
    partyDecoraMat: matParty,
    woodPropMat: matMoinho,
    treeMat: makeMat({ color: 0xffffff, map: texTree, roughness: 0.78 }),
    cowboyMat: makeMat({ color: 0xffffff, map: texCowboy, roughness: 0.72 }),
    darkTimber: makeMat({ color: 0x7c4a24, roughness: 0.84 }),
    rustIron: makeMat({ color: 0x475569, roughness: 0.45, metalness: 0.6 }),
    cactusGreen: makeMat({ color: 0xffffff, map: texCactus, roughness: 0.74 }),
    cactusFlower: makeMat({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.22,
      roughness: 0.5,
    }),
    tntBarrel: makeMat({ color: 0xffffff, map: tntTex, roughness: 0.65 }),
    fuseSpark,
    wagonWood: matMoinho,
    wagonCloth: makeMat({ color: 0xfff7e6, roughness: 0.88 }),
    canyonRock: makeMat({ color: 0xffffff, map: texRock02, roughness: 0.88 }),
    canyonRockGrey: makeMat({ color: 0xffffff, map: texRock01, roughness: 0.88 }),
    tumbleweed: makeMat({ color: 0xc8954a, roughness: 0.9 }),
    sheriffGold: makeMat({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.28,
      roughness: 0.22,
      metalness: 0.8,
    }),
    turboGlow,
    dustPuff,
    saloonSignTex,
    wantedSignTex,
    sheriffSignTex,
    startBannerTex,
    finishBannerTex,
    dispose: () => {
      materials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    },
  };
}
