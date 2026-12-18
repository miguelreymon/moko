import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { getSharedToonGradient, isToonInkQuality } from '../../utils/tvPerformance';
import { createBlueSpiky3D } from '../speedRun/characters3d';
import { createSpeedRunMaterials } from '../speedRun/materials';

export interface KnifeThrowShowRig {
  /** Root container for the first-person knife thrower + flying knife projectiles */
  throwerStage: THREE.Group;
  /** Animated knife-thrower character root (swap-ready character rig) */
  throwerCharacter: THREE.Group;
  /** Knife visible inside the thrower's right hand during wind-up */
  handKnife: THREE.Object3D;
  /** Flying knife projectiles from low_poly_circus_props.glb */
  flyingKnives: THREE.Group[];
  /** Root container for circus_wheel.glb + cross-posed character + 5 pinned knives */
  wheelStage: THREE.Group;
  /** Rotating target disc node of circus_wheel.glb */
  wheelRotor: THREE.Object3D | null;
  /** Animate thrower pose (windup -> whip throw) for a given throw phase in [0, 1] */
  animateThrower: (timeSec: number, throwPhase: number, hideHandKnife: boolean) => void;
  /** Gently animate the Circus Wheel while keeping the cross-posed character + knives locked to it */
  animateWheel: (timeSec: number, revealElapsedSec: number) => void;
  dispose: () => void;
}

const THROWER_OUTFIT = new Set([
  'Body_010',
  'Costume_10_001',
  'Clown_nose_001',
  'Gloves_006',
  'Hat_049',
  'Moustache_001',
  'Male_emotion_angry_003',
  'Shoe_Sneakers_009',
]);

const _qDelta = new THREE.Quaternion();
const _qWork = new THREE.Quaternion();
const _worldX = new THREE.Vector3(1, 0, 0);
const _worldY = new THREE.Vector3(0, 1, 0);
const _worldZ = new THREE.Vector3(0, 0, 1);

function computeBoneLocalAxis(bone: THREE.Object3D | null, worldAxis: THREE.Vector3): THREE.Vector3 {
  if (!bone) return worldAxis.clone();
  bone.getWorldQuaternion(_qWork);
  return worldAxis.clone().applyQuaternion(_qWork.invert()).normalize();
}

function retuneMaterialForScene(
  mat: THREE.Material,
  useToon: boolean,
  isUltra: boolean,
  anisotropy: number,
  cache: Map<THREE.Material, THREE.Material>,
): THREE.Material {
  const existing = cache.get(mat);
  if (existing) return existing;

  const std = mat as THREE.MeshStandardMaterial;
  const configureTex = (tex: THREE.Texture | null | undefined, isColor: boolean) => {
    if (!tex) return;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    if (isUltra) {
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = anisotropy;
    } else {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 1;
    }
    tex.needsUpdate = true;
  };

  configureTex(std.map, true);
  configureTex(std.emissiveMap, true);
  if (isUltra) {
    configureTex(std.normalMap, false);
    configureTex(std.roughnessMap, false);
    configureTex(std.metalnessMap, false);
    configureTex(std.aoMap, false);
  }

  let out: THREE.Material = mat;
  if (useToon && !(mat instanceof THREE.MeshToonMaterial) && !(mat instanceof THREE.MeshBasicMaterial)) {
    const toon = new THREE.MeshToonMaterial({
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      map: std.map ?? undefined,
      gradientMap: getSharedToonGradient(),
      transparent: mat.transparent,
      opacity: mat.opacity,
      alphaTest: mat.alphaTest,
      side: mat.side,
      vertexColors: mat.vertexColors,
    });
    toon.name = mat.name;
    out = toon;
  } else if (out instanceof THREE.MeshStandardMaterial) {
    out.roughness = out.roughnessMap ? 0.9 : Math.max(out.roughness ?? 0.78, 0.84);
    out.metalness = Math.min(out.metalness ?? 0, 0.08);
    out.envMapIntensity = 0.14;
    out.needsUpdate = true;
  }

  cache.set(mat, out);
  return out;
}

