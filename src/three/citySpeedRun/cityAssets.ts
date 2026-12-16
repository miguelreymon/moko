import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getSharedToonGradient, isToonInkQuality } from '../../utils/tvPerformance';

export type CityModelKey =
  | 'road_009'
  | 'road_022'
  | 'road_001'
  | 'road_003'
  | 'road_019'
  | 'car_06'
  | 'car_13'
  | 'car_16'
  | 'car_futuristic'
  | 'van'
  | 'dumpster'
  | 'trash_bin'
  | 'trash_bag'
  | 'bush_low'
  | 'bush_tall'
  | 'palm'
  | 'bus_stop'
  | 'street_lamp'
  | 'traffic_light_1'
  | 'traffic_light_2'
  | 'signboard'
  | 'fountain'
  | 'building_grid'
  | 'building_slope'
  | 'building_terrace'
  | 'building_tower';

const CITY_MODEL_PATHS: Record<CityModelKey, string> = {
  road_009: '/City/Separate_assets_glb/road_009.glb',
  road_022: '/City/Separate_assets_glb/road_022.glb',
  road_001: '/City/Separate_assets_glb/road_001.glb',
  road_003: '/City/Separate_assets_glb/road_003.glb',
  road_019: '/City/Separate_assets_glb/road_019.glb',
  car_06: '/City/Separate_assets_glb/Car_06.glb',
  car_13: '/City/Separate_assets_glb/Car_13.glb',
  car_16: '/City/Separate_assets_glb/Car_16.glb',
  car_futuristic: '/City/Separate_assets_glb/Futuristic_Car_1.glb',
  van: '/City/Separate_assets_glb/Van.glb',
  dumpster: '/City/Separate_assets_glb/Trash_Can_04.glb',
  trash_bin: '/City/Separate_assets_glb/Trash_Can_06.glb',
  trash_bag: '/City/Separate_assets_glb/Trash_02.glb',
  bush_low: '/City/Separate_assets_glb/Bush_10.glb',
  bush_tall: '/City/Separate_assets_glb/Bush_06.glb',
  palm: '/City/Separate_assets_glb/Palm_03.glb',
  bus_stop: '/City/Separate_assets_glb/Bus_Stop_02.glb',
  street_lamp: '/City/Separate_assets_glb/Spotlight_01.glb',
  traffic_light_1: '/City/Separate_assets_glb/traffic_light_001.glb',
  traffic_light_2: '/City/Separate_assets_glb/traffic_light_002.glb',
  signboard: '/City/Separate_assets_glb/Signboard_01.glb',
  fountain: '/City/Separate_assets_glb/Fountain_03.glb',
  building_grid: '/City/Separate_assets_glb/Eco_Building_Grid.glb',
  building_slope: '/City/Separate_assets_glb/Eco_Building_Slope.glb',
  building_terrace: '/City/Separate_assets_glb/Eco_Building_Terrace.glb',
  building_tower: '/City/Separate_assets_glb/Regular_Building_TwistedTower_Large.glb',
};

// On Smart TVs and low-RAM GPUs, load 13 lean core GLBs and alias the remaining
// visual variants so peak RAM & draw-call diversity stay well under browser OOM limits.
const LOW_MEMORY_ALIASES: Partial<Record<CityModelKey, CityModelKey>> = {
  road_022: 'road_009',
  road_019: 'road_001',
  car_16: 'car_06',
  car_futuristic: 'car_13',
  trash_bin: 'dumpster',
  trash_bag: 'dumpster',
  bush_tall: 'bush_low',
  bus_stop: 'palm',
  fountain: 'palm',
  traffic_light_2: 'traffic_light_1',
  signboard: 'traffic_light_1',
  building_terrace: 'building_grid',
  building_tower: 'building_slope',
};

const SHARED_TEXTURE_URLS = {
  textures1: '/City/Separate_assets_glb/Textures1.png',
  roads: '/City/Separate_assets_glb/Roads.png',
  roadSigns: '/City/Separate_assets_glb/Road_Signs.png',
} as const;

interface SharedCityTextures {
  textures1: THREE.Texture | null;
  roads: THREE.Texture | null;
  roadSigns: THREE.Texture | null;
}

export interface CityAssetLibrary {
  clone: (key: CityModelKey) => THREE.Group;
  dispose: () => void;
}

