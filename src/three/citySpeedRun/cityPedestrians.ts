import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const CREATIVE_CHARACTER_URL = '/Creative_Character_free.glb';

const ALL_CHARACTER_MESHES = [
  'Body_010',
  'Clown_nose_001',
  'Costume_10_001',
  'Costume_6_001',
  'Glasses_004',
  'Glasses_006',
  'Gloves_006',
  'Gloves_014',
  'Hairstyle_male_010',
  'Hairstyle_male_012',
  'Hat_010',
  'Hat_049',
  'Hat_057',
  'Headphones_002',
  'Male_emotion_angry_003',
  'Male_emotion_happy_002',
  'Male_emotion_usual_001',
  'Moustache_001',
  'Moustache_002',
  'Outerwear_029',
  'Outerwear_036',
  'Pacifier_001',
  'Pants_010',
  'Pants_014',
  'Shoe_Slippers_002',
  'Shoe_Slippers_005',
  'Shoe_Sneakers_009',
  'Shorts_003',
  'Socks_008',
  'T_Shirt_009',
] as const;

type CharacterMeshName = (typeof ALL_CHARACTER_MESHES)[number];

const PEDESTRIAN_OUTFITS: ReadonlyArray<ReadonlyArray<CharacterMeshName>> = [
  ['Body_010', 'Outerwear_029', 'Pants_010', 'Shoe_Sneakers_009', 'Hairstyle_male_010', 'Male_emotion_happy_002', 'Glasses_004'],
  ['Body_010', 'T_Shirt_009', 'Shorts_003', 'Socks_008', 'Shoe_Sneakers_009', 'Hairstyle_male_012', 'Male_emotion_happy_002', 'Headphones_002'],
  ['Body_010', 'Outerwear_036', 'Pants_014', 'Shoe_Slippers_005', 'Hat_057', 'Male_emotion_usual_001', 'Glasses_006'],
  ['Body_010', 'Outerwear_029', 'Pants_014', 'Shoe_Slippers_002', 'Hat_010', 'Male_emotion_usual_001', 'Moustache_001'],
  ['Body_010', 'T_Shirt_009', 'Pants_010', 'Shoe_Slippers_005', 'Hairstyle_male_010', 'Male_emotion_usual_001', 'Gloves_006'],
  ['Body_010', 'Outerwear_036', 'Shorts_003', 'Socks_008', 'Shoe_Sneakers_009', 'Hat_049', 'Male_emotion_happy_002'],
  ['Body_010', 'Costume_10_001', 'Shoe_Slippers_002', 'Hairstyle_male_012', 'Male_emotion_usual_001', 'Moustache_002'],
  ['Body_010', 'Costume_6_001', 'Pants_010', 'Shoe_Sneakers_009', 'Male_emotion_happy_002', 'Gloves_014'],
];

interface RigRestPose {
  hipsPosY: number;
  leftUpLegQuat: THREE.Quaternion;
  leftLegQuat: THREE.Quaternion;
  rightUpLegQuat: THREE.Quaternion;
  rightLegQuat: THREE.Quaternion;
  leftArmLoweredQuat: THREE.Quaternion;
  leftForeArmQuat: THREE.Quaternion;
  rightArmLoweredQuat: THREE.Quaternion;
  rightForeArmQuat: THREE.Quaternion;
  spineQuat: THREE.Quaternion;
  headQuat: THREE.Quaternion;
}

interface RigBoneAxes {
  leftUpLegX: THREE.Vector3;
  leftLegX: THREE.Vector3;
  rightUpLegX: THREE.Vector3;
  rightLegX: THREE.Vector3;
  leftArmX: THREE.Vector3;
  leftForeArmX: THREE.Vector3;
  rightArmX: THREE.Vector3;
  rightForeArmX: THREE.Vector3;
  spineY: THREE.Vector3;
  headY: THREE.Vector3;
}

