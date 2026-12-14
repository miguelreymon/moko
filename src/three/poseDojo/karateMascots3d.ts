import * as THREE from 'three';
import type { MotionAction } from '../../types/game';

export type DojoPoseName = MotionAction | 'IDLE' | 'CELEBRATE';

export interface DojoPoseRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  shadow: THREE.Mesh;
  dispose: () => void;
}

function makeCrownBadgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#CA8A04';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(20, 96);
    ctx.lineTo(14, 42);
    ctx.lineTo(42, 64);
    ctx.lineTo(64, 24);
    ctx.lineTo(86, 64);
    ctx.lineTo(114, 42);
    ctx.lineTo(108, 96);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#EAB308';
    ctx.fillRect(20, 96, 88, 14);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildArticulatedKarateBody(params: {
  skinMat: THREE.Material;
  giMat: THREE.Material;
  trimMat: THREE.Material;
  beltMat: THREE.Material;
  crownMat: THREE.Material | null;
  eyeWhiteMat?: THREE.Material;
  eyePupilMat?: THREE.Material;
  mouthDarkMat?: THREE.Material;
  tongueRedMat?: THREE.Material;
  shadowMat: THREE.Material;
  variant: 'blue-spiky' | 'red-cloud' | 'hologram';
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
}): DojoPoseRig {
  const {
    skinMat,
    giMat,
    trimMat,
    beltMat,
    crownMat,
    eyeWhiteMat,
    eyePupilMat,
    mouthDarkMat,
    tongueRedMat,
    shadowMat,
    variant,
    trackGeo,
  } = params;

  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);

  // Pelvis / Gi lower skirt
  const pelvisGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.48, 0.34, 18));
  const pelvis = new THREE.Mesh(pelvisGeo, giMat);
  pelvis.position.y = -0.04;
  pelvis.castShadow = variant !== 'hologram';
  pelvis.receiveShadow = variant !== 'hologram';
  hips.add(pelvis);

  // Black belt wrap + front knot + hanging tails (matching artwork!)
  const beltRingGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.068, 10, 22));
  const beltRing = new THREE.Mesh(beltRingGeo, beltMat);
  beltRing.rotation.x = Math.PI / 2;
  beltRing.position.y = 0.09;
  beltRing.castShadow = variant !== 'hologram';
  hips.add(beltRing);

  const knotGeo = trackGeo(new THREE.SphereGeometry(0.088, 12, 10));
  const knot = new THREE.Mesh(knotGeo, beltMat);
  knot.position.set(0, 0.08, 0.43);
  hips.add(knot);

  const beltTailGeo = trackGeo(new THREE.BoxGeometry(0.085, 0.34, 0.03));
  for (const side of [-1, 1] as const) {
    const tail = new THREE.Mesh(beltTailGeo, beltMat);
    tail.position.set(side * 0.075, -0.09, 0.44);
    tail.rotation.z = side * -0.26;
    tail.rotation.x = -0.18;
    hips.add(tail);
  }

  // Torso group (pivots from waist)
  const torso = new THREE.Group();
  torso.position.y = 0.12;
  hips.add(torso);

  const chestGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.4, 0.62, 18));
  const chest = new THREE.Mesh(chestGeo, giMat);
  chest.position.y = 0.3;
  chest.castShadow = variant !== 'hologram';
  chest.receiveShadow = variant !== 'hologram';
  torso.add(chest);

  // Dark Navy Karate Gi V-collar lapels
  const lapelGeo = trackGeo(new THREE.BoxGeometry(0.075, 0.46, 0.06));
  for (const side of [-1, 1] as const) {
    const lapel = new THREE.Mesh(lapelGeo, trimMat);
    lapel.position.set(side * 0.11, 0.36, 0.41);
    lapel.rotation.z = side * -0.44;
    lapel.rotation.x = -0.14;
    torso.add(lapel);
  }

  // Golden Crown Crest on chest (matching artwork)
  if (crownMat) {
    const crestGeo = trackGeo(new THREE.PlaneGeometry(0.22, 0.22));
    const crest = new THREE.Mesh(crestGeo, crownMat);
    crest.position.set(0.21, 0.38, 0.44);
    crest.rotation.y = 0.25;
    torso.add(crest);
  }

  // Head Group
  const head = new THREE.Group();
  head.position.y = 0.98;
  torso.add(head);

  if (variant === 'hologram') {
    const holoHeadGeo = trackGeo(new THREE.SphereGeometry(0.42, 22, 18));
    const holoHead = new THREE.Mesh(holoHeadGeo, skinMat);
    head.add(holoHead);
  } else if (variant === 'blue-spiky') {
    const headCoreGeo = trackGeo(new THREE.SphereGeometry(0.56, 24, 20));
    headCoreGeo.scale(1.04, 0.98, 0.94);
    const headCore = new THREE.Mesh(headCoreGeo, skinMat);
    headCore.castShadow = true;
    headCore.receiveShadow = true;
    head.add(headCore);

    const spikeGeo = trackGeo(new THREE.ConeGeometry(0.23, 0.48, 12));
    const spikeDirs: Array<[number, number, number, number]> = [
      [0, 0.68, -0.02, 0],
      [-0.45, 0.56, -0.04, 0.58],
      [0.45, 0.56, -0.04, -0.58],
      [-0.64, 0.15, -0.06, 1.25],
      [0.64, 0.15, -0.06, -1.25],
      [-0.55, -0.25, -0.06, 1.88],
      [0.55, -0.25, -0.06, -1.88],
    ];
    for (const [x, y, z, rotZ] of spikeDirs) {
      const sp = new THREE.Mesh(spikeGeo, skinMat);
      sp.position.set(x, y, z);
      sp.rotation.z = rotZ;
      sp.castShadow = true;
      head.add(sp);
    }
    // Back spikes
    for (const [x, y, rotZ] of [
      [0, 0.45, -0.25],
      [-0.3, 0.15, 0.55],
      [0.3, 0.15, -0.55],
    ]) {
      const bsp = new THREE.Mesh(spikeGeo, skinMat);
      bsp.position.set(x, y, -0.4);
      bsp.rotation.x = -0.8;
      bsp.rotation.z = rotZ;
      bsp.castShadow = true;
      head.add(bsp);
    }
  } else {
    // Red Cloud head
    const headCoreGeo = trackGeo(new THREE.SphereGeometry(0.54, 24, 20));
    const headCore = new THREE.Mesh(headCoreGeo, skinMat);
    headCore.castShadow = true;
    headCore.receiveShadow = true;
    head.add(headCore);

    const puffGeo = trackGeo(new THREE.SphereGeometry(0.27, 16, 14));
    const puffs: Array<[number, number, number, number]> = [
      [0, 0.52, -0.02, 1.05],
      [-0.38, 0.39, -0.04, 0.95],
      [0.38, 0.39, -0.04, 0.95],
      [-0.54, 0.04, -0.04, 0.98],
      [0.54, 0.04, -0.04, 0.98],
      [-0.38, -0.28, -0.04, 0.9],
      [0.38, -0.28, -0.04, 0.9],
      [0, 0.14, -0.36, 1.1],
    ];
    for (const [x, y, z, s] of puffs) {
      const puff = new THREE.Mesh(puffGeo, skinMat);
      puff.position.set(x, y, z);
      puff.scale.setScalar(s);
      puff.castShadow = true;
      head.add(puff);
    }
  }

  // Expressive Eyes & Happy Open Mouth on Blue Spiky & Red Cloud
  if (variant !== 'hologram' && eyeWhiteMat && eyePupilMat && mouthDarkMat && tongueRedMat) {
    const scleraGeo = trackGeo(new THREE.SphereGeometry(0.145, 16, 14));
    scleraGeo.scale(0.88, 1.15, 0.52);
    const pupilGeo = trackGeo(new THREE.SphereGeometry(0.088, 14, 12));
    pupilGeo.scale(0.95, 1.06, 0.52);
    const glintGeo = trackGeo(new THREE.SphereGeometry(0.026, 10, 8));

    for (const side of [-1, 1] as const) {
      const eye = new THREE.Mesh(scleraGeo, eyeWhiteMat);
      eye.position.set(side * 0.17, 0.08, 0.5);
      head.add(eye);

      const pupil = new THREE.Mesh(pupilGeo, eyePupilMat);
      pupil.position.set(side * 0.155, 0.08, 0.555);
      head.add(pupil);

      const glint = new THREE.Mesh(glintGeo, eyeWhiteMat);
      glint.position.set(side * 0.12, 0.125, 0.59);
      head.add(glint);
    }

    const mouthGeo = trackGeo(new THREE.SphereGeometry(0.13, 14, 12));
    mouthGeo.scale(1.12, 0.9, 0.45);
    const mouth = new THREE.Mesh(mouthGeo, mouthDarkMat);
    mouth.position.set(0, -0.14, 0.5);
    head.add(mouth);

    const tongueGeo = trackGeo(new THREE.SphereGeometry(0.08, 12, 10));
    tongueGeo.scale(1.05, 0.65, 0.5);
    const tongue = new THREE.Mesh(tongueGeo, tongueRedMat);
    tongue.position.set(0, -0.18, 0.535);
    head.add(tongue);
  }

  // Articulated Arms (Upper Gi Sleeve + Forearm Gi Sleeve + Karate Hand)
  const upperSleeveGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.175, 0.34, 14));
  const forearmSleeveGeo = trackGeo(new THREE.CylinderGeometry(0.165, 0.19, 0.28, 14));
  const handGeo = trackGeo(new THREE.SphereGeometry(0.145, 14, 12));
  handGeo.scale(1.05, 1.15, 0.85);

  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.48, 0.5, 0);
    torso.add(shoulder);

    const upper = new THREE.Mesh(upperSleeveGeo, giMat);
    upper.position.y = -0.16;
    upper.castShadow = variant !== 'hologram';
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);

    const fore = new THREE.Mesh(forearmSleeveGeo, giMat);
    fore.position.y = -0.14;
    fore.castShadow = variant !== 'hologram';
    elbow.add(fore);

    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.y = -0.33;
    hand.castShadow = variant !== 'hologram';
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Articulated Legs (Thigh Gi Pant + Shin Gi Pant + Bare Foot)
  const thighGeo = trackGeo(new THREE.CylinderGeometry(0.175, 0.195, 0.34, 14));
  const shinGeo = trackGeo(new THREE.CylinderGeometry(0.185, 0.205, 0.32, 14));
  const footGeo = trackGeo(new THREE.SphereGeometry(0.16, 14, 12));
  footGeo.scale(1.05, 0.65, 1.4);

  const makeLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.25, -0.16, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(thighGeo, giMat);
    thigh.position.y = -0.16;
    thigh.castShadow = variant !== 'hologram';
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.33;
    hip.add(knee);

    const shin = new THREE.Mesh(shinGeo, giMat);
    shin.position.y = -0.15;
    shin.castShadow = variant !== 'hologram';
    knee.add(shin);

    const foot = new THREE.Mesh(footGeo, skinMat);
    foot.position.set(0, -0.34, 0.08);
    foot.castShadow = variant !== 'hologram';
    knee.add(foot);

    return { hip, knee };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Contact shadow disc
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(1.7, 1.7));
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  root.add(shadow);

  return {
    root,
    hips,
    torso,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    shadow,
    dispose: () => {},
  };
}