function disposeEmbeddedTexture(tex: THREE.Texture | null | undefined, protectedSet: Set<THREE.Texture>): void {
  if (!tex || protectedSet.has(tex)) return;
  const img = tex.image as { close?: () => void } | undefined;
  if (img && typeof img.close === 'function') {
    try {
      img.close();
    } catch {
      // Ignore already-closed ImageBitmap
    }
  }
  tex.dispose();
}

function loadSharedTexture(
  url: string,
  maxDim: number,
  disableMipmaps: boolean,
  signal?: AbortSignal,
): Promise<THREE.Texture | null> {
  if (signal?.aborted || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;

    const finish = (tex: THREE.Texture | null) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve(tex);
    };

    const onAbort = () => {
      img.src = '';
      finish(null);
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    img.onload = () => {
      if (signal?.aborted) {
        finish(null);
        return;
      }
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        let tex: THREE.Texture;

        if (maxDim > 0 && (w > maxDim || h > maxDim) && typeof document !== 'undefined') {
          const scale = maxDim / Math.max(w, h);
          const cw = Math.max(16, Math.round(w * scale));
          const ch = Math.max(16, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, cw, ch);
            tex = new THREE.CanvasTexture(canvas);
          } else {
            tex = new THREE.Texture(img);
          }
        } else {
          tex = new THREE.Texture(img);
        }

        // GLB/glTF UVs use flipY = false
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        if (disableMipmaps) {
          tex.generateMipmaps = false;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
        }
        tex.needsUpdate = true;
        finish(tex);
      } catch {
        finish(null);
      }
    };

    img.onerror = () => finish(null);
    img.src = url;
  });
}

function pickSharedTexture(
  oldTex: THREE.Texture | null | undefined,
  matName: string,
  shared: SharedCityTextures,
): THREE.Texture | null {
  if (!oldTex) return null;
  const texName = (oldTex.name || '').toLowerCase();
  const mName = (matName || '').toLowerCase();

  if (texName.includes('sign') || mName.includes('sign')) {
    return shared.roadSigns ?? shared.textures1;
  }
  if (texName.includes('road') || mName === 'roads') {
    return shared.roads ?? shared.textures1;
  }
  return shared.textures1;
}

function optimizeMaterialForCity(
  mat: THREE.Material,
  shared: SharedCityTextures,
  protectedTextures: Set<THREE.Texture>,
  useToon: boolean,
  stripExtraMaps: boolean,
): THREE.Material {
  const std = mat as THREE.MeshStandardMaterial;
  const matName = mat.name || '';

  let nextMap: THREE.Texture | null = std.map ?? null;
  if (std.map) {
    const replacement = pickSharedTexture(std.map, matName, shared);
    if (replacement) {
      disposeEmbeddedTexture(std.map, protectedTextures);
      nextMap = replacement;
    }
  }

  let nextEmissiveMap: THREE.Texture | null = std.emissiveMap ?? null;
  if (std.emissiveMap) {
    const replacement = pickSharedTexture(std.emissiveMap, matName, shared);
    if (replacement) {
      disposeEmbeddedTexture(std.emissiveMap, protectedTextures);
      nextEmissiveMap = replacement;
    }
  }

  if (stripExtraMaps || useToon) {
    const extraKeys: Array<keyof THREE.MeshStandardMaterial> = [
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'aoMap',
      'bumpMap',
      'displacementMap',
      'lightMap',
      'alphaMap',
    ];
    for (const prop of extraKeys) {
      const val = std[prop] as THREE.Texture | null | undefined;
      if (val && typeof val === 'object' && 'isTexture' in val) {
        disposeEmbeddedTexture(val, protectedTextures);
        (std as unknown as Record<string, unknown>)[prop] = null;
      }
    }
  }

  if (useToon && !(mat instanceof THREE.MeshToonMaterial) && !(mat instanceof THREE.MeshBasicMaterial)) {
    const toon = new THREE.MeshToonMaterial({
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      map: nextMap ?? undefined,
      gradientMap: getSharedToonGradient(),
      emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
      emissiveMap: nextEmissiveMap ?? undefined,
      emissiveIntensity: std.emissiveIntensity ?? 0,
      transparent: mat.transparent,
      opacity: mat.opacity,
      depthWrite: mat.depthWrite,
      alphaTest: mat.alphaTest,
      side: mat.side,
      vertexColors: mat.vertexColors,
    });
    toon.name = matName;
    std.map = null;
    std.emissiveMap = null;
    mat.dispose();
    return toon;
  }

  if (nextMap !== std.map) {
    std.map = nextMap;
    std.needsUpdate = true;
  }
  if (nextEmissiveMap !== std.emissiveMap) {
    std.emissiveMap = nextEmissiveMap;
    std.needsUpdate = true;
  }
  return mat;
}