export interface CityPedestrianRig {
  root: THREE.Group;
  model: THREE.Object3D;
  shadowMesh: THREE.Mesh;
  bones: {
    hips: THREE.Object3D | null;
    leftUpLeg: THREE.Object3D | null;
    leftLeg: THREE.Object3D | null;
    rightUpLeg: THREE.Object3D | null;
    rightLeg: THREE.Object3D | null;
    leftArm: THREE.Object3D | null;
    leftForeArm: THREE.Object3D | null;
    rightArm: THREE.Object3D | null;
    rightForeArm: THREE.Object3D | null;
    spine: THREE.Object3D | null;
    head: THREE.Object3D | null;
  };
  seed: number;
}

export interface CityPedestrianLibrary {
  spawn: (variantIdx: number, scale: number, shadowMaterial: THREE.Material) => CityPedestrianRig;
  animateWalk: (rig: CityPedestrianRig, walkPhase: number) => void;
  dispose: () => void;
}

const _qDelta = new THREE.Quaternion();
const _qWork = new THREE.Quaternion();

function computeBoneLocalAxis(bone: THREE.Object3D | null, worldAxis: THREE.Vector3): THREE.Vector3 {
  if (!bone) return worldAxis.clone();
  bone.getWorldQuaternion(_qWork);
  return worldAxis.clone().applyQuaternion(_qWork.invert()).normalize();
}

