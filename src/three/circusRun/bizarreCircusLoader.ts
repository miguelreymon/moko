import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface BizarreCircusEnvRig {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  eyeHeight: number;
  arenaRadius: number;
  dispose: () => void;
}

/**
 * Loads public/bizzare_circus_environment.glb, preserves its stylized KHR_materials_unlit look,
 * normalizes its Sketchfab FBX coordinate scale so the arena floor center sits cleanly at (0, 0, 0),
 * and disables frustum culling on skinned meshes so giant animated circus hands never pop out.
 */
export async function loadBizarreCircusEnvironment(options: {
  lowMemoryMode: boolean;
  targetArenaSpan?: number;
  signal?: AbortSignal;
}): Promise<BizarreCircusEnvRig> {
  const targetSpan = options.targetArenaSpan ?? 68;
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/bizzare_circus_environment.glb');

  if (options.signal?.aborted) {
    disposeTree(gltf.scene);
    throw new Error('Aborted');
  }

  const root = new THREE.Group();
  const model = gltf.scene;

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
        const basic = m as THREE.MeshBasicMaterial;
        if (basic.map) {
          basic.map.colorSpace = THREE.SRGBColorSpace;
          if (options.lowMemoryMode) {
            basic.map.generateMipmaps = false;
            basic.map.minFilter = THREE.LinearFilter;
            basic.map.magFilter = THREE.LinearFilter;
          }
          basic.map.needsUpdate = true;
        }
        // Ensure double-sided visibility where thin tent drapes/planes might be viewed from inside
        if (m.name?.toLowerCase().includes('plane') || m.name?.toLowerCase().includes('diffuse')) {
          m.side = THREE.DoubleSide;
        }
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

  return {
    root,
    modelRoot: model,
    eyeHeight: 4.2,
    arenaRadius,
    dispose: () => disposeTree(root),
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