function createFallbackTemplate(key: CityModelKey): THREE.Group {
  const g = new THREE.Group();
  let geo: THREE.BufferGeometry;
  let color = 0x64748b;

  if (key.startsWith('road_')) {
    geo = new THREE.BoxGeometry(15, 0.2, 15);
    color = 0x334155;
    const mat = isToonInkQuality()
      ? new THREE.MeshToonMaterial({ color, gradientMap: getSharedToonGradient() })
      : new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
    const m = new THREE.Mesh(geo, mat);
    m.userData.__noOutline = true;
    m.position.y = -0.1;
    g.add(m);
    return g;
  }

  if (key.startsWith('building_')) {
    geo = new THREE.BoxGeometry(10, 26, 10);
    color = 0x94a3b8;
  } else if (key.startsWith('car_') || key === 'van') {
    geo = new THREE.BoxGeometry(1.9, 1.5, 3.6);
    color = key === 'van' ? 0xfacc15 : 0xef4444;
  } else if (key === 'palm') {
    geo = new THREE.CylinderGeometry(0.4, 0.6, 8, 8);
    color = 0x16a34a;
  } else {
    geo = new THREE.BoxGeometry(1.2, 1.0, 1.2);
    color = 0x22c55e;
  }

  const mat = isToonInkQuality()
    ? new THREE.MeshToonMaterial({ color, gradientMap: getSharedToonGradient() })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.__noOutline = true;
  mesh.geometry.computeBoundingBox();
  const minY = mesh.geometry.boundingBox?.min.y ?? 0;
  mesh.position.y = -minY;
  g.add(mesh);
  return g;
}

function normalizeModel(
  raw: THREE.Object3D,
  options: {
    centerXZ: boolean;
    keepNativeRoadOrigin?: boolean;
    shadows: boolean;
    sharedTextures: SharedCityTextures;
    protectedTextures: Set<THREE.Texture>;
    useToon: boolean;
    lowMemoryMode: boolean;
  },
): THREE.Group {
  const wrapper = new THREE.Group();
  raw.updateMatrixWorld(true);

  if (!options.keepNativeRoadOrigin) {
    const box = new THREE.Box3().setFromObject(raw);
    if (!box.isEmpty()) {
      const centerX = (box.min.x + box.max.x) * 0.5;
      const centerZ = (box.min.z + box.max.z) * 0.5;
      raw.position.y -= box.min.y;
      if (options.centerXZ) {
        raw.position.x -= centerX;
        raw.position.z -= centerZ;
      }
    }
  } else {
    // Road GLBs in public/City have asphalt at y = -0.10 and sidewalk curb at y = +0.10.
    // Lifting by +0.10 puts asphalt cleanly at y = 0.00!
    raw.position.y += 0.1;
  }

  const processedMaterials = new Map<THREE.Material, THREE.Material>();

  raw.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = options.shadows && !options.keepNativeRoadOrigin;
      child.receiveShadow = options.shadows;
      // Avoid generating hundreds of extra BackSide outline shells on multi-mesh GLB buildings/roads
      child.userData.__noOutline = true;

      if (Array.isArray(child.material)) {
        child.material = child.material.map((m) => {
          const cached = processedMaterials.get(m);
          if (cached) return cached;
          const next = optimizeMaterialForCity(
            m,
            options.sharedTextures,
            options.protectedTextures,
            options.useToon,
            options.lowMemoryMode,
          );
          processedMaterials.set(m, next);
          return next;
        });
      } else if (child.material) {
        const cached = processedMaterials.get(child.material);
        if (cached) {
          child.material = cached;
        } else {
          const next = optimizeMaterialForCity(
            child.material,
            options.sharedTextures,
            options.protectedTextures,
            options.useToon,
            options.lowMemoryMode,
          );
          processedMaterials.set(child.material, next);
          child.material = next;
        }
      }
    }
  });

  wrapper.add(raw);
  return wrapper;
}

function disposeObjectTree(
  root: THREE.Object3D,
  protectedTextures: Set<THREE.Texture>,
): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        materials.add(mat);
        for (const val of Object.values(mat)) {
          if (val && typeof val === 'object' && 'isTexture' in val && val.isTexture) {
            const t = val as THREE.Texture;
            if (!protectedTextures.has(t)) {
              textures.add(t);
            }
          }
        }
      }
    }
  });

  textures.forEach((t) => disposeEmbeddedTexture(t, protectedTextures));
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}

