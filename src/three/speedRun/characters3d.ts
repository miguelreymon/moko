import * as THREE from 'three';
import type { SpeedRunMaterials } from './materials';

export interface Character3DRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  shadow: THREE.Mesh;
  dispose: () => void;
}

function attachSharedFaceAndLimbs(
  bodyGroup: THREE.Group,
  bodyMat: THREE.Material,
  shoeMat: THREE.Material,
  mats: SpeedRunMaterials,
  geometriesToDispose: THREE.BufferGeometry[],
): {
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
} {
  // Eyes facing -Z (forward along track) OR +Z? Wait: camera is behind players looking toward -Z!
  // Let's orient the face toward camera-ish or angled slightly, wait:
  // In a 3rd-person chase cam, characters run toward -Z, so back is +Z.
  // To make them look expressive like the Fall Guys illustration (diagonal chase cam!),
  // let's put the face on the front (+Z) OR angled, wait: in a diagonal 3/4 side-chase camera
  // (like the reference image where camera is slightly ahead-left looking back or side-diagonal!),
  // let's examine the reference image!
  // In the reference image, the camera views from a dynamic 3/4 front-side angle while they run!
  // Let's face the characters along their forward motion (-Z) or slightly toward the camera!
  // Actually, if the chase camera sits at a lively 3/4 side-front angle (e.g., offset +X, +Y, -Z looking back at them, OR behind-side looking ahead),
  // wait: in gameplay, kids need to see upcoming obstacles ahead on the track!
  // So a 3/4 behind-side chase cam (looking forward down the track along -Z) with faces on -Z? No, if faces are on -Z, you only see their backs unless they turn slightly or look over shoulder, OR put eyes slightly visible from 3/4 side, OR face them toward -Z and rotate their torso slightly when jumping/celebrating!
  // Even better: if the track runs toward +X/-Z diagonal and the camera sits at a classic 3/4 side-elevated angle (offset by +6 on X, +4.5 on Y, +5.5 on Z looking slightly ahead of the players!), you see BOTH the whole obstacle track ahead AND the characters' cute faces and expressions in 3/4 view!
  // Let's put their cute faces facing +Z/+X-ish (actually let's orient the character mesh facing +Z in local space, and rotate `bodyGroup` toward the diagonal track or camera so you ALWAYS see their hilarious big eyes and open smile!).

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };

  // Eyes (facing local +Z)
  const scleraGeo = trackGeo(new THREE.SphereGeometry(0.15, 16, 14));
  scleraGeo.scale(0.88, 1.15, 0.55);
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.088, 14, 12));
  pupilGeo.scale(0.95, 1.05, 0.55);
  const glintGeo = trackGeo(new THREE.SphereGeometry(0.028, 10, 8));

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(scleraGeo, mats.eyeWhite);
    eye.position.set(side * 0.19, 0.14, 0.62);
    bodyGroup.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, mats.eyePupil);
    pupil.position.set(side * 0.17, 0.14, 0.68);
    bodyGroup.add(pupil);

    const glint = new THREE.Mesh(glintGeo, mats.eyeWhite);
    glint.position.set(side * 0.14, 0.18, 0.72);
    bodyGroup.add(glint);
  }

  // Happy open mouth + tongue
  const mouthGeo = trackGeo(new THREE.SphereGeometry(0.14, 14, 12));
  mouthGeo.scale(1.15, 0.82, 0.45);
  const mouth = new THREE.Mesh(mouthGeo, mats.mouthDark);
  mouth.position.set(0, -0.1, 0.62);
  bodyGroup.add(mouth);

  const tongueGeo = trackGeo(new THREE.SphereGeometry(0.085, 12, 10));
  tongueGeo.scale(1.1, 0.65, 0.5);
  const tongue = new THREE.Mesh(tongueGeo, mats.tongueRed);
  tongue.position.set(0, -0.14, 0.66);
  bodyGroup.add(tongue);

  // Arms
  const armGeo = trackGeo(new THREE.CapsuleGeometry(0.1, 0.28, 8, 12));
  const handGeo = trackGeo(new THREE.SphereGeometry(0.13, 12, 10));

  const makeArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.66, 0.02, 0.05);
    const arm = new THREE.Mesh(armGeo, bodyMat);
    arm.rotation.z = side * 0.95;
    arm.position.set(side * 0.18, -0.05, 0);
    arm.castShadow = true;
    pivot.add(arm);

    const hand = new THREE.Mesh(handGeo, bodyMat);
    hand.position.set(side * 0.36, -0.12, 0.04);
    hand.castShadow = true;
    pivot.add(hand);

    bodyGroup.add(pivot);
    return pivot;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Legs + Bouncy Shoes
  const legGeo = trackGeo(new THREE.CapsuleGeometry(0.11, 0.22, 8, 12));
  const shoeGeo = trackGeo(new THREE.SphereGeometry(0.17, 14, 12));
  shoeGeo.scale(0.95, 0.72, 1.35);

  const makeLeg = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.28, -0.52, 0);
    const leg = new THREE.Mesh(legGeo, bodyMat);
    leg.position.set(0, -0.14, 0);
    leg.castShadow = true;
    pivot.add(leg);

    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(0, -0.32, 0.08);
    shoe.castShadow = true;
    pivot.add(shoe);

    bodyGroup.add(pivot);
    return pivot;
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return { leftArm, rightArm, leftLeg, rightLeg };
}

