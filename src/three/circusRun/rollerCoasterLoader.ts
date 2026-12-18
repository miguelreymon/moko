import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCartoonMaterial } from '../../utils/tvPerformance';

export interface RollerCoasterRig {
  root: THREE.Group;
  animDuration: number;
  setRideAnimTime: (animSec: number) => void;
  getSeatPoseInRoot: (
    outPos: THREE.Vector3,
    outLookTarget: THREE.Vector3,
    outUp: THREE.Vector3,
    leanX?: number,
    duckY?: number,
  ) => void;
  updateClimbBird: (
    index: number,
    visible: boolean,
    progress01: number,
    cmd: 'LEFT' | 'DUCK' | 'RIGHT',
    flapTimeSec: number,
  ) => void;
  hideClimbBirds: () => void;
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

interface CoasterBirdInstance {
  root: THREE.Group;
  leftWingPivot: THREE.Group;
  rightWingPivot: THREE.Group;
  phaseOffset: number;
}

function createCircusBird(
  bodyHex: number,
  wingHex: number,
  crestHex: number,
  phaseOffset: number,
): CoasterBirdInstance {
  const root = new THREE.Group();
  root.visible = false;

  const bodyMat = createCartoonMaterial({
    color: bodyHex,
    roughness: 0.42,
    metalness: 0.08,
  });
  const bellyMat = createCartoonMaterial({
    color: 0xfef9c3,
    roughness: 0.55,
    metalness: 0.04,
  });
  const wingMat = createCartoonMaterial({
    color: wingHex,
    roughness: 0.4,
    metalness: 0.1,
  });
  const crestMat = createCartoonMaterial({
    color: crestHex,
    roughness: 0.35,
    metalness: 0.08,
  });
  const beakMat = createCartoonMaterial({
    color: 0xf97316,
    roughness: 0.32,
    metalness: 0.12,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), bodyMat);
  body.scale.set(0.92, 0.85, 1.55);
  root.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), bellyMat);
  belly.scale.set(0.88, 0.72, 1.25);
  belly.position.set(0, -0.05, 0.04);
  root.add(belly);

  // Bird faces +Z (flying straight toward camera at +Z inside Vehiculo_5)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), bodyMat);
  head.position.set(0, 0.12, 0.3);
  root.add(head);

  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 8), crestMat);
  crest.position.set(0, 0.27, 0.27);
  crest.rotation.x = -0.38;
  root.add(crest);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.22, 10), beakMat);
  beak.rotation.x = Math.PI * 0.5;
  beak.position.set(0, 0.09, 0.49);
  root.add(beak);

  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), eyeMat);
    eye.position.set(side * 0.095, 0.155, 0.39);
    root.add(eye);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), glintMat);
    glint.position.set(side * 0.105, 0.168, 0.415);
    root.add(glint);
  }

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.34), wingMat);
  tail.position.set(0, 0.04, -0.4);
  tail.rotation.x = 0.24;
  root.add(tail);

  const makeWing = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.14, 0.08, 0.04);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.28), wingMat);
    inner.position.set(side * 0.23, 0, -0.02);
    pivot.add(inner);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.038, 0.2), crestMat);
    tip.position.set(side * 0.56, 0.01, -0.06);
    tip.rotation.y = side * -0.22;
    pivot.add(tip);
    return pivot;
  };

  const leftWingPivot = makeWing(-1);
  const rightWingPivot = makeWing(1);
  root.add(leftWingPivot, rightWingPivot);

  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = false;
      o.receiveShadow = false;
      o.userData.__noOutline = true;
    }
  });

  return { root, leftWingPivot, rightWingPivot, phaseOffset };
}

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

    const convertedMats: THREE.Material[] = [];
    for (const m of mats) {
      if (!m) continue;
      if (lowMemoryMode && m instanceof THREE.MeshStandardMaterial) {
        const cached = m.userData.__tvLambert as THREE.MeshLambertMaterial | undefined;
        if (cached) {
          convertedMats.push(cached);
          continue;
        }
        const matName = (m.name || '').toLowerCase();
        const isSign = matName.includes('texos') || matName.includes('cartel_fondo');
        const lam = new THREE.MeshLambertMaterial({
          name: m.name,
          color: m.color ? m.color.clone() : 0xffffff,
          map: m.map ?? null,
          emissive: isSign && m.color ? m.color.clone().multiplyScalar(0.35) : m.emissive ? m.emissive.clone() : 0x000000,
          emissiveMap: m.emissiveMap ?? null,
          transparent: m.transparent,
          opacity: m.opacity,
          alphaTest: m.alphaTest,
          side: m.side,
        });
        m.userData.__tvLambert = lam;
        convertedMats.push(lam);
        continue;
      }

      if (seenMats.has(m)) continue;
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

    if (lowMemoryMode && convertedMats.length > 0) {
      obj.material = Array.isArray(obj.material) ? convertedMats : convertedMats[0];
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

  // 3 flocks x 3 colorful circus birds (9 total) diving down the track rails toward Vehiculo_5 during the climb
  const flockPalettes: Array<Array<[number, number, number, number]>> = [
    [
      [0xef4444, 0xfacc15, 0x38bdf8, 0.0],
      [0xf97316, 0x84cc16, 0xec4899, 1.4],
      [0xf43f5e, 0xfde047, 0x0ea5e9, 2.8],
    ],
    [
      [0x0284c7, 0xfde047, 0xf97316, 0.6],
      [0x10b981, 0xfacc15, 0xf43f5e, 2.1],
      [0x2563eb, 0x22d3ee, 0xfbbf24, 3.5],
    ],
    [
      [0x9333ea, 0x22d3ee, 0xfacc15, 1.1],
      [0xd946ef, 0xfde047, 0x4ade80, 2.5],
      [0x7c3aed, 0xf97316, 0x38bdf8, 4.0],
    ],
  ];

  const birdFlocks: CoasterBirdInstance[][] = flockPalettes.map((palette) =>
    palette.map(([bodyHex, wingHex, crestHex, phaseOffset]) => {
      const bird = createCircusBird(bodyHex, wingHex, crestHex, phaseOffset);
      seatNode.add(bird.root);
      return bird;
    }),
  );

  const hideClimbBirds = () => {
    for (const flock of birdFlocks) {
      for (const b of flock) {
        b.root.visible = false;
      }
    }
  };

  // Pre-allocated formation offsets for 3-bird flocks (leader + 2 wingmen)
  const LEFT_OFFSETS: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.0, 0.0, 1.0],
    [0.52, 0.28, -1.35, 0.88],
    [0.92, -0.14, -2.5, 0.84],
  ];
  const RIGHT_OFFSETS: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.0, 0.0, 1.0],
    [-0.52, 0.28, -1.35, 0.88],
    [-0.92, -0.14, -2.5, 0.84],
  ];
  const DUCK_OFFSETS: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.0, 0.0, 1.02],
    [-0.64, 0.16, -1.15, 0.9],
    [0.64, 0.16, -1.15, 0.9],
  ];

  const updateClimbBird = (
    index: number,
    visible: boolean,
    progress01: number,
    cmd: 'LEFT' | 'DUCK' | 'RIGHT',
    flapTimeSec: number,
  ) => {
    const flock = birdFlocks[index];
    if (!flock) return;
    if (!visible) {
      for (const b of flock) b.root.visible = false;
      return;
    }

    const p = THREE.MathUtils.clamp(progress01, 0, 1);
    const startX = cmd === 'LEFT' ? 1.5 : cmd === 'RIGHT' ? -1.5 : 0.0;
    const passX = cmd === 'LEFT' ? 0.24 : cmd === 'RIGHT' ? -0.24 : 0.0;
    const startY = cmd === 'DUCK' ? 3.2 : 2.6;
    const passY = cmd === 'DUCK' ? 0.72 : 0.64;

    const swoop = smoothstepRange(0, 0.78, p);
    const baseX = THREE.MathUtils.lerp(startX, passX, swoop);
    const baseY = THREE.MathUtils.lerp(startY, passY, swoop);
    const baseZ = THREE.MathUtils.lerp(-23.0, 4.6, p);

    const offsets = cmd === 'LEFT' ? LEFT_OFFSETS : cmd === 'RIGHT' ? RIGHT_OFFSETS : DUCK_OFFSETS;

    for (let m = 0; m < flock.length; m++) {
      const b = flock[m];
      const [ox, oy, oz, scaleMult] = offsets[m];
      const curZ = baseZ + oz;
      b.root.visible = curZ > -25.5 && curZ < 3.4;
      if (!b.root.visible) continue;

      const bob = Math.sin(flapTimeSec * (11.5 + m * 1.4) + b.phaseOffset) * 0.055;
      const lateralSway = Math.cos(flapTimeSec * 4.5 + b.phaseOffset) * 0.05;
      b.root.position.set(baseX + ox + lateralSway, baseY + oy + bob, curZ);
      b.root.scale.setScalar((0.92 + swoop * 0.14) * scaleMult);
      b.root.rotation.set(
        THREE.MathUtils.lerp(0.28, 0.04, swoop),
        0,
        (startX - passX) * 0.22 * (1 - swoop) + (m === 1 ? 0.08 : m === 2 ? -0.08 : 0),
      );

      const flap = Math.sin(flapTimeSec * (21.5 + m * 2.1) + b.phaseOffset) * 0.76;
      b.leftWingPivot.rotation.z = flap;
      b.rightWingPivot.rotation.z = -flap;
    }
  };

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
    leanX = 0,
    duckY = 0,
  ) => {
    root.updateMatrixWorld(true);
    seatNode.getWorldPosition(_vehWorldPos);
    seatNode.getWorldQuaternion(_vehWorldQuat);

    _seatOffsetWorld
      .set(SEAT_EYE_LOCAL.x + leanX, SEAT_EYE_LOCAL.y - duckY, SEAT_EYE_LOCAL.z)
      .multiplyScalar(0.78)
      .applyQuaternion(_vehWorldQuat);
    _lookOffsetWorld
      .set(
        SEAT_LOOK_LOCAL.x + leanX * 0.55,
        SEAT_LOOK_LOCAL.y - duckY * 0.65,
        SEAT_LOOK_LOCAL.z,
      )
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
    updateClimbBird,
    hideClimbBirds,
    dispose,
  };
}