export async function loadCityAssetLibrary(options: {
  shadows: boolean;
  lowMemoryMode?: boolean;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<CityAssetLibrary> {
  const lowMemoryMode = Boolean(options.lowMemoryMode);
  const useToon = isToonInkQuality();
  const templates = new Map<CityModelKey, THREE.Group>();

  // Step 1: Load the 3 shared city texture atlases ONCE (prevents ~310MB of duplicate embedded GLB textures!)
  const atlasMaxDim = lowMemoryMode ? 512 : 1024;
  const disableMipmaps = lowMemoryMode || useToon;

  const [textures1, roads, roadSigns] = await Promise.all([
    loadSharedTexture(SHARED_TEXTURE_URLS.textures1, atlasMaxDim, disableMipmaps, options.signal),
    loadSharedTexture(SHARED_TEXTURE_URLS.roads, atlasMaxDim, disableMipmaps, options.signal),
    lowMemoryMode
      ? Promise.resolve(null)
      : loadSharedTexture(SHARED_TEXTURE_URLS.roadSigns, 512, disableMipmaps, options.signal),
  ]);

  const sharedTextures: SharedCityTextures = { textures1, roads, roadSigns };
  const protectedTextures = new Set<THREE.Texture>();
  if (textures1) protectedTextures.add(textures1);
  if (roads) protectedTextures.add(roads);
  if (roadSigns) protectedTextures.add(roadSigns);
  protectedTextures.add(getSharedToonGradient());

  const disposeSharedTextures = () => {
    textures1?.dispose();
    roads?.dispose();
    roadSigns?.dispose();
  };

  if (options.signal?.aborted) {
    disposeSharedTextures();
    return {
      clone: (key: CityModelKey) => createFallbackTemplate(key),
      dispose: () => {},
    };
  }

  options.onProgress?.(10);

  const allEntries = Object.entries(CITY_MODEL_PATHS) as Array<[CityModelKey, string]>;
  const entriesToLoad = lowMemoryMode
    ? allEntries.filter(([key]) => !(key in LOW_MEMORY_ALIASES))
    : allEntries;

  const total = entriesToLoad.length;
  let completed = 0;

  const loader = new GLTFLoader();

  // Load with bounded concurrency (1 at a time on Smart TV, 3 on desktop)
  // so peak RAM during GLB parsing & ImageBitmap decoding never triggers browser OOM.
  const concurrency = lowMemoryMode ? 1 : 3;
  let nextIdx = 0;

  const worker = async () => {
    while (nextIdx < entriesToLoad.length) {
      if (options.signal?.aborted) return;
      const idx = nextIdx++;
      const [key, url] = entriesToLoad[idx];

      try {
        const gltf = await loader.loadAsync(url);
        if (options.signal?.aborted) {
          disposeObjectTree(gltf.scene, protectedTextures);
          return;
        }
        const isRoad = key.startsWith('road_');
        const normalized = normalizeModel(gltf.scene, {
          centerXZ: !isRoad,
          keepNativeRoadOrigin: isRoad,
          shadows: options.shadows,
          sharedTextures,
          protectedTextures,
          useToon,
          lowMemoryMode,
        });
        templates.set(key, normalized);
      } catch {
        templates.set(key, createFallbackTemplate(key));
      } finally {
        completed += 1;
        const pct = 10 + Math.round((completed / Math.max(1, total)) * 90);
        options.onProgress?.(Math.min(99, pct));
      }

      // Give Smart TV GC / UI thread a brief breather between GLBs
      if (lowMemoryMode && !options.signal?.aborted) {
        await new Promise<void>((r) => setTimeout(r, 12));
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (options.signal?.aborted) {
    templates.forEach((tpl) => disposeObjectTree(tpl, protectedTextures));
    templates.clear();
    disposeSharedTextures();
  }

  const resolveKey = (key: CityModelKey): CityModelKey => {
    if (templates.has(key)) return key;
    const alias = LOW_MEMORY_ALIASES[key];
    if (alias && templates.has(alias)) return alias;
    return key;
  };

  return {
    clone: (key: CityModelKey) => {
      const resolved = resolveKey(key);
      const tpl = templates.get(resolved) ?? createFallbackTemplate(key);
      return tpl.clone(true);
    },
    dispose: () => {
      templates.forEach((tpl) => disposeObjectTree(tpl, protectedTextures));
      templates.clear();
      disposeSharedTextures();
    },
  };
}