function tuneTreeMaterials(
  root: THREE.Object3D,
  useToon: boolean,
  isUltra: boolean,
  anisotropy: number,
  cache: Map<THREE.Material, THREE.Material>,
): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.frustumCulled = false;
      obj.castShadow = isUltra;
      obj.receiveShadow = isUltra;
      obj.userData.__noOutline = true;
      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => retuneMaterialForScene(m, useToon, isUltra, anisotropy, cache));
      } else if (obj.material) {
        obj.material = retuneMaterialForScene(obj.material, useToon, isUltra, anisotropy, cache);
      }
    }
  });
}

function applyCharacterOutfit(clone: THREE.Object3D, activeSet: Set<string>): void {
  const removeList: THREE.Object3D[] = [];
  clone.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      if (activeSet.has(obj.name)) {
        obj.visible = true;
        obj.frustumCulled = false;
      } else {
        removeList.push(obj);
      }
    }
  });
  for (const item of removeList) {
    item.parent?.remove(item);
  }
}

function buildNormalizedThrowingKnifeProto(
  propsScene: THREE.Object3D,
  useToon: boolean,
  isUltra: boolean,
  anisotropy: number,
  matCache: Map<THREE.Material, THREE.Material>,
): { geometry: THREE.BufferGeometry; material: THREE.Material } {
  propsScene.updateMatrixWorld(true);

  let knifeMesh: THREE.Mesh | null = null;
  propsScene.traverse((obj) => {
    if (knifeMesh) return;
    if (obj instanceof THREE.Mesh && obj.name.includes('ThrowingKnifeSingle')) {
      knifeMesh = obj;
    }
  });

  if (knifeMesh) {
    const src = knifeMesh as THREE.Mesh;
    const geo = src.geometry.clone();
    geo.applyMatrix4(src.matrixWorld);
    const box = new THREE.Box3().setFromBufferAttribute(
      geo.getAttribute('position') as THREE.BufferAttribute,
    );
    const center = new THREE.Vector3();
    box.getCenter(center);
    // Center at origin (blade tip sits at -Z, handle at +Z), stand flat blade vertically
    geo.translate(-center.x, -center.y, -center.z);
    geo.rotateZ(Math.PI * 0.5);
    geo.computeBoundingSphere();

    const srcMat = Array.isArray(src.material) ? src.material[0] : src.material;
    const tunedMat = retuneMaterialForScene(srcMat, useToon, isUltra, anisotropy, matCache);
    return { geometry: geo, material: tunedMat };
  }

  // Clean fallback throwing knife if GLB node name ever changes
  const fallbackGeo = new THREE.ConeGeometry(0.06, 0.72, 6);
  fallbackGeo.rotateX(-Math.PI * 0.5);
  const fallbackMat = new THREE.MeshStandardMaterial({
    color: 0xd1d5db,
    roughness: 0.82,
    metalness: 0.12,
    envMapIntensity: 0.14,
  });
  return { geometry: fallbackGeo, material: fallbackMat };
}

function buildStagePropCluster(
  propsScene: THREE.Object3D,
  useToon: boolean,
  isUltra: boolean,
  anisotropy: number,
  matCache: Map<THREE.Material, THREE.Material>,
): THREE.Group {
  const cluster = new THREE.Group();
  propsScene.updateMatrixWorld(true);

  const pickNames = ['CircusProps_Model_lambert1_0', 'JugglingPinGroup_Model_lambert3_0'];
  const offsets: Array<[number, number, number]> = [
    [0, 0, 0],
    [0.85, 0, 0.25],
  ];

  pickNames.forEach((name, idx) => {
    let found: THREE.Mesh | null = null;
    propsScene.traverse((o) => {
      if (!found && o instanceof THREE.Mesh && o.name === name) found = o;
    });
    if (!found) return;
    const mesh = found as THREE.Mesh;
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(mesh.matrixWorld);
    const box = new THREE.Box3().setFromBufferAttribute(
      geo.getAttribute('position') as THREE.BufferAttribute,
    );
    const center = new THREE.Vector3();
    box.getCenter(center);
    geo.translate(-center.x, -box.min.y, -center.z);
    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const m = retuneMaterialForScene(srcMat, useToon, isUltra, anisotropy, matCache);
    const copy = new THREE.Mesh(geo, m);
    copy.position.set(offsets[idx][0], offsets[idx][1], offsets[idx][2]);
    copy.userData.__noOutline = true;
    cluster.add(copy);
  });

  return cluster;
}

