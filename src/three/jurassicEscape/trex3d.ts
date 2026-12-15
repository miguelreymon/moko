import * as THREE from 'three';
import { createCartoonMaterial } from '../../utils/tvPerformance';

export interface TRex3DRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  lowerJaw: THREE.Group;
  tailGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  shadow: THREE.Mesh;
  dispose: () => void;
}

function makeDinoShadowTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 5, 32, 32, 30);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.58)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type TRexColorVariant = 'green' | 'orange';

/**
 * Composite 12-part procedural cartoon T-Rex rig.
 * Faces local +Z (so rotation.y = Math.PI faces down-track -Z chasing runners!).
 * Root pivot sits flush at ground level (y = 0).
 */
export function createJurassicTRex3D(variant: TRexColorVariant = 'green'): TRex3DRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const isOrange = variant === 'orange';

  // Varied material roughness across scales, belly, horns/claws, teeth, and eyes
  const scaleMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xea580c : 0x16a34a,
      roughness: 0.68,
      metalness: 0.04,
    }),
  );
  const darkScaleMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xb91c1c : 0x14532d,
      roughness: 0.72,
      metalness: 0.04,
    }),
  );
  const bellyMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xfed7aa : 0xfef08a,
      roughness: 0.45,
      metalness: 0.02,
    }),
  );
  const crestMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xfacc15 : 0xf97316,
      roughness: 0.4,
      metalness: 0.08,
    }),
  );
  const toothMat = trackMat(
    createCartoonMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.05 }),
  );
  const mouthMat = trackMat(
    createCartoonMaterial({ color: 0x991b1b, roughness: 0.52, metalness: 0.02 }),
  );
  const eyeAmberMat = trackMat(
    createCartoonMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.32,
      roughness: 0.14,
      metalness: 0.05,
    }),
  );
  const pupilMat = trackMat(
    createCartoonMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.1 }),
  );
  const clawMat = trackMat(
    createCartoonMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.12 }),
  );
  const shadowTex = makeDinoShadowTex();
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    }),
  );

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 1.85, 0);
  root.add(bodyGroup);

  // 1. Primary Torso (tilted forward aggressively)
  const torsoGeo = trackGeo(new THREE.SphereGeometry(1.02, 22, 18));
  torsoGeo.scale(0.92, 1.08, 1.32);
  const torso = new THREE.Mesh(torsoGeo, scaleMat);
  torso.rotation.x = 0.28;
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyGroup.add(torso);

  // 2. Belly Armor Plate
  const bellyGeo = trackGeo(new THREE.SphereGeometry(0.76, 18, 14));
  bellyGeo.scale(0.84, 0.96, 1.05);
  const belly = new THREE.Mesh(bellyGeo, bellyMat);
  belly.position.set(0, -0.22, 0.42);
  belly.rotation.x = 0.25;
  bodyGroup.add(belly);

  // 3. Neck & Dorsal Crest Spikes
  const neckGeo = trackGeo(new THREE.CapsuleGeometry(0.56, 0.55, 8, 14));
  const neck = new THREE.Mesh(neckGeo, scaleMat);
  neck.position.set(0, 0.88, 0.72);
  neck.rotation.x = 0.55;
  neck.castShadow = true;
  bodyGroup.add(neck);

  const spikeGeo = trackGeo(new THREE.ConeGeometry(0.18, 0.44, 8));
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(spikeGeo, crestMat);
    sp.position.set(0, 1.15 - i * 0.25, 0.42 - i * 0.44);
    sp.rotation.x = -0.35 - i * 0.12;
    bodyGroup.add(sp);
  }

  // 4. Articulated Head + Snapping Lower Jaw
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.48, 1.18);
  bodyGroup.add(headGroup);

  const craniumGeo = trackGeo(new THREE.BoxGeometry(1.24, 0.88, 1.25));
  const cranium = new THREE.Mesh(craniumGeo, scaleMat);
  cranium.position.set(0, 0.16, 0.1);
  cranium.castShadow = true;
  headGroup.add(cranium);

  const snoutGeo = trackGeo(new THREE.BoxGeometry(1.06, 0.62, 1.15));
  const snout = new THREE.Mesh(snoutGeo, darkScaleMat);
  snout.position.set(0, 0.1, 0.95);
  snout.castShadow = true;
  headGroup.add(snout);

  // Upper gum & tooth row
  const toothGeo = trackGeo(new THREE.ConeGeometry(0.085, 0.22, 6));
  for (let i = -2; i <= 2; i++) {
    const upperTooth = new THREE.Mesh(toothGeo, toothMat);
    upperTooth.rotation.x = Math.PI;
    upperTooth.position.set(i * 0.21, -0.24, 1.38 - Math.abs(i) * 0.08);
    headGroup.add(upperTooth);
  }
  // Side teeth
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const sideTooth = new THREE.Mesh(toothGeo, toothMat);
      sideTooth.rotation.x = Math.PI;
      sideTooth.position.set(side * 0.45, -0.24, 0.55 + k * 0.28);
      headGroup.add(sideTooth);
    }
  }

  // Brow ridges & fierce glowing amber eyes
  const browGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.16, 0.42));
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.2, 12, 10));
  const slitGeo = trackGeo(new THREE.SphereGeometry(0.11, 10, 8));
  slitGeo.scale(0.45, 1.25, 0.6);

  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(browGeo, crestMat);
    brow.position.set(side * 0.52, 0.56, 0.48);
    brow.rotation.z = -side * 0.24;
    headGroup.add(brow);

    const eye = new THREE.Mesh(eyeGeo, eyeAmberMat);
    eye.position.set(side * 0.54, 0.36, 0.52);
    headGroup.add(eye);

    const slit = new THREE.Mesh(slitGeo, pupilMat);
    slit.position.set(side * 0.62, 0.36, 0.68);
    headGroup.add(slit);
  }

  // Nostrils
  const nostrilGeo = trackGeo(new THREE.SphereGeometry(0.075, 8, 8));
  for (const side of [-1, 1]) {
    const nos = new THREE.Mesh(nostrilGeo, pupilMat);
    nos.position.set(side * 0.26, 0.32, 1.48);
    headGroup.add(nos);
  }

  // Hinged Lower Jaw
  const lowerJaw = new THREE.Group();
  lowerJaw.position.set(0, -0.24, 0.22);
  headGroup.add(lowerJaw);

  const jawGeo = trackGeo(new THREE.BoxGeometry(0.98, 0.34, 1.45));
  const jawMesh = new THREE.Mesh(jawGeo, bellyMat);
  jawMesh.position.set(0, -0.14, 0.58);
  jawMesh.castShadow = true;
  lowerJaw.add(jawMesh);

  const tongueGeo = trackGeo(new THREE.BoxGeometry(0.64, 0.12, 0.95));
  const tongue = new THREE.Mesh(tongueGeo, mouthMat);
  tongue.position.set(0, 0.02, 0.56);
  lowerJaw.add(tongue);

  for (let i = -2; i <= 2; i++) {
    const lowerTooth = new THREE.Mesh(toothGeo, toothMat);
    lowerTooth.position.set(i * 0.19, 0.08, 1.18 - Math.abs(i) * 0.06);
    lowerJaw.add(lowerTooth);
  }

  // 5. Heavy Articulated 3-Segment Tail
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, -0.12, -1.05);
  bodyGroup.add(tailGroup);

  const tailSeg1Geo = trackGeo(new THREE.ConeGeometry(0.64, 1.35, 12));
  tailSeg1Geo.rotateX(-Math.PI / 2);
  const tail1 = new THREE.Mesh(tailSeg1Geo, scaleMat);
  tail1.position.set(0, 0.02, -0.58);
  tail1.castShadow = true;
  tailGroup.add(tail1);

  const tailSeg2Geo = trackGeo(new THREE.ConeGeometry(0.42, 1.4, 10));
  tailSeg2Geo.rotateX(-Math.PI / 2);
  const tail2 = new THREE.Mesh(tailSeg2Geo, darkScaleMat);
  tail2.position.set(0, 0.12, -1.52);
  tailGroup.add(tail2);

  // 6. Tiny Waving T-Rex Arms
  const armGeo = trackGeo(new THREE.CapsuleGeometry(0.11, 0.32, 6, 10));
  const armClawGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.18, 6));
  const makeArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.72, -0.1, 0.92);
    const arm = new THREE.Mesh(armGeo, scaleMat);
    arm.rotation.x = Math.PI / 2.4;
    arm.position.set(0, -0.12, 0.18);
    pivot.add(arm);

    for (const c of [-0.05, 0.05]) {
      const cl = new THREE.Mesh(armClawGeo, clawMat);
      cl.rotation.x = Math.PI * 0.68;
      cl.position.set(c, -0.26, 0.38);
      pivot.add(cl);
    }
    bodyGroup.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 7. Muscular Stomping Hind Legs + 3-Toed Claws
  const thighGeo = trackGeo(new THREE.CapsuleGeometry(0.32, 0.6, 8, 12));
  const shinGeo = trackGeo(new THREE.CapsuleGeometry(0.2, 0.58, 8, 12));
  const footGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.24, 0.68));
  const toeClawGeo = trackGeo(new THREE.ConeGeometry(0.075, 0.24, 6));

  const makeLeg = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.64, -0.35, -0.12);

    const thigh = new THREE.Mesh(thighGeo, darkScaleMat);
    thigh.position.set(0, -0.32, 0.05);
    thigh.rotation.x = -0.25;
    thigh.castShadow = true;
    pivot.add(thigh);

    const shin = new THREE.Mesh(shinGeo, scaleMat);
    shin.position.set(0, -0.92, -0.05);
    shin.rotation.x = 0.22;
    shin.castShadow = true;
    pivot.add(shin);

    const foot = new THREE.Mesh(footGeo, scaleMat);
    foot.position.set(0, -1.36, 0.16);
    foot.castShadow = true;
    pivot.add(foot);

    for (const tc of [-0.16, 0, 0.16]) {
      const claw = new THREE.Mesh(toeClawGeo, clawMat);
      claw.rotation.x = Math.PI / 2;
      claw.position.set(tc, -1.42, 0.56);
      pivot.add(claw);
    }

    bodyGroup.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Contact shadow disc
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(3.4, 3.8));
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  return {
    root,
    bodyGroup,
    headGroup,
    lowerJaw,
    tailGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    shadow,
    dispose: () => {
      shadowTex.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