export function createDojoKarateMascots(): {
  blueKarate: DojoPoseRig;
  redKarate: DojoPoseRig;
  hologramFigure: DojoPoseRig;
  dispose: () => void;
} {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const crownTex = makeCrownBadgeTexture();
  textures.push(crownTex);

  // Shadow radial texture
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 64;
  sCanvas.height = 64;
  const sCtx = sCanvas.getContext('2d');
  if (sCtx) {
    const grad = sCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    sCtx.fillStyle = grad;
    sCtx.fillRect(0, 0, 64, 64);
  }
  const shadowTex = new THREE.CanvasTexture(sCanvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  textures.push(shadowTex);

  const blueSkin = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0055ff, roughness: 0.36, metalness: 0.04 }),
  );
  const redSkin = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf03a17, roughness: 0.38, metalness: 0.04 }),
  );
  const giWhite = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58, metalness: 0.02 }),
  );
  const giTrim = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 }),
  );
  const blackBelt = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45, metalness: 0.08 }),
  );
  const crownMat = trackMat(
    new THREE.MeshBasicMaterial({ map: crownTex, transparent: true }),
  );

  const eyeWhite = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.14,
      emissive: 0x1e293b,
      emissiveIntensity: 0.12,
    }),
  );
  const eyePupil = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0b132b, roughness: 0.25 }),
  );
  const mouthDark = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 }),
  );
  const tongueRed = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.5 }),
  );
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  );

  // Translucent Luminous Royal-Blue Hologram Material (exact center portal vibe!)
  const holoBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.95,
      roughness: 0.22,
      metalness: 0.1,
      transparent: true,
      opacity: 0.78,
    }),
  );
  const holoGiMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      emissive: 0x2563eb,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
    }),
  );
  const holoTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.15,
      transparent: true,
      opacity: 0.88,
    }),
  );

  const blueKarate = buildArticulatedKarateBody({
    skinMat: blueSkin,
    giMat: giWhite,
    trimMat: giTrim,
    beltMat: blackBelt,
    crownMat,
    eyeWhiteMat: eyeWhite,
    eyePupilMat: eyePupil,
    mouthDarkMat: mouthDark,
    tongueRedMat: tongueRed,
    shadowMat,
    variant: 'blue-spiky',
    trackGeo,
  });

  const redKarate = buildArticulatedKarateBody({
    skinMat: redSkin,
    giMat: giWhite,
    trimMat: giTrim,
    beltMat: blackBelt,
    crownMat,
    eyeWhiteMat: eyeWhite,
    eyePupilMat: eyePupil,
    mouthDarkMat: mouthDark,
    tongueRedMat: tongueRed,
    shadowMat,
    variant: 'red-cloud',
    trackGeo,
  });

  const hologramFigure = buildArticulatedKarateBody({
    skinMat: holoBodyMat,
    giMat: holoGiMat,
    trimMat: holoTrimMat,
    beltMat: holoTrimMat,
    crownMat: null,
    shadowMat,
    variant: 'hologram',
    trackGeo,
  });
  hologramFigure.shadow.visible = false;

  return {
    blueKarate,
    redKarate,
    hologramFigure,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

interface TargetPoseValues {
  hipsX: number;
  hipsY: number;
  hipsRotY: number;
  torsoRotX: number;
  torsoRotZ: number;
  headRotX: number;
  headRotZ: number;
  lShX: number;
  lShZ: number;
  lElX: number;
  lElZ: number;
  rShX: number;
  rShZ: number;
  rElX: number;
  rElZ: number;
  lHipX: number;
  lHipZ: number;
  lKneeX: number;
  rHipX: number;
  rHipZ: number;
  rKneeX: number;
}

const DEFAULT_POSE: TargetPoseValues = {
  hipsX: 0,
  hipsY: 0.92,
  hipsRotY: 0,
  torsoRotX: 0,
  torsoRotZ: 0,
  headRotX: 0,
  headRotZ: 0,
  lShX: 0,
  lShZ: -0.32,
  lElX: -0.35,
  lElZ: 0.15,
  rShX: 0,
  rShZ: 0.32,
  rElX: -0.35,
  rElZ: -0.15,
  lHipX: 0,
  lHipZ: -0.06,
  lKneeX: 0,
  rHipX: 0,
  rHipZ: 0.06,
  rKneeX: 0,
};

function computePoseTargets(pose: DojoPoseName, elapsedSec: number): TargetPoseValues {
  const p: TargetPoseValues = { ...DEFAULT_POSE };

  switch (pose) {
    case 'PUNCH': {
      // Exact iconic Dojo karate strike from artwork: wide horse stance, one fist chambered, one open palm thrusting forward!
      p.hipsY = 0.72;
      p.hipsRotY = -0.22;
      p.torsoRotX = 0.1;
      p.lShX = -0.15;
      p.lShZ = -0.58;
      p.lElX = -1.65;
      p.lElZ = 0.25;
      p.rShX = -1.42;
      p.rShZ = 0.55;
      p.rElX = -0.22;
      p.rElZ = -0.1;
      p.lHipX = -0.45;
      p.lHipZ = -0.46;
      p.lKneeX = 0.72;
      p.rHipX = -0.45;
      p.rHipZ = 0.46;
      p.rKneeX = 0.72;
      break;
    }
    case 'HANDS_UP': {
      const sway = Math.sin(elapsedSec * 5.2) * 0.1;
      p.hipsY = 0.94 + Math.abs(Math.sin(elapsedSec * 4.5)) * 0.05;
      p.lShX = -0.2;
      p.lShZ = -2.48 + sway;
      p.lElX = -0.2;
      p.rShX = -0.2;
      p.rShZ = 2.48 - sway;
      p.rElX = -0.2;
      p.lHipZ = -0.14;
      p.rHipZ = 0.14;
      break;
    }
    case 'DUCK': {
      p.hipsY = 0.54;
      p.torsoRotX = 0.34;
      p.headRotX = -0.22;
      p.lShX = -0.95;
      p.lShZ = -0.42;
      p.lElX = -1.25;
      p.lElZ = 0.65;
      p.rShX = -0.95;
      p.rShZ = 0.42;
      p.rElX = -1.25;
      p.rElZ = -0.65;
      p.lHipX = -1.05;
      p.lHipZ = -0.32;
      p.lKneeX = 1.55;
      p.rHipX = -1.05;
      p.rHipZ = 0.32;
      p.rKneeX = 1.55;
      break;
    }
    case 'JUMP': {
      const hop = Math.abs(Math.sin(elapsedSec * 5.4));
      p.hipsY = 1.04 + hop * 0.58;
      p.lShX = -0.35;
      p.lShZ = -2.15;
      p.lElX = -0.45;
      p.rShX = -0.35;
      p.rShZ = 2.15;
      p.rElX = -0.45;
      p.lHipX = -0.78;
      p.lKneeX = 1.15;
      p.rHipX = -0.52;
      p.rKneeX = 0.9;
      break;
    }
    case 'MOVE_LEFT': {
      p.hipsX = -0.32;
      p.hipsY = 0.78;
      p.hipsRotY = 0.28;
      p.torsoRotZ = 0.18;
      p.headRotZ = -0.12;
      p.lShX = -0.35;
      p.lShZ = -1.55;
      p.lElX = -0.15;
      p.rShX = -0.45;
      p.rShZ = 0.55;
      p.rElX = -1.15;
      p.lHipX = -0.42;
      p.lHipZ = -0.45;
      p.lKneeX = 0.65;
      p.rHipZ = 0.32;
      p.rKneeX = 0.25;
      break;
    }
    case 'MOVE_RIGHT': {
      p.hipsX = 0.32;
      p.hipsY = 0.78;
      p.hipsRotY = -0.28;
      p.torsoRotZ = -0.18;
      p.headRotZ = 0.12;
      p.rShX = -0.35;
      p.rShZ = 1.55;
      p.rElX = -0.15;
      p.lShX = -0.45;
      p.lShZ = -0.55;
      p.lElX = -1.15;
      p.rHipX = -0.42;
      p.rHipZ = 0.45;
      p.rKneeX = 0.65;
      p.lHipZ = -0.32;
      p.lKneeX = 0.25;
      break;
    }
    case 'FREEZE': {
      // Classic Karate Kid Crane Stance!
      p.hipsY = 0.96;
      p.lShX = -0.1;
      p.lShZ = -1.48;
      p.lElZ = -0.22;
      p.rShX = -0.1;
      p.rShZ = 1.48;
      p.rElZ = 0.22;
      p.rHipX = -1.25;
      p.rKneeX = 1.45;
      break;
    }
    case 'RUN_IN_PLACE': {
      const s = Math.sin(elapsedSec * 13);
      p.hipsY = 0.92 + Math.abs(s) * 0.12;
      p.torsoRotX = 0.14;
      p.lShX = s * 0.95;
      p.lShZ = -0.35;
      p.lElX = -1.2;
      p.rShX = -s * 0.95;
      p.rShZ = 0.35;
      p.rElX = -1.2;
      p.lHipX = -Math.max(0, s) * 1.1 + Math.max(0, -s) * 0.35;
      p.lKneeX = Math.max(0, s) * 1.25 + 0.25;
      p.rHipX = -Math.max(0, -s) * 1.1 + Math.max(0, s) * 0.35;
      p.rKneeX = Math.max(0, -s) * 1.25 + 0.25;
      break;
    }
    case 'CELEBRATE': {
      const bounce = Math.abs(Math.sin(elapsedSec * 8.5));
      p.hipsY = 0.96 + bounce * 0.45;
      p.hipsRotY = Math.sin(elapsedSec * 5) * 0.32;
      p.lShZ = -2.45;
      p.rShZ = 2.45;
      p.lKneeX = bounce * 0.45;
      p.rKneeX = bounce * 0.45;
      break;
    }
    case 'IDLE':
    default: {
      const breath = Math.sin(elapsedSec * 3.2);
      p.hipsY = 0.89 + breath * 0.03;
      p.lShX = -0.55;
      p.lShZ = -0.4;
      p.lElX = -0.95;
      p.rShX = -0.55;
      p.rShZ = 0.4;
      p.rElX = -0.95;
      p.lHipZ = -0.18;
      p.lKneeX = 0.22;
      p.rHipZ = 0.18;
      p.rKneeX = 0.22;
      break;
    }
  }

  return p;
}

export function applyPoseToRig(
  rig: DojoPoseRig,
  pose: DojoPoseName,
  elapsedSec: number,
  dt: number,
  mirrorX = false,
): void {
  const t = computePoseTargets(pose, elapsedSec);
  const speed = 13;

  const sx = mirrorX ? -1 : 1;
  const lShX = mirrorX ? t.rShX : t.lShX;
  const lShZ = mirrorX ? -t.rShZ : t.lShZ;
  const lElX = mirrorX ? t.rElX : t.lElX;
  const lElZ = mirrorX ? -t.rElZ : t.lElZ;
  const rShX = mirrorX ? t.lShX : t.rShX;
  const rShZ = mirrorX ? -t.lShZ : t.rShZ;
  const rElX = mirrorX ? t.lElX : t.rElX;
  const rElZ = mirrorX ? -t.lElZ : t.rElZ;

  const lHipX = mirrorX ? t.rHipX : t.lHipX;
  const lHipZ = mirrorX ? -t.rHipZ : t.lHipZ;
  const lKneeX = mirrorX ? t.rKneeX : t.lKneeX;
  const rHipX = mirrorX ? t.lHipX : t.rHipX;
  const rHipZ = mirrorX ? -t.lHipZ : t.rHipZ;
  const rKneeX = mirrorX ? t.lKneeX : t.rKneeX;

  rig.hips.position.x = THREE.MathUtils.damp(rig.hips.position.x, t.hipsX * sx, speed, dt);
  rig.hips.position.y = THREE.MathUtils.damp(rig.hips.position.y, t.hipsY, speed, dt);
  rig.hips.rotation.y = THREE.MathUtils.damp(rig.hips.rotation.y, t.hipsRotY * sx, speed, dt);

  rig.torso.rotation.x = THREE.MathUtils.damp(rig.torso.rotation.x, t.torsoRotX, speed, dt);
  rig.torso.rotation.z = THREE.MathUtils.damp(rig.torso.rotation.z, t.torsoRotZ * sx, speed, dt);

  rig.head.rotation.x = THREE.MathUtils.damp(rig.head.rotation.x, t.headRotX, speed, dt);
  rig.head.rotation.z = THREE.MathUtils.damp(rig.head.rotation.z, t.headRotZ * sx, speed, dt);

  rig.leftShoulder.rotation.x = THREE.MathUtils.damp(rig.leftShoulder.rotation.x, lShX, speed, dt);
  rig.leftShoulder.rotation.z = THREE.MathUtils.damp(rig.leftShoulder.rotation.z, lShZ, speed, dt);
  rig.leftElbow.rotation.x = THREE.MathUtils.damp(rig.leftElbow.rotation.x, lElX, speed, dt);
  rig.leftElbow.rotation.z = THREE.MathUtils.damp(rig.leftElbow.rotation.z, lElZ, speed, dt);

  rig.rightShoulder.rotation.x = THREE.MathUtils.damp(rig.rightShoulder.rotation.x, rShX, speed, dt);
  rig.rightShoulder.rotation.z = THREE.MathUtils.damp(rig.rightShoulder.rotation.z, rShZ, speed, dt);
  rig.rightElbow.rotation.x = THREE.MathUtils.damp(rig.rightElbow.rotation.x, rElX, speed, dt);
  rig.rightElbow.rotation.z = THREE.MathUtils.damp(rig.rightElbow.rotation.z, rElZ, speed, dt);

  rig.leftHip.rotation.x = THREE.MathUtils.damp(rig.leftHip.rotation.x, lHipX, speed, dt);
  rig.leftHip.rotation.z = THREE.MathUtils.damp(rig.leftHip.rotation.z, lHipZ, speed, dt);
  rig.leftKnee.rotation.x = THREE.MathUtils.damp(rig.leftKnee.rotation.x, lKneeX, speed, dt);

  rig.rightHip.rotation.x = THREE.MathUtils.damp(rig.rightHip.rotation.x, rHipX, speed, dt);
  rig.rightHip.rotation.z = THREE.MathUtils.damp(rig.rightHip.rotation.z, rHipZ, speed, dt);
  rig.rightKnee.rotation.x = THREE.MathUtils.damp(rig.rightKnee.rotation.x, rKneeX, speed, dt);

  // Scale contact shadow based on height
  const heightDelta = Math.max(0, rig.hips.position.y - 0.92);
  rig.shadow.scale.setScalar(Math.max(0.55, 1.0 - heightDelta * 0.35));
}
