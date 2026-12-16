import * as THREE from 'three';
import { getSharedToonGradient, isToonInkQuality } from '../utils/tvPerformance';

const MAX_OUTLINES_PER_SCENE = 240;
const FLAT_GEOMETRY_TYPES = new Set([
  'PlaneGeometry',
  'CircleGeometry',
  'RingGeometry',
  'ShapeGeometry',
]);

let installed = false;
let designLabHostEl: HTMLElement | null = null;
let sharedOutlineMat: THREE.MeshBasicMaterial | null = null;

const processedMeshes = new WeakSet<THREE.Mesh>();
const convertedMats = new WeakMap<THREE.Material, THREE.MeshToonMaterial>();
const sceneScanMeta = new WeakMap<
  THREE.Scene,
  { childCount: number; lastScanMs: number; outlineCount: number }
>();

export function setDesignLabHostElement(host: HTMLElement | null): void {
  designLabHostEl = host;
}

function getOutlineMaterial(): THREE.MeshBasicMaterial {
  if (!sharedOutlineMat) {
    sharedOutlineMat = new THREE.MeshBasicMaterial({
      color: 0x090d16,
      side: THREE.BackSide,
    });
  }
  return sharedOutlineMat;
}

function upgradeToToonMaterial(mat: THREE.Material): THREE.Material {
  if (
    mat instanceof THREE.MeshToonMaterial ||
    mat instanceof THREE.MeshBasicMaterial ||
    mat instanceof THREE.ShaderMaterial ||
    mat instanceof THREE.PointsMaterial ||
    mat instanceof THREE.LineBasicMaterial ||
    mat instanceof THREE.SpriteMaterial
  ) {
    return mat;
  }

  const cached = convertedMats.get(mat);
  if (cached) return cached;

  const anyMat = mat as THREE.MeshStandardMaterial;
  const toon = new THREE.MeshToonMaterial({
    color: anyMat.color ? anyMat.color.clone() : new THREE.Color(0xffffff),
    map: anyMat.map ?? undefined,
    gradientMap: getSharedToonGradient(),
    emissive: anyMat.emissive ? anyMat.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: anyMat.emissiveMap ?? undefined,
    emissiveIntensity: anyMat.emissiveIntensity ?? 0,
    transparent: mat.transparent,
    opacity: mat.opacity,
    depthWrite: mat.depthWrite,
    alphaTest: mat.alphaTest,
    side: mat.side,
    vertexColors: mat.vertexColors,
  });

  convertedMats.set(mat, toon);
  return toon;
}

function shouldOutlineMesh(mesh: THREE.Mesh): boolean {
  if (
    mesh instanceof THREE.InstancedMesh ||
    mesh instanceof THREE.SkinnedMesh ||
    mesh.userData.__isMokoOutline ||
    mesh.userData.__noOutline
  ) {
    return false;
  }

  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  if (
    !mat ||
    mat.transparent ||
    mat instanceof THREE.MeshBasicMaterial ||
    mat instanceof THREE.ShaderMaterial
  ) {
    return false;
  }

  const geo = mesh.geometry;
  if (!geo || FLAT_GEOMETRY_TYPES.has(geo.type)) {
    return false;
  }

  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const radius = geo.boundingSphere?.radius ?? 0;
  if (radius <= 0.14 || radius > 9.5) {
    return false;
  }

  if (!geo.boundingBox) geo.computeBoundingBox();
  if (geo.boundingBox) {
    const dx = geo.boundingBox.max.x - geo.boundingBox.min.x;
    const dy = geo.boundingBox.max.y - geo.boundingBox.min.y;
    const dz = geo.boundingBox.max.z - geo.boundingBox.min.z;
    if (Math.min(dx, dy, dz) <= 0.025) {
      return false;
    }
  }

  return true;
}

function applyToonInkPass(scene: THREE.Scene, nowMs: number): void {
  const meta = sceneScanMeta.get(scene) ?? {
    childCount: -1,
    lastScanMs: 0,
    outlineCount: 0,
  };

  if (
    meta.childCount === scene.children.length &&
    nowMs - meta.lastScanMs < 450
  ) {
    return;
  }

  meta.childCount = scene.children.length;
  meta.lastScanMs = nowMs;

  const outlineMat = getOutlineMaterial();

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData.__isMokoOutline) return;
    if (processedMeshes.has(obj)) return;

    processedMeshes.add(obj);

    if (obj.material) {
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => upgradeToToonMaterial(m));
      } else {
        obj.material = upgradeToToonMaterial(obj.material);
      }
    }

    if (
      meta.outlineCount < MAX_OUTLINES_PER_SCENE &&
      (meta.outlineCount < 110 || obj.matrixAutoUpdate) &&
      !obj.userData.__mokoTvOutline &&
      shouldOutlineMesh(obj)
    ) {
      const outline = new THREE.Mesh(obj.geometry, outlineMat);
      outline.userData.__isMokoOutline = true;
      outline.scale.setScalar(1.055);
      outline.castShadow = false;
      outline.receiveShadow = false;
      obj.add(outline);
      obj.userData.__mokoTvOutline = outline;
      meta.outlineCount += 1;
    }
  });

  sceneScanMeta.set(scene, meta);
}

/**
 * Installs a lightweight global WebGL render hook that enforces Toon + Ink
 * styling across all 3D games when GraphicsQualityMode is 'toon-ink'
 * (automatically yielding to DesignLabRenderBridge when inside the Design Lab).
 */
export function installGlobalToonInkPipeline(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const proto = THREE.WebGLRenderer.prototype;
  const origRender = proto.render;

  proto.render = function toonInkPatchedRender(
    this: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    const insideDesignLab =
      Boolean(designLabHostEl && designLabHostEl.contains(this.domElement));

    if (!insideDesignLab && isToonInkQuality()) {
      this.shadowMap.enabled = false;
      if (this.toneMapping !== THREE.NoToneMapping) {
        this.toneMapping = THREE.NoToneMapping;
      }
      applyToonInkPass(scene, performance.now());
    }

    return origRender.call(this, scene, camera);
  };
}