export function createBlueSpiky3D(mats: SpeedRunMaterials): Character3DRig {
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.96; // Pivot so feet rest cleanly at y = 0
  root.add(bodyGroup);

  // Core cobalt torso sphere
  const coreGeo = trackGeo(new THREE.SphereGeometry(0.68, 24, 20));
  coreGeo.scale(1.02, 1.0, 0.94);
  const core = new THREE.Mesh(coreGeo, mats.blueBody);
  core.castShadow = true;
  core.receiveShadow = true;
  bodyGroup.add(core);

  // Sculpted radial spiky silhouette matching brand mascot
  const spikeGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.56, 14));
  const spikeDirs: Array<[number, number, number, number]> = [
    [0, 0.82, -0.04, 0], // Top center
    [-0.56, 0.68, -0.05, 0.62], // Top left
    [0.56, 0.68, -0.05, -0.62], // Top right
    [-0.78, 0.16, -0.08, 1.32], // Mid left
    [0.78, 0.16, -0.08, -1.32], // Mid right
    [-0.64, -0.34, -0.08, 2.05], // Low left
    [0.64, -0.34, -0.08, -2.05], // Low right
  ];

  for (const [x, y, z, rotZ] of spikeDirs) {
    const spike = new THREE.Mesh(spikeGeo, mats.blueBody);
    spike.position.set(x, y, z);
    spike.rotation.z = rotZ;
    spike.castShadow = true;
    bodyGroup.add(spike);
  }

  // Back spikes for 3D depth
  for (const [x, y, rotZ] of [
    [0, 0.55, -0.3],
    [-0.36, 0.2, 0.6],
    [0.36, 0.2, -0.6],
  ]) {
    const backSpike = new THREE.Mesh(spikeGeo, mats.blueBody);
    backSpike.position.set(x, y, -0.48);
    backSpike.rotation.x = -0.85;
    backSpike.rotation.z = rotZ;
    backSpike.castShadow = true;
    bodyGroup.add(backSpike);
  }

  const limbs = attachSharedFaceAndLimbs(
    bodyGroup,
    mats.blueBody,
    mats.blueShoes,
    mats,
    geometriesToDispose,
  );

  // Contact shadow disc
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.6, 1.6));
  const shadow = new THREE.Mesh(shadowGeo, mats.shadowDisc);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  return {
    root,
    bodyGroup,
    ...limbs,
    shadow,
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
    },
  };
}

