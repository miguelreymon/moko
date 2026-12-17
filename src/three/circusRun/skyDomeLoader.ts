import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface SkyDomeRig {
  root: THREE.Group;
  update: (cameraPos: THREE.Vector3, timeSec: number) => void;
  setNightBlend: (t: number) => void;
  dispose: () => void;
}

function downscaleSkyTextureIfNeeded(tex: THREE.Texture, maxDim: number): THREE.Texture {
  const img = tex.image as
    | (HTMLImageElement & {
        naturalWidth?: number;
        naturalHeight?: number;
        width?: number;
        height?: number;
        close?: () => void;
      })
    | ImageBitmap
    | undefined;
  if (!img || typeof document === 'undefined') return tex;

  const w = ('naturalWidth' in img && img.naturalWidth) || img.width || 0;
  const h = ('naturalHeight' in img && img.naturalHeight) || img.height || 0;
  if (w <= maxDim && h <= maxDim) return tex;

  try {
    const scale = maxDim / Math.max(w, h);
    const cw = Math.max(128, Math.round(w * scale));
    const ch = Math.max(128, Math.round(h * scale));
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
    resized.generateMipmaps = false;
    resized.minFilter = THREE.LinearFilter;
    resized.magFilter = THREE.LinearFilter;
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

/**
 * Loads public/unreal_engine_4_sky.glb (bright daytime blue & fluffy white clouds dome),
 * configures fog-free sky material so horizon haze never washes out clouds, and keeps
 * luminance below bloom threshold so carnival neon bulbs glow distinctly against the sky.
 */
export async function loadSkyDomeEnvironment(options: {
  lowMemoryMode: boolean;
  anisotropy?: number;
  signal?: AbortSignal;
}): Promise<SkyDomeRig> {
  const lowMemoryMode = Boolean(options.lowMemoryMode);
  const targetAnisotropy = lowMemoryMode ? 2 : Math.max(4, options.anisotropy ?? 16);

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/unreal_engine_4_sky.glb');

  if (options.signal?.aborted) {
    disposeSkyTree(gltf.scene);
    throw new Error('Aborted');
  }

  const root = new THREE.Group();
  root.visible = false;

  const skyInner = gltf.scene;
  const createdMaterials: THREE.Material[] = [];
  const skyEntries: Array<{ mat: THREE.MeshBasicMaterial; dayColor: THREE.Color }> = [];

  skyInner.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    obj.frustumCulled = false;
    obj.renderOrder = -10;

    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const oldTex = (srcMat as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial | undefined)?.map ?? null;

    let finalTex: THREE.Texture | null = oldTex;
    if (finalTex) {
      if (lowMemoryMode) {
        finalTex = downscaleSkyTextureIfNeeded(finalTex, 1024);
      } else {
        finalTex.generateMipmaps = true;
        finalTex.minFilter = THREE.LinearMipmapLinearFilter;
        finalTex.magFilter = THREE.LinearFilter;
        finalTex.anisotropy = targetAnisotropy;
      }
      finalTex.colorSpace = THREE.SRGBColorSpace;
      finalTex.needsUpdate = true;
    }

    const dayColor = lowMemoryMode ? new THREE.Color(0xffffff) : new THREE.Color(1.06, 1.1, 1.16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: finalTex,
      color: dayColor.clone(),
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
      toneMapped: !lowMemoryMode,
    });

    if (srcMat && srcMat !== skyMat) {
      srcMat.dispose();
    }
    createdMaterials.push(skyMat);
    skyEntries.push({ mat: skyMat, dayColor });
    obj.material = skyMat;
  });

  // Source mesh radius is ~40.96 -> scale to ~365m radius (comfortably inside camera.far = 560m)
  skyInner.scale.setScalar(8.9);
  skyInner.position.set(0, -28, 0);
  root.add(skyInner);

  const update = (cameraPos: THREE.Vector3, timeSec: number) => {
    root.position.copy(cameraPos);
    skyInner.rotation.y = timeSec * 0.008;
  };

  const nightColor = new THREE.Color(0.08, 0.1, 0.28);
  const setNightBlend = (t: number) => {
    const f = THREE.MathUtils.clamp(t, 0, 1);
    for (let i = 0; i < skyEntries.length; i++) {
      skyEntries[i].mat.color.copy(skyEntries[i].dayColor).lerp(nightColor, f);
    }
  };

  return {
    root,
    update,
    setNightBlend,
    dispose: () => {
      createdMaterials.forEach((m) => m.dispose());
      disposeSkyTree(root);
    },
  };
}

function disposeSkyTree(root: THREE.Object3D): void {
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
