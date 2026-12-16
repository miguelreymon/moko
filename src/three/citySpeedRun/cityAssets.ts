import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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

export interface CityAssetLibrary {
  clone: (key: CityModelKey) => THREE.Group;
  dispose: () => void;
}

function createFallbackTemplate(key: CityModelKey): THREE.Group {
  const g = new THREE.Group();
  let geo: THREE.BufferGeometry;
  let color = 0x64748b;

  if (key.startsWith('road_')) {
    geo = new THREE.BoxGeometry(15, 0.2, 15);
    color = 0x334155;
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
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

  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
  mesh.geometry.computeBoundingBox();
  const minY = mesh.geometry.boundingBox?.min.y ?? 0;
  mesh.position.y = -minY;
  g.add(mesh);
  return g;
}

function normalizeModel(
  raw: THREE.Object3D,
  options: { centerXZ: boolean; keepNativeRoadOrigin?: boolean; shadows: boolean },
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

  raw.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = options.shadows && !options.keepNativeRoadOrigin;
      child.receiveShadow = true;
    }
  });

  wrapper.add(raw);
  return wrapper;
}

function disposeObjectTree(root: THREE.Object3D): void {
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
            textures.add(val as THREE.Texture);
          }
        }
      }
    }
  });

  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}

export async function loadCityAssetLibrary(options: {
  shadows: boolean;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<CityAssetLibrary> {
  const templates = new Map<CityModelKey, THREE.Group>();
  const entries = Object.entries(CITY_MODEL_PATHS) as Array<[CityModelKey, string]>;
  const total = entries.length;
  let completed = 0;

  const manager = new THREE.LoadingManager();
  manager.onProgress = (_url, itemsLoaded, itemsTotal) => {
    if (itemsTotal > 0) {
      const pct = Math.min(99, Math.round((itemsLoaded / itemsTotal) * 100));
      options.onProgress?.(pct);
    }
  };

  const loader = new GLTFLoader(manager);

  await Promise.all(
    entries.map(async ([key, url]) => {
      if (options.signal?.aborted) return;
      try {
        const gltf = await loader.loadAsync(url);
        if (options.signal?.aborted) {
          disposeObjectTree(gltf.scene);
          return;
        }
        const isRoad = key.startsWith('road_');
        const normalized = normalizeModel(gltf.scene, {
          centerXZ: !isRoad,
          keepNativeRoadOrigin: isRoad,
          shadows: options.shadows,
        });
        templates.set(key, normalized);
      } catch {
        templates.set(key, createFallbackTemplate(key));
      } finally {
        completed += 1;
        options.onProgress?.(Math.round((completed / total) * 100));
      }
    }),
  );

  if (options.signal?.aborted) {
    templates.forEach((tpl) => disposeObjectTree(tpl));
    templates.clear();
  }

  return {
    clone: (key: CityModelKey) => {
      const tpl = templates.get(key) ?? createFallbackTemplate(key);
      return tpl.clone(true);
    },
    dispose: () => {
      templates.forEach((tpl) => disposeObjectTree(tpl));
      templates.clear();
    },
  };
}