export async function loadKnifeThrowShowAssets(options: {
  lowMemoryMode: boolean;
  anisotropy?: number;
  signal?: AbortSignal;
}): Promise<KnifeThrowShowRig> {
  const useToon = isToonInkQuality();
  const isUltra = !options.lowMemoryMode && !useToon;
  const anisotropy = isUltra ? Math.max(1, options.anisotropy ?? 16) : 1;

  const loader = new GLTFLoader();
  const [propsGltf, wheelGltf, charGltf] = await Promise.all([
    loader.loadAsync('/low_poly_circus_props.glb'),
    loader.loadAsync('/circus_wheel.glb'),
    loader.loadAsync('/Creative_Character_free.glb'),
  ]);

  if (options.signal?.aborted) {
    disposeTree(propsGltf.scene);
    disposeTree(wheelGltf.scene);
    disposeTree(charGltf.scene);
    throw new Error('Aborted');
  }

  const matCache = new Map<THREE.Material, THREE.Material>();

  // 1. Extract & normalize ThrowingKnifeSingle_Model from low_poly_circus_props.glb
  const knifeProto = buildNormalizedThrowingKnifeProto(
    propsGltf.scene,
    useToon,
    isUltra,
    anisotropy,
    matCache,
  );

  const makeKnifeMesh = (scale = 0.72): THREE.Group => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(knifeProto.geometry, knifeProto.material);
    m.scale.setScalar(scale);
    m.userData.__noOutline = true;
    m.castShadow = isUltra;
    g.add(m);
    return g;
  };

  // Tune Creative_Character_free.glb once before SkeletonUtils.clone
  const charTemplate = charGltf.scene;
  tuneTreeMaterials(charTemplate, useToon, isUltra, anisotropy, matCache);
  charTemplate.updateMatrixWorld(true);

  // 2. Build First-Person Knife-Thrower Character (easy-to-swap character rig!)
  const throwerStage = new THREE.Group();
  throwerStage.visible = false;

  const throwerCharacter = new THREE.Group();
  const throwerModel = cloneSkinned(charTemplate);
  applyCharacterOutfit(throwerModel, THROWER_OUTFIT);
  throwerModel.scale.setScalar(1.1);
  throwerCharacter.add(throwerModel);
  throwerCharacter.updateMatrixWorld(true);

  const tHips = throwerModel.getObjectByName('Hips') ?? null;
  const tSpine = throwerModel.getObjectByName('Spine') ?? null;
  const tHead = throwerModel.getObjectByName('Head') ?? null;
  const tLeftArm = throwerModel.getObjectByName('LeftArm') ?? null;
  const tLeftForeArm = throwerModel.getObjectByName('LeftForeArm') ?? null;
  const tRightArm = throwerModel.getObjectByName('RightArm') ?? null;
  const tRightForeArm = throwerModel.getObjectByName('RightForeArm') ?? null;
  const tRightHand = throwerModel.getObjectByName('RightHandProp') ?? throwerModel.getObjectByName('RightHand') ?? null;

  const tLeftArmDropAxis = computeBoneLocalAxis(tLeftArm, _worldZ);
  const tRightArmDropAxis = computeBoneLocalAxis(tRightArm, _worldZ);

  const tLeftArmOrig = tLeftArm ? tLeftArm.quaternion.clone() : new THREE.Quaternion();
  const tRightArmOrig = tRightArm ? tRightArm.quaternion.clone() : new THREE.Quaternion();
  const tLeftArmRelaxed = tLeftArmOrig
    .clone()
    .multiply(new THREE.Quaternion().setFromAxisAngle(tLeftArmDropAxis, -1.04));
  const tRightArmRelaxed = tRightArmOrig
    .clone()
    .multiply(new THREE.Quaternion().setFromAxisAngle(tRightArmDropAxis, 1.04));

  if (tLeftArm) tLeftArm.quaternion.copy(tLeftArmRelaxed);
  if (tRightArm) tRightArm.quaternion.copy(tRightArmRelaxed);
  throwerCharacter.updateMatrixWorld(true);

  const tSpineY = computeBoneLocalAxis(tSpine, _worldY);
  const tSpineX = computeBoneLocalAxis(tSpine, _worldX);
  const tHeadY = computeBoneLocalAxis(tHead, _worldY);
  const tRightArmX = computeBoneLocalAxis(tRightArm, _worldX);
  const tRightArmZ = computeBoneLocalAxis(tRightArm, _worldZ);
  const tRightForeArmX = computeBoneLocalAxis(tRightForeArm, _worldX);
  const tLeftArmX = computeBoneLocalAxis(tLeftArm, _worldX);
  const tLeftForeArmX = computeBoneLocalAxis(tLeftForeArm, _worldX);

  const tSpineOrig = tSpine ? tSpine.quaternion.clone() : new THREE.Quaternion();
  const tHeadOrig = tHead ? tHead.quaternion.clone() : new THREE.Quaternion();
  const tLeftForeArmOrig = tLeftForeArm ? tLeftForeArm.quaternion.clone() : new THREE.Quaternion();
  const tRightForeArmOrig = tRightForeArm ? tRightForeArm.quaternion.clone() : new THREE.Quaternion();
  const tHipsBaseY = tHips ? tHips.position.y : 0.793;

  // Put a ThrowingKnifeSingle in the thrower's right hand!
  const handKnife = makeKnifeMesh(0.55);
  handKnife.position.set(0, 0.04, 0.14);
  handKnife.rotation.set(0.2, 0, 0);
  if (tRightHand) {
    tRightHand.add(handKnife);
  } else {
    throwerCharacter.add(handKnife);
  }

  throwerStage.add(throwerCharacter);

  // Side circus prop cluster (pins & props from low_poly_circus_props.glb) beside the thrower
  const propCluster = buildStagePropCluster(propsGltf.scene, useToon, isUltra, anisotropy, matCache);
  propCluster.position.set(-1.55, 0, 0.4);
  throwerStage.add(propCluster);

  // 5 reusable flying knife projectiles from low_poly_circus_props.glb
  const flyingKnives: THREE.Group[] = [];
  for (let i = 0; i < 5; i++) {
    const k = makeKnifeMesh(0.84);
    k.visible = false;
    throwerStage.add(k);
    flyingKnives.push(k);
  }

  // Spotlight so the thrower stands out sharply against the fairground street (desktop/Ultra only)
  if (!options.lowMemoryMode) {
    const throwerSpot = new THREE.PointLight(0xffe9b5, isUltra ? 2.8 : 2.0, 22, 1.5);
    throwerSpot.position.set(0, 3.2, -2.5);
    throwerStage.add(throwerSpot);
  }

  // Collect geometries/materials retained by flying knives and propCluster before pruning unused props
  const keepGeos = new Set<THREE.BufferGeometry>([knifeProto.geometry]);
  const keepMats = new Set<THREE.Material>([knifeProto.material]);
  propCluster.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) keepGeos.add(obj.geometry);
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        if (m) keepMats.add(m);
      }
    }
  });
  disposeTreeUnusedMeshes(propsGltf.scene, keepGeos, keepMats);

  // 3. Build Circus Wheel Stage (public/circus_wheel.glb + Cross-Posed Character + 5 Embedded Knives)
  const wheelStage = new THREE.Group();
  wheelStage.visible = false;

  const wheelRoot = wheelGltf.scene;
  tuneTreeMaterials(wheelRoot, useToon, isUltra, anisotropy, matCache);
  wheelRoot.scale.setScalar(1.42);
  wheelStage.add(wheelRoot);

  const wheelRotor = wheelRoot.getObjectByName('Wheel') ?? null;

  // Our blue spiky protagonist in FULL CROSS / T-POSE strapped against the target wheel
  const speedRunMats = createSpeedRunMaterials();
  const heroMatsToTune = [
    speedRunMats.blueBody,
    speedRunMats.blueShoes,
    speedRunMats.tongueRed,
    speedRunMats.mouthDark,
  ];
  for (const hm of heroMatsToTune) {
    if (hm instanceof THREE.MeshStandardMaterial) {
      hm.roughness = Math.max(hm.roughness ?? 0.72, 0.80);
      hm.metalness = 0.04;
      hm.envMapIntensity = 0.14;
      hm.needsUpdate = true;
    }
  }
  if (speedRunMats.eyeWhite instanceof THREE.MeshStandardMaterial) {
    speedRunMats.eyeWhite.roughness = 0.45;
    speedRunMats.eyeWhite.emissiveIntensity = 0.04;
    speedRunMats.eyeWhite.envMapIntensity = 0.14;
    speedRunMats.eyeWhite.needsUpdate = true;
  }

  const blueHero = createBlueSpiky3D(speedRunMats);
  blueHero.shadow.visible = false;
  blueHero.leftArm.rotation.z = -0.32;
  blueHero.rightArm.rotation.z = 0.32;
  blueHero.leftLeg.rotation.z = -0.07;
  blueHero.rightLeg.rotation.z = 0.07;
  blueHero.root.scale.setScalar(0.68);
  blueHero.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.frustumCulled = false;
      obj.castShadow = isUltra;
      obj.receiveShadow = isUltra;
      obj.userData.__noOutline = true;
    }
  });

  // Attach our blue protagonist + the 5 embedded knives directly to the spinning Wheel disc so they never detach!
  // Inside Wheel local space: +X = right, +Z = UP along wheel, -Y = OUTWARD facing viewer!
  // Wooden front board sits at y ≈ -0.08, and disc radius is 1.07.
  const crossHolder = wheelRotor ?? wheelRoot;
  if (wheelRotor) {
    blueHero.root.rotation.set(Math.PI * 0.5, 0, 0);
    blueHero.root.position.set(0, -0.45, -0.68);
  } else {
    blueHero.root.position.set(0, 0.52, 0.35);
  }
  crossHolder.add(blueHero.root);

  // Pin 5 knives around the blue protagonist's silhouette WITHOUT touching spikes, arms, head, or legs!
  const pinnedKnifeSpots: Array<{ x: number; z: number; tiltZ: number; tiltX: number }> = [
    { x: -0.36, z: 0.78, tiltZ: -0.22, tiltX: 0.08 }, // Upper left above head
    { x: 0.36, z: 0.78, tiltZ: 0.22, tiltX: -0.06 }, // Upper right above head
    { x: -0.78, z: 0.40, tiltZ: -0.28, tiltX: 0.05 }, // Above outstretched left arm
    { x: 0.78, z: 0.40, tiltZ: 0.28, tiltX: -0.05 }, // Above outstretched right arm
    { x: 0.56, z: -0.64, tiltZ: 0.16, tiltX: 0.09 }, // Beside right leg
  ];

  for (const spot of pinnedKnifeSpots) {
    const k = makeKnifeMesh(0.62);
    if (wheelRotor) {
      // Tip (-Z) points into +Y (deep into wooden board at y = -0.08), handle sticks toward viewer (-Y)
      k.position.set(spot.x, -0.24, spot.z);
      k.rotation.set(Math.PI * 0.5 + spot.tiltX, 0, spot.tiltZ);
    } else {
      k.position.set(spot.x, 1.45 + spot.z, 0.45);
    }
    crossHolder.add(k);
  }

  // Dedicated dramatic stage light illuminating the Wheel, Cross-Posed Character & Pinned Knives (desktop/Ultra only)
  if (!options.lowMemoryMode) {
    const wheelLight = new THREE.PointLight(0xfff1cc, isUltra ? 3.4 : 2.4, 24, 1.4);
    wheelLight.position.set(0, 3.0, 3.2);
    wheelStage.add(wheelLight);
  }

  const animateThrower = (timeSec: number, throwPhase: number, hideHandKnife: boolean) => {
    handKnife.visible = !hideHandKnife;
    // Wind up smoothly (0..0.28), then snap throwing arm down-forward (0.28..0.46), then recover
    let pitchAngle = -0.25 + Math.sin(timeSec * 4.5) * 0.08;
    let torsoTwist = Math.sin(timeSec * 3.0) * 0.08;
    let torsoLean = 0;

    if (throwPhase >= 0 && throwPhase < 0.3) {
      // Cock throwing arm high back over shoulder
      const w = THREE.MathUtils.smoothstep(throwPhase, 0, 0.28);
      pitchAngle = THREE.MathUtils.lerp(-0.25, -2.55, w);
      torsoTwist = THREE.MathUtils.lerp(0, -0.42, w);
      torsoLean = THREE.MathUtils.lerp(0, -0.14, w);
    } else if (throwPhase >= 0.3 && throwPhase < 0.52) {
      // Fast whip throw forward!
      const s = THREE.MathUtils.smoothstep(throwPhase, 0.3, 0.44);
      pitchAngle = THREE.MathUtils.lerp(-2.55, 0.65, s);
      torsoTwist = THREE.MathUtils.lerp(-0.42, 0.46, s);
      torsoLean = THREE.MathUtils.lerp(-0.14, 0.2, s);
    } else if (throwPhase >= 0.52) {
      // Follow-through recover to ready stance
      const r = THREE.MathUtils.smoothstep(throwPhase, 0.52, 0.92);
      pitchAngle = THREE.MathUtils.lerp(0.65, -0.25, r);
      torsoTwist = THREE.MathUtils.lerp(0.46, 0, r);
      torsoLean = THREE.MathUtils.lerp(0.2, 0, r);
    }

    if (tHips) {
      tHips.position.y = tHipsBaseY + Math.abs(Math.sin(timeSec * 5.2)) * 0.025;
    }
    if (tSpine) {
      _qDelta.setFromAxisAngle(tSpineY, torsoTwist);
      tSpine.quaternion.copy(tSpineOrig).multiply(_qDelta);
      _qDelta.setFromAxisAngle(tSpineX, torsoLean);
      tSpine.quaternion.multiply(_qDelta);
    }
    if (tHead) {
      _qDelta.setFromAxisAngle(tHeadY, -torsoTwist * 0.55 + Math.sin(timeSec * 2.4) * 0.05);
      tHead.quaternion.copy(tHeadOrig).multiply(_qDelta);
    }
    if (tRightArm) {
      _qDelta.setFromAxisAngle(tRightArmX, pitchAngle);
      tRightArm.quaternion.copy(tRightArmRelaxed).multiply(_qDelta);
      _qDelta.setFromAxisAngle(tRightArmZ, -0.18);
      tRightArm.quaternion.multiply(_qDelta);
    }
    if (tRightForeArm) {
      _qDelta.setFromAxisAngle(tRightForeArmX, throwPhase < 0.3 ? -0.95 : -0.25);
      tRightForeArm.quaternion.copy(tRightForeArmOrig).multiply(_qDelta);
    }
    if (tLeftArm) {
      _qDelta.setFromAxisAngle(tLeftArmX, -0.38 - torsoTwist * 0.6);
      tLeftArm.quaternion.copy(tLeftArmRelaxed).multiply(_qDelta);
    }
    if (tLeftForeArm) {
      _qDelta.setFromAxisAngle(tLeftForeArmX, -0.65);
      tLeftForeArm.quaternion.copy(tLeftForeArmOrig).multiply(_qDelta);
    }
  };

  const animateWheel = (_timeSec: number, revealElapsedSec: number) => {
    if (!wheelRotor) return;
    // Hold briefly upright so the Cross Pose & pinned knives read unmistakably, then gentle theatrical sway
    if (revealElapsedSec < 0.5) {
      wheelRotor.rotation.y = 0;
    } else {
      wheelRotor.rotation.y = Math.sin((revealElapsedSec - 0.5) * 1.15) * 0.42;
    }
  };

  return {
    throwerStage,
    throwerCharacter,
    handKnife,
    flyingKnives,
    wheelStage,
    wheelRotor,
    animateThrower,
    animateWheel,
    dispose: () => {
      blueHero.dispose();
      speedRunMats.dispose();
      disposeTree(throwerStage);
      disposeTree(wheelStage);
      disposeTree(charTemplate);
    },
  };
}

function disposeTreeUnusedMeshes(
  root: THREE.Object3D,
  keepGeos: Set<THREE.BufferGeometry>,
  keepMats: Set<THREE.Material>,
): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry && !keepGeos.has(obj.geometry)) obj.geometry.dispose();
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        if (m && !keepMats.has(m)) m.dispose();
      }
    }
  });
}

function disposeTree(root: THREE.Object3D): void {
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
