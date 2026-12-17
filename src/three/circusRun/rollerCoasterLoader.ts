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

// Camera seated dead-center inside Vehiculo_5 front row so both rails, cockpit sides, and front orange nose are clearly framed
const SEAT_EYE_LOCAL = new THREE.Vector3(0, 0.66, 0.18);
const SEAT_LOOK_LOCAL = new THREE.Vector3(0, -0.72, -6.0);
const LOCAL_UP = new THREE.Vector3(0, 1, 0);
const _vehWorldPos = new THREE.Vector3();
const _vehWorldQuat = new THREE.Quaternion();
const _seatOffsetWorld = new THREE.Vector3();
const _lookWorldPos = new THREE.Vector3();
const _lookOffsetWorld = new THREE.Vector3();
const _upWorld = new THREE.Vector3();
const _rootInvQuat = new THREE.Quaternion();
const _railEuler = new THREE.Euler(0, Math.PI, 0, 'YXZ');
const _railQuat = new THREE.Quaternion();

function smoothstepRange(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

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
  const railMeshes: THREE.Mesh[] = [];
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

    if (lowerName === 'object_8' || lowerName === 'object_10') {
      railMeshes.push(obj);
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
  root.updateMatrixWorld(true);

  // Sample exact return-track rail profile (unscaled GLB frame where return track lies on X in [2.55..3.78], Z in [-24..+22])
  // so the cart hugs the real steel rails instead of floating above the bunny hill in raw animation keyframes t=128..155.
  const RAIL_Z0 = -24;
  const RAIL_Z1 = 22;
  const RAIL_STEP = 0.5;
  const RAIL_N = Math.round((RAIL_Z1 - RAIL_Z0) / RAIL_STEP) + 1;
  const railProfileY = new Float32Array(RAIL_N);
  if (railMeshes.length > 0) {
    const rawBins = new Float32Array(RAIL_N);
    rawBins.fill(-999);
    const invModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const tmpM = new THREE.Matrix4();
    const tmpV = new THREE.Vector3();
    for (const m of railMeshes) {
      const posAttr = m.geometry.attributes.position;
      if (!posAttr) continue;
      tmpM.multiplyMatrices(invModel, m.matrixWorld);
      for (let i = 0; i < posAttr.count; i++) {
        tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(tmpM);
        if (tmpV.x > 2.55 && tmpV.x < 3.78 && tmpV.y < 6.0 && tmpV.z >= RAIL_Z0 - 0.65 && tmpV.z <= RAIL_Z1 + 0.65) {
          const iMin = Math.max(0, Math.floor((tmpV.z - 0.65 - RAIL_Z0) / RAIL_STEP));
          const iMax = Math.min(RAIL_N - 1, Math.ceil((tmpV.z + 0.65 - RAIL_Z0) / RAIL_STEP));
          for (let bi = iMin; bi <= iMax; bi++) {
            const zc = RAIL_Z0 + bi * RAIL_STEP;
            if (Math.abs(tmpV.z - zc) < 0.65 && tmpV.y > rawBins[bi]) {
              rawBins[bi] = tmpV.y;
            }
          }
        }
      }
    }
    for (let i = 0; i < RAIL_N; i++) {
      if (rawBins[i] <= -99) {
        rawBins[i] = i > 0 ? rawBins[i - 1] : 0.5;
      }
    }
    const tmpBuf = new Float32Array(RAIL_N);
    const gauss = (src: Float32Array, dst: Float32Array) => {
      for (let i = 0; i < RAIL_N; i++) {
        const i0 = Math.max(0, i - 2);
        const i1 = Math.max(0, i - 1);
        const i2 = i;
        const i3 = Math.min(RAIL_N - 1, i + 1);
        const i4 = Math.min(RAIL_N - 1, i + 2);
        dst[i] = (src[i0] + 4 * src[i1] + 6 * src[i2] + 4 * src[i3] + src[i4]) / 16;
      }
    };
    gauss(rawBins, tmpBuf);
    gauss(tmpBuf, railProfileY);
  } else {
    railProfileY.fill(0.5);
  }

  const sampleReturnRail = (z: number): { topY: number; slope: number } => {
    const f = THREE.MathUtils.clamp((z - RAIL_Z0) / RAIL_STEP, 0, RAIL_N - 1.001);
    const i = Math.floor(f);
    const u = f - i;
    const topY = THREE.MathUtils.lerp(railProfileY[i], railProfileY[i + 1], u);
    const im = Math.max(0, i - 1);
    const ip = Math.min(RAIL_N - 1, i + 2);
    const slope = (railProfileY[ip] - railProfileY[im]) / ((ip - im) * RAIL_STEP);
    return { topY, slope };
  };

  const mixer = new THREE.AnimationMixer(model);
  const clip =
    THREE.AnimationClip.findByName(gltf.animations, 'Move') || gltf.animations[0] || null;
  const animDuration = clip ? clip.duration : 160.8;
  const action = clip ? mixer.clipAction(clip) : null;

  const pivotNode = model.getObjectByName('Pivot_4') || model;
  const seatNode = model.getObjectByName('Vehiculo_5') || pivotNode;

  const setRideAnimTime = (animSec: number) => {
    if (!action) return;
    const wrapped =
      animDuration > 0.1
        ? ((animSec % animDuration) + animDuration) % animDuration
        : THREE.MathUtils.clamp(animSec, 0, 0);
    action.time = Math.min(Math.max(0, animDuration - 0.004), wrapped);
    mixer.update(0);

    // Keep Vehiculo_5 glued smoothly onto the actual bunny-hill return rails (t=127.85..156.5)
    if (wrapped >= 127.85 && wrapped <= 156.5 && pivotNode !== model) {
      const w =
        smoothstepRange(127.85, 128.45, wrapped) *
        (1 - smoothstepRange(153.5, 156.5, wrapped));
      if (w > 0.001) {
        const rail = sampleReturnRail(pivotNode.position.z);
        pivotNode.position.y = THREE.MathUtils.lerp(pivotNode.position.y, rail.topY + 0.16, w);
        _railEuler.set(Math.atan2(rail.slope, 1), Math.PI, 0, 'YXZ');
        _railQuat.setFromEuler(_railEuler);
        pivotNode.quaternion.slerp(_railQuat, w);
      }
    }

    root.updateMatrixWorld(true);
  };

  if (action) {
    action.play();
    action.paused = true;
    setRideAnimTime(8.85);
  }

  const getSeatPoseInRoot = (
    outPos: THREE.Vector3,
    outLookTarget: THREE.Vector3,
    outUp: THREE.Vector3,
  ) => {
    root.updateMatrixWorld(true);
    seatNode.getWorldPosition(_vehWorldPos);
    seatNode.getWorldQuaternion(_vehWorldQuat);

    _seatOffsetWorld
      .copy(SEAT_EYE_LOCAL)
      .multiplyScalar(0.78)
      .applyQuaternion(_vehWorldQuat);
    _lookOffsetWorld
      .copy(SEAT_LOOK_LOCAL)
      .multiplyScalar(0.78)
      .applyQuaternion(_vehWorldQuat);

    _lookWorldPos.copy(_vehWorldPos).add(_lookOffsetWorld);
    _vehWorldPos.add(_seatOffsetWorld);

    root.worldToLocal(_vehWorldPos);
    root.worldToLocal(_lookWorldPos);

    root.getWorldQuaternion(_rootInvQuat).invert();
    _upWorld.copy(LOCAL_UP).applyQuaternion(_vehWorldQuat).applyQuaternion(_rootInvQuat).normalize();

    outPos.copy(_vehWorldPos);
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
