import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getSharedToonGradient, isToonInkQuality } from '../../utils/tvPerformance';

export interface PomniBossRig {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  spineBone: THREE.Bone | null;
  chestBone: THREE.Bone | null;
  leftUpperArm: THREE.Bone | null;
  rightUpperArm: THREE.Bone | null;
  leftForearm: THREE.Bone | null;
  rightForearm: THREE.Bone | null;
  restRotations: Map<THREE.Bone, THREE.Euler>;
  dispose: () => void;
}

function downscaleTextureIfNeeded(
  tex: THREE.Texture,
  maxDim: number,
  disableMipmaps: boolean,
): THREE.Texture {
  const img = tex.image as
    | (HTMLImageElement & { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number; close?: () => void })
    | ImageBitmap
    | undefined;
  if (!img || typeof document === 'undefined') return tex;

  const w = ('naturalWidth' in img && img.naturalWidth) || img.width || 0;
  const h = ('naturalHeight' in img && img.naturalHeight) || img.height || 0;
  if (w <= maxDim && h <= maxDim) {
    if (disableMipmaps) {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
    }
    return tex;
  }

  try {
    const scale = maxDim / Math.max(w, h);
    const cw = Math.max(32, Math.round(w * scale));
    const ch = Math.max(32, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return tex;

    ctx.drawImage(img as CanvasImageSource, 0, 0, cw, ch);
    const resized = new THREE.CanvasTexture(canvas);
    resized.flipY = tex.flipY;
    resized.colorSpace = THREE.SRGBColorSpace;
    resized.wrapS = tex.wrapS;
    resized.wrapT = tex.wrapT;
    if (disableMipmaps) {
      resized.generateMipmaps = false;
      resized.minFilter = THREE.LinearFilter;
      resized.magFilter = THREE.LinearFilter;
    }
    resized.needsUpdate = true;

    if ('close' in img && typeof img.close === 'function') {
      try {
        img.close();
      } catch {
        // Ignore already-closed ImageBitmap
      }
    }
    tex.dispose();
    return resized;
  } catch {
    return tex;
  }
}

export async function loadPomniBossModel(options: {
  lowMemoryMode: boolean;
  targetHeight?: number;
  anisotropy?: number;
  signal?: AbortSignal;
}): Promise<PomniBossRig> {
  const targetHeight = options.targetHeight ?? 11.5;
  const useToon = isToonInkQuality();
  const isUltraQuality = !options.lowMemoryMode && !useToon;
  const maxTexDim = options.lowMemoryMode ? 512 : isUltraQuality ? Infinity : 1024;
  const disableMipmaps = options.lowMemoryMode || useToon;
  const targetAnisotropy = isUltraQuality ? Math.max(1, options.anisotropy ?? 16) : 1;

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/pomni.glb');

  if (options.signal?.aborted) {
    disposePomniTree(gltf.scene);
    throw new Error('Aborted');
  }

  const root = new THREE.Group();
  const model = gltf.scene;

  // Optimize materials & downscale oversized embedded PNGs only on Smart TV / Toon mode;
  // in YouTube Ultra 4K mode keep 100% original textures, mipmaps & max anisotropic filtering.
  const processedMats = new Map<THREE.Material, THREE.Material>();
  const bonesByName = new Map<string, THREE.Bone>();

  const configureUltraTexture = (tex: THREE.Texture | null | undefined, isColor: boolean) => {
    if (!tex) return;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = targetAnisotropy;
    tex.needsUpdate = true;
  };

  model.traverse((obj) => {
    if (obj instanceof THREE.Bone) {
      bonesByName.set(obj.name, obj);
    }

    if (obj instanceof THREE.Mesh) {
      obj.frustumCulled = false; // Prevent SkinnedMesh culling pops when animated
      obj.castShadow = isUltraQuality;
      obj.receiveShadow = isUltraQuality;
      obj.userData.__noOutline = true;

      const convertMat = (m: THREE.Material): THREE.Material => {
        const cached = processedMats.get(m);
        if (cached) return cached;

        const std = m as THREE.MeshStandardMaterial;
        let nextMap = std.map ?? null;
        if (nextMap) {
          if (isUltraQuality) {
            configureUltraTexture(nextMap, true);
          } else {
            nextMap = downscaleTextureIfNeeded(nextMap, maxTexDim, disableMipmaps);
            nextMap.colorSpace = THREE.SRGBColorSpace;
          }
        }

        // Keep full PBR maps with 16x anisotropy in Ultra 4K; release extra PBR maps on TV / Toon mode
        if (isUltraQuality) {
          configureUltraTexture(std.normalMap, false);
          configureUltraTexture(std.roughnessMap, false);
          configureUltraTexture(std.metalnessMap, false);
          configureUltraTexture(std.aoMap, false);
          configureUltraTexture(std.bumpMap, false);
          configureUltraTexture(std.emissiveMap, true);
        } else {
          const extraKeys: Array<keyof THREE.MeshStandardMaterial> = [
            'normalMap',
            'roughnessMap',
            'metalnessMap',
            'aoMap',
            'bumpMap',
          ];
          for (const k of extraKeys) {
            const val = std[k] as THREE.Texture | null | undefined;
            if (val && typeof val === 'object' && 'isTexture' in val) {
              val.dispose();
              (std as unknown as Record<string, unknown>)[k] = null;
            }
          }
        }

        let out: THREE.Material = m;
        if (useToon && !(m instanceof THREE.MeshToonMaterial) && !(m instanceof THREE.MeshBasicMaterial)) {
          const toon = new THREE.MeshToonMaterial({
            color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
            map: nextMap ?? undefined,
            gradientMap: getSharedToonGradient(),
            transparent: m.transparent,
            opacity: m.opacity,
            alphaTest: m.alphaTest,
            side: m.side,
            vertexColors: m.vertexColors,
          });
          toon.name = m.name;
          std.map = null;
          m.dispose();
          out = toon;
        } else if (nextMap !== std.map) {
          std.map = nextMap;
          std.needsUpdate = true;
        }

        if (!useToon && out instanceof THREE.MeshStandardMaterial) {
          out.roughness = out.roughnessMap ? 0.92 : Math.max(out.roughness ?? 0.75, 0.84);
          out.metalness = Math.min(out.metalness ?? 0, 0.05);
          out.envMapIntensity = 0.1;
          out.needsUpdate = true;
        }

        processedMats.set(m, out);
        return out;
      };

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map(convertMat);
      } else if (obj.material) {
        obj.material = convertMat(obj.material);
      }
    }
  });

  // Normalize Pomni's size to towering giant boss height & center on floor y = 0
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale = size.y > 0.01 ? targetHeight / size.y : 1;
    model.scale.multiplyScalar(scale);
    model.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = new THREE.Vector3();
    scaledBox.getCenter(scaledCenter);
    model.position.x -= scaledCenter.x;
    model.position.z -= scaledCenter.z;
    model.position.y -= scaledBox.min.y;
  }

  root.add(model);

  const spineBone = bonesByName.get('spine.001') ?? bonesByName.get('spine') ?? null;
  const chestBone = bonesByName.get('spine.003') ?? bonesByName.get('spine.002') ?? null;
  const leftUpperArm = bonesByName.get('upper_arm.L') ?? null;
  const rightUpperArm = bonesByName.get('upper_arm.R') ?? null;
  const leftForearm = bonesByName.get('forearm.L') ?? null;
  const rightForearm = bonesByName.get('forearm.R') ?? null;

  // Capture rest rotations so procedural throws & idle sway cleanly offset bind pose
  const restRotations = new Map<THREE.Bone, THREE.Euler>();
  for (const b of [spineBone, chestBone, leftUpperArm, rightUpperArm, leftForearm, rightForearm]) {
    if (b) restRotations.set(b, b.rotation.clone());
  }

  return {
    root,
    modelRoot: model,
    spineBone,
    chestBone,
    leftUpperArm,
    rightUpperArm,
    leftForearm,
    rightForearm,
    restRotations,
    dispose: () => disposePomniTree(root),
  };
}

function disposePomniTree(root: THREE.Object3D): void {
  const sharedGrad = getSharedToonGradient();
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
          if (v && typeof v === 'object' && 'isTexture' in v && v.isTexture && v !== sharedGrad) {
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
