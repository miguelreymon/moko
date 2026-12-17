import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface RollerCoasterRig {
  root: THREE.Group;
  animDuration: number;
  setRideAnimTime: (animSec: number) => void;
  getSeatPoseInRoot: (
    outPos: THREE.Vector3,
    outLookTarget: THREE.Vector3,
    outUp: THREE.Vector3,
  ) => void;
  dispose: () => void;
}

const COASTER_GLB_URL = '/15_the_fall_3december2019.glb';

// Camera seated inside the cart so both cockpit side walls, front orange hood/nose, and tracks ahead stay clearly visible
const SEAT_EYE_LOCAL = new THREE.Vector3(0, 0.68, 0.42);
const SEAT_LOOK_LOCAL = new THREE.Vector3(0, -0.38, -8.0);
const LOCAL_UP = new THREE.Vector3(0, 1, 0);
const _pivotWorldPos = new THREE.Vector3();
const _pivotWorldQuat = new THREE.Quaternion();
const _seatOffsetWorld = new THREE.Vector3();
const _lookWorldPos = new THREE.Vector3();
const _lookOffsetWorld = new THREE.Vector3();
const _upWorld = new THREE.Vector3();
const _rootInvQuat = new THREE.Quaternion();

export async function loadRollerCoasterRig(
  lowMemoryMode = false,
): Promise<RollerCoasterRig> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(COASTER_GLB_URL);

  const root = new THREE.Group();
  root.visible = false;

  const model = gltf.scene;
  model.scale.setScalar(0.78);

  const seenMats = new Set<THREE.Material>();
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;

    const lowerName = (obj.name || '').toLowerCase();
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];

    // Hide transparent helper box around Pivot_4 (Object_12 / material_0 opacity 0)
    const isInvisibleProxy =
      lowerName === 'object_12' ||
      mats.some((m) => m && m.name === 'material_0' && m.opacity === 0);
    if (isInvisibleProxy) {
      obj.visible = false;
      return;
    }

    obj.castShadow = false;
    obj.receiveShadow = false;
    obj.userData.__noOutline = true;

    for (const m of mats) {
      if (!m || seenMats.has(m)) continue;
      seenMats.add(m);
      const std = m as THREE.MeshStandardMaterial;
      const matName = (std.name || '').toLowerCase();

      if (matName.includes('vehiculo')) {
        std.roughness = 0.35;
        std.metalness = 0.25;
      } else if (matName.includes('metales')) {
        std.roughness = 0.55;
        std.metalness = 0.45;
      } else if (matName.includes('texos') || matName.includes('cartel_fondo')) {
        std.toneMapped = lowMemoryMode;
        if ('emissive' in std && std.emissive) {
          std.emissive.copy(std.color).multiplyScalar(lowMemoryMode ? 0.35 : 0.65);
        }
      }
      std.needsUpdate = true;
    }
  });

  root.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const clip =
    THREE.AnimationClip.findByName(gltf.animations, 'Move') || gltf.animations[0] || null;
  const animDuration = clip ? clip.duration : 160.8;
  const action = clip ? mixer.clipAction(clip) : null;
  if (action) {
    action.play();
    action.paused = true;
    action.time = 8.85;
    mixer.update(0);
  }

  const pivotNode = model.getObjectByName('Pivot_4') || model;

  const setRideAnimTime = (animSec: number) => {
    if (!action) return;
    const clamped = THREE.MathUtils.clamp(animSec, 0, Math.max(0.01, animDuration - 0.02));
    action.time = clamped;
    mixer.update(0);
    root.updateMatrixWorld(true);
  };

  const getSeatPoseInRoot = (
    outPos: THREE.Vector3,
    outLookTarget: THREE.Vector3,
    outUp: THREE.Vector3,
  ) => {
    root.updateMatrixWorld(true);
    pivotNode.getWorldPosition(_pivotWorldPos);
    pivotNode.getWorldQuaternion(_pivotWorldQuat);

    _seatOffsetWorld
      .copy(SEAT_EYE_LOCAL)
      .multiplyScalar(0.78)
      .applyQuaternion(_pivotWorldQuat);
    _lookOffsetWorld
      .copy(SEAT_LOOK_LOCAL)
      .multiplyScalar(0.78)
      .applyQuaternion(_pivotWorldQuat);

    _lookWorldPos.copy(_pivotWorldPos).add(_lookOffsetWorld);
    _pivotWorldPos.add(_seatOffsetWorld);

    root.worldToLocal(_pivotWorldPos);
    root.worldToLocal(_lookWorldPos);

    root.getWorldQuaternion(_rootInvQuat).invert();
    _upWorld.copy(LOCAL_UP).applyQuaternion(_pivotWorldQuat).applyQuaternion(_rootInvQuat).normalize();

    outPos.copy(_pivotWorldPos);
    outLookTarget.copy(_lookWorldPos);
    outUp.copy(_upWorld);
  };

  const dispose = () => {
    mixer.stopAllAction();
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry) geos.add(obj.geometry);
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of list) {
          if (m) mats.add(m);
        }
      }
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  };

  return {
    root,
    animDuration,
    setRideAnimTime,
    getSeatPoseInRoot,
    dispose,
  };
}