function disposeSceneResources(root: THREE.Object3D): void {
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

export async function loadCityPedestrianLibrary(options: {
  shadows: boolean;
  signal?: AbortSignal;
}): Promise<CityPedestrianLibrary | null> {
  const loader = new GLTFLoader();
  try {
    const gltf = await loader.loadAsync(CREATIVE_CHARACTER_URL);
    if (options.signal?.aborted) {
      disposeSceneResources(gltf.scene);
      return null;
    }

    const template = gltf.scene;
    template.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = options.shadows;
        child.receiveShadow = true;
      }
    });
    template.updateMatrixWorld(true);

    const getBone = (name: string) => template.getObjectByName(name) ?? null;

    const hips = getBone('Hips');
    const leftUpLeg = getBone('LeftUpLeg');
    const leftLeg = getBone('LeftLeg');
    const rightUpLeg = getBone('RightUpLeg');
    const rightLeg = getBone('RightLeg');
    const leftArm = getBone('LeftArm');
    const leftForeArm = getBone('LeftForeArm');
    const rightArm = getBone('RightArm');
    const rightForeArm = getBone('RightForeArm');
    const spine = getBone('Spine');
    const head = getBone('Head');

    const worldX = new THREE.Vector3(1, 0, 0);
    const worldY = new THREE.Vector3(0, 1, 0);
    const worldZ = new THREE.Vector3(0, 0, 1);

    const leftUpLegX = computeBoneLocalAxis(leftUpLeg, worldX);
    const leftLegX = computeBoneLocalAxis(leftLeg, worldX);
    const rightUpLegX = computeBoneLocalAxis(rightUpLeg, worldX);
    const rightLegX = computeBoneLocalAxis(rightLeg, worldX);
    const spineY = computeBoneLocalAxis(spine, worldY);
    const headY = computeBoneLocalAxis(head, worldY);

    // Compute relaxed lowered arm quaternions without mutating template permanently
    const leftArmOrigQuat = leftArm ? leftArm.quaternion.clone() : new THREE.Quaternion();
    const rightArmOrigQuat = rightArm ? rightArm.quaternion.clone() : new THREE.Quaternion();

    const leftArmDropAxis = computeBoneLocalAxis(leftArm, worldZ);
    const rightArmDropAxis = computeBoneLocalAxis(rightArm, worldZ);

    const leftArmLoweredQuat = leftArmOrigQuat
      .clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(leftArmDropAxis, -0.94));
    const rightArmLoweredQuat = rightArmOrigQuat
      .clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(rightArmDropAxis, 0.94));

    if (leftArm) leftArm.quaternion.copy(leftArmLoweredQuat);
    if (rightArm) rightArm.quaternion.copy(rightArmLoweredQuat);
    template.updateMatrixWorld(true);

    const leftArmX = computeBoneLocalAxis(leftArm, worldX);
    const leftForeArmX = computeBoneLocalAxis(leftForeArm, worldX);
    const rightArmX = computeBoneLocalAxis(rightArm, worldX);
    const rightForeArmX = computeBoneLocalAxis(rightForeArm, worldX);

    // Restore untouched bind-pose template before SkeletonUtils cloning
    if (leftArm) leftArm.quaternion.copy(leftArmOrigQuat);
    if (rightArm) rightArm.quaternion.copy(rightArmOrigQuat);
    template.updateMatrixWorld(true);

    const rest: RigRestPose = {
      hipsPosY: hips ? hips.position.y : 0.793,
      leftUpLegQuat: leftUpLeg ? leftUpLeg.quaternion.clone() : new THREE.Quaternion(),
      leftLegQuat: leftLeg ? leftLeg.quaternion.clone() : new THREE.Quaternion(),
      rightUpLegQuat: rightUpLeg ? rightUpLeg.quaternion.clone() : new THREE.Quaternion(),
      rightLegQuat: rightLeg ? rightLeg.quaternion.clone() : new THREE.Quaternion(),
      leftArmLoweredQuat,
      leftForeArmQuat: leftForeArm ? leftForeArm.quaternion.clone() : new THREE.Quaternion(),
      rightArmLoweredQuat,
      rightForeArmQuat: rightForeArm ? rightForeArm.quaternion.clone() : new THREE.Quaternion(),
      spineQuat: spine ? spine.quaternion.clone() : new THREE.Quaternion(),
      headQuat: head ? head.quaternion.clone() : new THREE.Quaternion(),
    };

    const axes: RigBoneAxes = {
      leftUpLegX,
      leftLegX,
      rightUpLegX,
      rightLegX,
      leftArmX,
      leftForeArmX,
      rightArmX,
      rightForeArmX,
      spineY,
      headY,
    };

    const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    shadowGeo.rotateX(-Math.PI / 2);

    const spawn = (
      variantIdx: number,
      scale: number,
      shadowMaterial: THREE.Material,
    ): CityPedestrianRig => {
      const outfit = PEDESTRIAN_OUTFITS[variantIdx % PEDESTRIAN_OUTFITS.length];
      const activeSet = new Set<string>(outfit);

      const root = new THREE.Group();
      const model = cloneSkinned(template);
      model.scale.setScalar(scale);
      model.position.y = 0.006;

      // Remove unused outfit SkinnedMeshes from this clone so skinning only processes the active outfit
      const toRemove: THREE.Object3D[] = [];
      model.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
          if (activeSet.has(obj.name)) {
            obj.visible = true;
          } else {
            toRemove.push(obj);
          }
        }
      });
      for (const unused of toRemove) {
        unused.parent?.remove(unused);
      }

      root.add(model);

      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMaterial);
      shadowMesh.position.y = 0.012;
      root.add(shadowMesh);

      const rig: CityPedestrianRig = {
        root,
        model,
        shadowMesh,
        bones: {
          hips: model.getObjectByName('Hips') ?? null,
          leftUpLeg: model.getObjectByName('LeftUpLeg') ?? null,
          leftLeg: model.getObjectByName('LeftLeg') ?? null,
          rightUpLeg: model.getObjectByName('RightUpLeg') ?? null,
          rightLeg: model.getObjectByName('RightLeg') ?? null,
          leftArm: model.getObjectByName('LeftArm') ?? null,
          leftForeArm: model.getObjectByName('LeftForeArm') ?? null,
          rightArm: model.getObjectByName('RightArm') ?? null,
          rightForeArm: model.getObjectByName('RightForeArm') ?? null,
          spine: model.getObjectByName('Spine') ?? null,
          head: model.getObjectByName('Head') ?? null,
        },
        seed: (variantIdx * 1.73) % (Math.PI * 2),
      };

      animateWalk(rig, rig.seed);
      return rig;
    };

    const animateWalk = (rig: CityPedestrianRig, walkPhase: number): void => {
      const s = Math.sin(walkPhase);
      const c = Math.cos(walkPhase);
      const b = rig.bones;

      // Legs: negative rotation around character +X swings thigh forward (+Z)
      if (b.leftUpLeg) {
        _qDelta.setFromAxisAngle(axes.leftUpLegX, -s * 0.54);
        b.leftUpLeg.quaternion.copy(rest.leftUpLegQuat).multiply(_qDelta);
      }
      if (b.rightUpLeg) {
        _qDelta.setFromAxisAngle(axes.rightUpLegX, s * 0.54);
        b.rightUpLeg.quaternion.copy(rest.rightUpLegQuat).multiply(_qDelta);
      }

      // Knees: positive rotation around character +X bends shin backward (-Z)
      if (b.leftLeg) {
        const leftKnee = 0.08 + Math.max(0, Math.sin(walkPhase + 0.58)) * 0.62;
        _qDelta.setFromAxisAngle(axes.leftLegX, leftKnee);
        b.leftLeg.quaternion.copy(rest.leftLegQuat).multiply(_qDelta);
      }
      if (b.rightLeg) {
        const rightKnee = 0.08 + Math.max(0, Math.sin(walkPhase + Math.PI + 0.58)) * 0.62;
        _qDelta.setFromAxisAngle(axes.rightLegX, rightKnee);
        b.rightLeg.quaternion.copy(rest.rightLegQuat).multiply(_qDelta);
      }

      // Arms: swing opposite to legs from lowered side pose
      if (b.leftArm) {
        _qDelta.setFromAxisAngle(axes.leftArmX, s * 0.42);
        b.leftArm.quaternion.copy(rest.leftArmLoweredQuat).multiply(_qDelta);
      }
      if (b.rightArm) {
        _qDelta.setFromAxisAngle(axes.rightArmX, -s * 0.42);
        b.rightArm.quaternion.copy(rest.rightArmLoweredQuat).multiply(_qDelta);
      }

      // Elbows: relaxed forward bend (-angle around +X)
      if (b.leftForeArm) {
        const lElbow = -0.22 - Math.max(0, -s) * 0.26;
        _qDelta.setFromAxisAngle(axes.leftForeArmX, lElbow);
        b.leftForeArm.quaternion.copy(rest.leftForeArmQuat).multiply(_qDelta);
      }
      if (b.rightForeArm) {
        const rElbow = -0.22 - Math.max(0, s) * 0.26;
        _qDelta.setFromAxisAngle(axes.rightForeArmX, rElbow);
        b.rightForeArm.quaternion.copy(rest.rightForeArmQuat).multiply(_qDelta);
      }

      // Subtle pelvis bounce & torso counter-twist
      if (b.hips) {
        b.hips.position.y = rest.hipsPosY + Math.abs(c) * 0.026;
      }
      if (b.spine) {
        _qDelta.setFromAxisAngle(axes.spineY, s * 0.065);
        b.spine.quaternion.copy(rest.spineQuat).multiply(_qDelta);
      }
      if (b.head) {
        _qDelta.setFromAxisAngle(axes.headY, Math.sin(walkPhase * 0.35 + rig.seed) * 0.08);
        b.head.quaternion.copy(rest.headQuat).multiply(_qDelta);
      }
    };

    return {
      spawn,
      animateWalk,
      dispose: () => {
        shadowGeo.dispose();
        disposeSceneResources(template);
      },
    };
  } catch {
    return null;
  }
}