export function createRedCloud3D(mats: SpeedRunMaterials): Character3DRig {
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.96;
  root.add(bodyGroup);

  // Core cherry-red torso sphere
  const coreGeo = trackGeo(new THREE.SphereGeometry(0.66, 24, 20));
  const core = new THREE.Mesh(coreGeo, mats.redBody);
  core.castShadow = true;
  core.receiveShadow = true;
  bodyGroup.add(core);

  // Fluffy scalloped cloud puffs around the body
  const puffGeo = trackGeo(new THREE.SphereGeometry(0.32, 16, 14));
  const puffOffsets: Array<[number, number, number, number]> = [
    [0, 0.64, -0.02, 1.05], // Top puff
    [-0.44, 0.48, -0.04, 0.95], // Top-left
    [0.44, 0.48, -0.04, 0.95], // Top-right
    [-0.64, 0.05, -0.05, 0.98], // Side-left
    [0.64, 0.05, -0.05, 0.98], // Side-right
    [-0.45, -0.36, -0.05, 0.92], // Bottom-left
    [0.45, -0.36, -0.05, 0.92], // Bottom-right
    [0, 0.16, -0.45, 1.15], // Back puff
  ];

  for (const [x, y, z, s] of puffOffsets) {
    const puff = new THREE.Mesh(puffGeo, mats.redBody);
    puff.position.set(x, y, z);
    puff.scale.setScalar(s);
    puff.castShadow = true;
    bodyGroup.add(puff);
  }

  const limbs = attachSharedFaceAndLimbs(
    bodyGroup,
    mats.redBody,
    mats.redShoes,
    mats,
    geometriesToDispose,
  );

  // Contact shadow disc
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.6, 1.6));
  const shadow = new THREE.Mesh(shadowGeo, mats.shadowDisc);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  return {
    root,
    bodyGroup,
    ...limbs,
    shadow,
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
    },
  };
}

export function createYellowStar3D(mats: SpeedRunMaterials): Character3DRig {
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometriesToDispose.push(g);
    return g;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.96;
  root.add(bodyGroup);

  // Sunny golden-yellow rounded star-boy torso sphere
  const coreGeo = trackGeo(new THREE.SphereGeometry(0.66, 24, 20));
  coreGeo.scale(1.04, 0.98, 0.94);
  const core = new THREE.Mesh(coreGeo, mats.yellowBody);
  core.castShadow = true;
  core.receiveShadow = true;
  bodyGroup.add(core);

  // Crown-like star rays around head & flanks
  const rayGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.52, 12));
  const rayDirs: Array<[number, number, number, number]> = [
    [0, 0.84, -0.02, 0],
    [-0.46, 0.72, -0.04, 0.52],
    [0.46, 0.72, -0.04, -0.52],
    [-0.78, 0.22, -0.06, 1.24],
    [0.78, 0.22, -0.06, -1.24],
    [-0.64, -0.32, -0.06, 2.02],
    [0.64, -0.32, -0.06, -2.02],
  ];
  for (const [x, y, z, rotZ] of rayDirs) {
    const ray = new THREE.Mesh(rayGeo, mats.yellowBody);
    ray.position.set(x, y, z);
    ray.rotation.z = rotZ;
    ray.castShadow = true;
    bodyGroup.add(ray);
  }

  // Back star tufts for full 3D silhouette
  for (const [x, y, rotZ] of [
    [0, 0.54, -0.2],
    [-0.36, 0.16, 0.55],
    [0.36, 0.16, -0.55],
  ]) {
    const backRay = new THREE.Mesh(rayGeo, mats.yellowBody);
    backRay.position.set(x, y, -0.46);
    backRay.rotation.x = -0.85;
    backRay.rotation.z = rotZ;
    backRay.castShadow = true;
    bodyGroup.add(backRay);
  }

  const limbs = attachSharedFaceAndLimbs(
    bodyGroup,
    mats.yellowBody,
    mats.yellowShoes,
    mats,
    geometriesToDispose,
  );

  // Contact shadow disc
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.6, 1.6));
  const shadow = new THREE.Mesh(shadowGeo, mats.shadowDisc);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  return {
    root,
    bodyGroup,
    ...limbs,
    shadow,
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
    },
  };
}

