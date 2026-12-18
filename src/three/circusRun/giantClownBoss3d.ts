import * as THREE from 'three';
import { createCartoonMaterial } from '../../utils/tvPerformance';

export interface GiantClownBossOptions {
  lowMemoryMode?: boolean;
  anisotropy?: number;
}

export interface GiantClownUpdateOpts {
  visible: boolean;
  z: number;
  x?: number;
  y?: number;
  scaleMult?: number;
  extraSpinY?: number;
  throwAnimL?: number;
  throwAnimR?: number;
  hitRecoil?: number;
  /** 0..1 progress while winding up the giant counter-pie overhead */
  windupGiantPie?: number;
  /** 0..1 impulse right after hurling the giant counter-pie forward */
  giantThrowRelease?: number;
  /** Number of pies that have hit the boss (0..8+) for progressive cream splats */
  piesHit?: number;
}

export interface GiantClownBossRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  /** World-ish anchor offset above clown's hands where the giant counter-pie rests during windup */
  overheadLocalPos: THREE.Vector3;
  update: (timeSec: number, opts: GiantClownUpdateOpts) => void;
  dispose: () => void;
}

function makeSuitTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Vibrant royal-blue & golden-yellow vertical circus stripes
  const stripes = 8;
  const sw = c.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#1d4ed8' : '#facc15';
    ctx.fillRect(i * sw, 0, sw + 1, c.height);
    // Subtle shading along stripe seam
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    ctx.fillRect(i * sw, 0, 4, c.height);
  }

  // Cheerful polka dots overlaid on stripes
  const dotColors = ['#ef4444', '#22c55e', '#f43f5e', '#38bdf8', '#ffffff'];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 8; col++) {
      const cx = (col + (row % 2 === 0 ? 0.5 : 0.25)) * (c.width / 8);
      const cy = (row + 0.5) * (c.height / 6);
      ctx.beginPath();
      ctx.arc(cx, cy, 15, 0, Math.PI * 2);
      ctx.fillStyle = dotColors[(row * 3 + col) % dotColors.length];
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(16, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

function makeStripedTexture(
  colorA: string,
  colorB: string,
  stripeCount: number,
  diagonal: boolean,
  anisotropy: number,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = colorB;
  if (diagonal) {
    const step = 256 / stripeCount;
    for (let x = -256; x < 512; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + step, 0);
      ctx.lineTo(x + step + 256, 256);
      ctx.lineTo(x + 256, 256);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    const sw = 256 / stripeCount;
    for (let i = 0; i < stripeCount; i += 2) {
      ctx.fillRect(i * sw, 0, sw, 256);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(16, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

function makeBowtieTexture(anisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e11d48';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#fef08a';
  for (let y = 18; y < 128; y += 34) {
    for (let x = 18; x < 256; x += 36) {
      ctx.beginPath();
      ctx.arc(x + ((y / 34) % 2) * 16, y, 8.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(16, Math.max(1, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural 3D Giant Circus Clown Boss (~11.8m tall, grounded cleanly at y = 0).
 * Built with rich composite geometry, procedural circus-fabric CanvasTextures,
 * articulated eyebrows/arms/head, and progressive whipped-cream splat decals.
 */
export function buildGiantClownBoss3D(
  options: GiantClownBossOptions = {},
): GiantClownBossRig {
  const lowMem = options.lowMemoryMode ?? false;
  const aniso = lowMem ? 2 : options.anisotropy ?? 16;
  const seg = lowMem ? 12 : 22;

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
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  const suitTex = trackTex(makeSuitTexture(aniso));
  const pantsTex = trackTex(makeStripedTexture('#dc2626', '#fef3c7', 8, false, aniso));
  const sleeveTex = trackTex(makeStripedTexture('#f97316', '#facc15', 6, true, aniso));
  const hatTex = trackTex(makeStripedTexture('#7e22ce', '#facc15', 6, true, aniso));
  const bowTex = trackTex(makeBowtieTexture(aniso));

  // Varied PBR materials on PC/Ultra 4K, lightweight Toon/Lambert on Smart TV
  const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
    if (lowMem) {
      return trackMat(createCartoonMaterial(params));
    }
    const m = new THREE.MeshStandardMaterial(params);
    m.envMapIntensity = 0.25;
    return trackMat(m);
  };

  const matSuit = makeMat({ map: suitTex, roughness: 0.78, metalness: 0.04 });
  const matPants = makeMat({ map: pantsTex, roughness: 0.8, metalness: 0.03 });
  const matSleeve = makeMat({ map: sleeveTex, roughness: 0.78, metalness: 0.04 });
  const matHat = makeMat({ map: hatTex, roughness: 0.65, metalness: 0.08 });
  const matBow = makeMat({ map: bowTex, roughness: 0.48, metalness: 0.1 });

  const matPorcelain = makeMat({ color: 0xfffaf0, roughness: 0.56, metalness: 0.02 });
  const matGlove = makeMat({ color: 0xf8fafc, roughness: 0.62, metalness: 0.02 });
  const matRuffle = makeMat({ color: 0xffffff, roughness: 0.76, metalness: 0.02 });
  const matRedGloss = makeMat({ color: 0xef4444, roughness: 0.18, metalness: 0.1 });
  const matShoeYellow = makeMat({ color: 0xfacc15, roughness: 0.22, metalness: 0.12 });
  const matGold = makeMat({ color: 0xf59e0b, roughness: 0.28, metalness: 0.65 });
  const matHairOrange = makeMat({ color: 0xf97316, roughness: 0.88, metalness: 0.02 });
  const matHairRed = makeMat({ color: 0xea580c, roughness: 0.9, metalness: 0.02 });
  const matMakeupBlue = makeMat({ color: 0x2563eb, roughness: 0.5, metalness: 0.04 });
  const matCheek = makeMat({ color: 0xfb7185, roughness: 0.65, metalness: 0.02 });
  const matDark = makeMat({ color: 0x0f172a, roughness: 0.25, metalness: 0.05 });
  const matMouthRed = makeMat({ color: 0xdc2626, roughness: 0.32, metalness: 0.06 });
  const matCyanBtn = makeMat({ color: 0x06b6d4, roughness: 0.24, metalness: 0.15 });
  const matGreenBtn = makeMat({ color: 0x22c55e, roughness: 0.24, metalness: 0.15 });
  const matPurpleTrim = makeMat({ color: 0x9333ea, roughness: 0.55, metalness: 0.08 });
  const matCreamSplat = makeMat({ color: 0xfffbeb, roughness: 0.72, metalness: 0.02 });

  const root = new THREE.Group();
  root.name = 'GiantClownBoss3D';

  // Inner animated body group so root.position.y stays grounded cleanly at y = 0
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // =========================================================================
  // 1. OVERSIZED GLOSSY CLOWN SHOES (grounded at y = 0)
  // =========================================================================
  const buildShoe = (side: -1 | 1) => {
    const shoe = new THREE.Group();
    shoe.position.set(side * 1.45, 0, 0.35);
    shoe.rotation.y = side * -0.18;

    const sole = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.38, 0.24, 2.75)),
      matDark,
    );
    sole.position.set(0, 0.12, 0.22);

    const heel = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.62, 0.68, 0.76, seg)),
      matRedGloss,
    );
    heel.position.set(0, 0.58, -0.45);

    const vamp = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.76, seg, Math.max(10, seg - 4))),
      matRedGloss,
    );
    vamp.scale.set(0.95, 0.74, 1.55);
    vamp.position.set(0, 0.54, 0.38);

    const toeBulb = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.84, seg, Math.max(10, seg - 4))),
      matShoeYellow,
    );
    toeBulb.scale.set(1.0, 0.88, 1.05);
    toeBulb.position.set(0, 0.68, 1.32);

    const buckle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.65, 0.22, 0.32)),
      matGold,
    );
    buckle.position.set(0, 0.96, 0.45);

    const ankleCuff = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.64, 0.16, 10, seg)),
      matRuffle,
    );
    ankleCuff.rotation.x = Math.PI * 0.5;
    ankleCuff.position.set(0, 0.98, -0.35);

    shoe.add(sole, heel, vamp, toeBulb, buckle, ankleCuff);
    return shoe;
  };
  bodyGroup.add(buildShoe(-1), buildShoe(1));

  // =========================================================================
  // 2. BAGGY STRIPED PANT LEGS
  // =========================================================================
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.88, 1.02, 2.65, seg));
  const kneePuffGeo = trackGeo(new THREE.SphereGeometry(1.06, seg, Math.max(10, seg - 4)));
  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(legGeo, matPants);
    leg.position.set(side * 1.35, 2.25, 0);
    leg.rotation.z = side * -0.05;
    const knee = new THREE.Mesh(kneePuffGeo, matPants);
    knee.scale.set(1, 0.82, 1);
    knee.position.set(side * 1.38, 1.68, 0.06);
    bodyGroup.add(leg, knee);
  }

  // =========================================================================
  // 3. PLUMP CIRCUS TORSO, BELT, SUSPENDERS & POMPOM BUTTONS
  // =========================================================================
  const torso = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(2.42, seg + 4, seg)),
    matSuit,
  );
  torso.scale.set(1.06, 1.24, 0.96);
  torso.position.set(0, 5.15, 0);
  bodyGroup.add(torso);

  // Glossy purple waist belt + big gold circus buckle
  const belt = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.38, 0.24, 12, seg + 6)),
    matPurpleTrim,
  );
  belt.rotation.x = Math.PI * 0.5;
  belt.scale.set(1.05, 0.96, 1);
  belt.position.set(0, 3.85, 0);
  bodyGroup.add(belt);

  const beltBuckle = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 0.72, 0.26)),
    matGold,
  );
  beltBuckle.position.set(0, 3.85, 2.38);
  bodyGroup.add(beltBuckle);

  // Suspenders curving over shoulders
  const suspGeo = trackGeo(new THREE.TorusGeometry(2.35, 0.14, 10, seg, Math.PI * 0.82));
  for (const side of [-1, 1] as const) {
    const susp = new THREE.Mesh(suspGeo, matRedGloss);
    susp.position.set(side * 0.82, 5.25, 0.05);
    susp.rotation.y = Math.PI * 0.5 + side * 0.14;
    susp.rotation.z = 0.22;
    bodyGroup.add(susp);
  }

  // 3 Big glossy pompom buttons down the front belly
  const btnGeo = trackGeo(new THREE.SphereGeometry(0.38, 14, 12));
  const btnMats = [matRedGloss, matCyanBtn, matGreenBtn];
  const btnPositions: [number, number][] = [
    [6.18, 2.28],
    [5.35, 2.48],
    [4.52, 2.36],
  ];
  btnPositions.forEach(([by, bz], idx) => {
    const btn = new THREE.Mesh(btnGeo, btnMats[idx]);
    btn.position.set(0, by, bz);
    bodyGroup.add(btn);
  });

  // =========================================================================
  // 4. PLEATED 14-PETAL RUFFLED COLLAR & OVERSIZED BOWTIE
  // =========================================================================
  const collarGroup = new THREE.Group();
  collarGroup.position.set(0, 7.62, 0.08);
  const petalGeo = trackGeo(new THREE.ConeGeometry(0.55, 1.15, 8));
  const petalCount = lowMem ? 10 : 14;
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const petal = new THREE.Mesh(petalGeo, i % 2 === 0 ? matRuffle : matShoeYellow);
    petal.position.set(Math.cos(angle) * 1.48, 0.02 * Math.sin(i * 3), Math.sin(angle) * 1.48);
    petal.rotation.z = -Math.PI * 0.5;
    petal.rotation.y = -angle;
    petal.scale.set(0.42, 1.0, 1.08);
    collarGroup.add(petal);
  }
  const collarCore = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.18, 0.3, 10, seg)),
    matRuffle,
  );
  collarCore.rotation.x = Math.PI * 0.5;
  collarGroup.add(collarCore);
  bodyGroup.add(collarGroup);

  // Oversized polka-dot bowtie right under chin
  const bowtie = new THREE.Group();
  bowtie.position.set(0, 7.22, 1.85);
  const bowWingGeo = trackGeo(new THREE.ConeGeometry(0.68, 1.45, 10));
  for (const side of [-1, 1] as const) {
    const wing = new THREE.Mesh(bowWingGeo, matBow);
    wing.rotation.z = side * Math.PI * 0.5;
    wing.scale.set(0.95, 1, 0.45);
    wing.position.set(side * 0.72, 0, 0);
    bowtie.add(wing);
  }
  const bowKnot = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.36, 12, 10)),
    matShoeYellow,
  );
  bowKnot.scale.set(1, 0.9, 0.75);
  bowtie.add(bowKnot);
  bodyGroup.add(bowtie);

  // =========================================================================
  // 5. ARTICULATED CLOWN HEAD (Expressive Face, Curly Afro Hair & Striped Hat)
  // =========================================================================
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 8.95, 0.12);
  bodyGroup.add(headGroup);

  const cranium = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(1.48, seg + 4, seg)),
    matPorcelain,
  );
  cranium.scale.set(1.04, 1.08, 0.98);
  headGroup.add(cranium);

  // Rounded clown ears
  const earGeo = trackGeo(new THREE.SphereGeometry(0.34, 12, 10));
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(earGeo, matPorcelain);
    ear.position.set(side * 1.46, -0.04, -0.05);
    headGroup.add(ear);
  }

  // Glossy cherry-red clown nose!
  const nose = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.46, seg, Math.max(10, seg - 4))),
    matRedGloss,
  );
  nose.position.set(0, -0.02, 1.56);
  headGroup.add(nose);

  // Rosy blush cheeks
  const cheekGeo = trackGeo(new THREE.SphereGeometry(0.34, 12, 10));
  for (const side of [-1, 1] as const) {
    const cheek = new THREE.Mesh(cheekGeo, matCheek);
    cheek.scale.set(1.1, 0.78, 0.45);
    cheek.position.set(side * 0.88, -0.32, 1.18);
    headGroup.add(cheek);
  }

  // Cobalt blue star/diamond eye makeup + big cartoon eyes + articulated eyebrows
  const makeupGeo = trackGeo(new THREE.OctahedronGeometry(0.42, 0));
  const scleraGeo = trackGeo(new THREE.SphereGeometry(0.3, 14, 12));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.17, 12, 10));
  const glintGeo = trackGeo(new THREE.SphereGeometry(0.065, 8, 8));
  const browGeo = trackGeo(new THREE.CapsuleGeometry(0.095, 0.46, 6, 10));

  const leftBrow = new THREE.Mesh(browGeo, matHairRed);
  const rightBrow = new THREE.Mesh(browGeo, matHairRed);

  for (const side of [-1, 1] as const) {
    const makeup = new THREE.Mesh(makeupGeo, matMakeupBlue);
    makeup.scale.set(0.95, 1.25, 0.22);
    makeup.position.set(side * 0.56, 0.36, 1.24);
    headGroup.add(makeup);

    const sclera = new THREE.Mesh(scleraGeo, matRuffle);
    sclera.scale.set(0.95, 1.12, 0.65);
    sclera.position.set(side * 0.56, 0.36, 1.32);
    headGroup.add(sclera);

    const pupil = new THREE.Mesh(pupilGeo, matDark);
    pupil.position.set(side * 0.55, 0.34, 1.48);
    headGroup.add(pupil);

    const glint = new THREE.Mesh(glintGeo, matRuffle);
    glint.position.set(side * 0.55 + 0.06, 0.43, 1.62);
    headGroup.add(glint);

    const brow = side === -1 ? leftBrow : rightBrow;
    brow.position.set(side * 0.58, 0.84, 1.32);
    brow.rotation.z = Math.PI * 0.5 + side * -0.14;
    headGroup.add(brow);
  }

  // Wide smiling painted red mouth + open dark cavity + cartoon teeth
  const mouthCavity = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.62, 14, 12)),
    matDark,
  );
  mouthCavity.scale.set(1.25, 0.58, 0.38);
  mouthCavity.position.set(0, -0.64, 1.2);
  headGroup.add(mouthCavity);

  const upperLip = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.76, 0.16, 10, 18, Math.PI)),
    matMouthRed,
  );
  upperLip.rotation.z = Math.PI;
  upperLip.scale.set(1.06, 0.72, 0.85);
  upperLip.position.set(0, -0.5, 1.28);
  headGroup.add(upperLip);

  const lowerLip = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.76, 0.18, 10, 18, Math.PI)),
    matMouthRed,
  );
  lowerLip.rotation.z = Math.PI;
  lowerLip.scale.set(1.08, 0.92, 0.85);
  lowerLip.position.set(0, -0.62, 1.26);
  headGroup.add(lowerLip);

  // Curved row of glossy white teeth
  const toothGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.22, 0.14));
  for (let ti = -2; ti <= 2; ti++) {
    const tooth = new THREE.Mesh(toothGeo, matRuffle);
    const angle = ti * 0.24;
    tooth.position.set(Math.sin(angle) * 0.62, -0.57 + Math.abs(ti) * 0.03, 1.38 - Math.abs(ti) * 0.05);
    tooth.rotation.y = angle;
    headGroup.add(tooth);
  }

  // Big Fluffy Curly Clown Afro Hair Tufts flanking both sides & back of head!
  const hairTuftGeo = trackGeo(new THREE.IcosahedronGeometry(0.56, lowMem ? 0 : 1));
  const hairOffsets: [number, number, number, number][] = [
    [-1.42, 0.52, 0.15, 1.08],
    [-1.68, 0.12, 0.05, 1.15],
    [-1.56, -0.32, 0.1, 0.96],
    [-1.28, 0.88, -0.1, 0.94],
    [-1.35, 0.28, -0.58, 1.05],
    [1.42, 0.52, 0.15, 1.08],
    [1.68, 0.12, 0.05, 1.15],
    [1.56, -0.32, 0.1, 0.96],
    [1.28, 0.88, -0.1, 0.94],
    [1.35, 0.28, -0.58, 1.05],
    [-0.78, 0.35, -1.28, 1.08],
    [0.0, 0.42, -1.38, 1.12],
    [0.78, 0.35, -1.28, 1.08],
    [0.0, -0.22, -1.34, 1.0],
  ];
  hairOffsets.forEach(([hx, hy, hz, sc], idx) => {
    const tuft = new THREE.Mesh(hairTuftGeo, idx % 2 === 0 ? matHairOrange : matHairRed);
    tuft.position.set(hx, hy, hz);
    tuft.scale.setScalar(sc);
    tuft.rotation.set(idx * 0.7, idx * 1.1, idx * 0.4);
    headGroup.add(tuft);
  });

  // Crooked Striped Circus Top-Hat with Gold Band, Star Emblem & Bouncy Pompom
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0.14, 1.38, -0.05);
  hatGroup.rotation.z = -0.14;
  hatGroup.rotation.x = -0.08;

  const hatBrim = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.68, 1.74, 0.18, seg + 4)),
    matPurpleTrim,
  );
  const hatCrown = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.22, 0.94, 1.62, seg + 4)),
    matHat,
  );
  hatCrown.position.set(0, 0.86, 0);

  const hatBand = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.01, 0.97, 0.28, seg + 4)),
    matGold,
  );
  hatBand.position.set(0, 0.24, 0);

  const hatStar = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.36, 0)),
    matShoeYellow,
  );
  hatStar.scale.set(1.1, 1.1, 0.45);
  hatStar.position.set(0, 0.56, 1.05);

  const hatPom = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.42, 14, 12)),
    matRedGloss,
  );
  hatPom.position.set(0, 1.82, 0);

  hatGroup.add(hatBrim, hatCrown, hatBand, hatStar, hatPom);
  headGroup.add(hatGroup);

  // =========================================================================
  // 6. ARTICULATED CLOWN ARMS & GIANT 4-FINGERED CARTOON GLOVES
  // =========================================================================
  const buildArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    // Shoulder pivot right outside torso
    arm.position.set(side * 2.55, 6.72, 0.1);

    const shoulderPuff = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.86, seg, Math.max(10, seg - 4))),
      matSleeve,
    );
    arm.add(shoulderPuff);

    const upperArm = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.62, 0.54, 1.85, seg)),
      matSleeve,
    );
    upperArm.position.set(side * 0.45, -1.05, 0.15);
    upperArm.rotation.z = side * 0.34;
    arm.add(upperArm);

    const forearm = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.54, 0.48, 1.65, seg)),
      matPants,
    );
    forearm.position.set(side * 0.95, -2.42, 0.48);
    forearm.rotation.z = side * 0.18;
    forearm.rotation.x = -0.25;
    arm.add(forearm);

    const wristRuffle = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.56, 0.18, 10, seg)),
      matRuffle,
    );
    wristRuffle.rotation.x = Math.PI * 0.5;
    wristRuffle.position.set(side * 1.08, -3.22, 0.68);
    arm.add(wristRuffle);

    // Giant Cartoon White Glove
    const hand = new THREE.Group();
    hand.position.set(side * 1.15, -3.72, 0.82);

    const palm = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.66, 14, 12)),
      matGlove,
    );
    palm.scale.set(1.05, 1.12, 0.62);
    hand.add(palm);

    const fingerGeo = trackGeo(new THREE.CapsuleGeometry(0.16, 0.42, 6, 8));
    for (let fi = 0; fi < 3; fi++) {
      const finger = new THREE.Mesh(fingerGeo, matGlove);
      finger.position.set((fi - 1) * 0.34, -0.68, 0.08);
      finger.rotation.z = (fi - 1) * 0.14;
      hand.add(finger);
    }
    const thumb = new THREE.Mesh(fingerGeo, matGlove);
    thumb.position.set(-side * 0.62, -0.15, 0.16);
    thumb.rotation.z = side * 0.85;
    hand.add(thumb);

    arm.add(hand);
    return arm;
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  bodyGroup.add(leftArm, rightArm);

  // =========================================================================
  // 7. PROGRESSIVE WHIPPED-CREAM SPLAT DECALS (Reveal as pies hit the clown!)
  // =========================================================================
  const splatGeo = trackGeo(new THREE.SphereGeometry(0.58, 12, 10));
  const splatDropsGeo = trackGeo(new THREE.SphereGeometry(0.22, 8, 8));
  const splatConfigs: { parent: THREE.Object3D; pos: [number, number, number]; scale: number }[] = [
    { parent: headGroup, pos: [-0.55, 0.35, 1.48], scale: 1.05 },
    { parent: headGroup, pos: [0.58, -0.25, 1.46], scale: 1.15 },
    { parent: bodyGroup, pos: [0.65, 5.85, 2.38], scale: 1.45 },
    { parent: headGroup, pos: [0.05, 0.85, 1.42], scale: 1.12 },
    { parent: bodyGroup, pos: [-0.95, 5.05, 2.32], scale: 1.5 },
    { parent: headGroup, pos: [0.0, -0.15, 1.66], scale: 1.25 },
    { parent: bodyGroup, pos: [0.15, 4.42, 2.42], scale: 1.55 },
  ];
  const splatGroups: THREE.Group[] = [];
  for (const cfg of splatConfigs) {
    const sg = new THREE.Group();
    const core = new THREE.Mesh(splatGeo, matCreamSplat);
    core.scale.set(1.15, 1.0, 0.32);
    sg.add(core);
    for (let d = 0; d < 4; d++) {
      const ang = (d / 4) * Math.PI * 2 + 0.4;
      const drop = new THREE.Mesh(splatDropsGeo, matCreamSplat);
      drop.position.set(Math.cos(ang) * 0.56, Math.sin(ang) * 0.52, 0.04);
      drop.scale.set(1, 1, 0.35);
      sg.add(drop);
    }
    sg.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    sg.scale.setScalar(cfg.scale);
    sg.visible = false;
    cfg.parent.add(sg);
    splatGroups.push(sg);
  }

  // Exact overhead local position between raised clown hands for Giant Counter-Pie
  const overheadLocalPos = new THREE.Vector3(0, 12.6, 1.65);

  const update = (timeSec: number, opts: GiantClownUpdateOpts) => {
    root.visible = opts.visible;
    if (!opts.visible) return;

    const sc = opts.scaleMult ?? 1;
    const hitRecoil = Math.max(0, Math.min(1, opts.hitRecoil ?? 0));
    const throwL = Math.max(0, Math.min(1, opts.throwAnimL ?? 0));
    const throwR = Math.max(0, Math.min(1, opts.throwAnimR ?? 0));
    const windup = Math.max(0, Math.min(1, opts.windupGiantPie ?? 0));
    const giantRelease = Math.max(0, Math.min(1, opts.giantThrowRelease ?? 0));
    const piesHit = opts.piesHit ?? 0;

    root.position.set(opts.x ?? 0, opts.y ?? 0, opts.z);
    root.scale.setScalar(sc);

    // Cheerful bouncy circus idle + comedic hit recoil + angry windup tension
    const bounce = Math.abs(Math.sin(timeSec * 3.1)) * 0.32;
    const recoilTilt = Math.sin(hitRecoil * Math.PI) * -0.34;
    const windupCrouch = windup * 0.38;

    bodyGroup.position.set(
      Math.sin(timeSec * 2.2) * 0.18 + (hitRecoil > 0.05 ? Math.sin(timeSec * 52) * 0.22 * hitRecoil : 0),
      Math.max(0, bounce - windupCrouch),
      -hitRecoil * 0.75 + giantRelease * 0.9,
    );
    bodyGroup.rotation.set(
      recoilTilt + windup * -0.14 + giantRelease * 0.34,
      Math.sin(timeSec * 1.45) * 0.14 + (opts.extraSpinY ?? 0),
      Math.sin(timeSec * 2.2) * 0.055,
    );

    // Expressive head bobbing + hat bounce + eyebrow anger during giant pie windup!
    headGroup.rotation.set(
      Math.sin(timeSec * 3.1) * 0.08 + recoilTilt * 0.7 + giantRelease * 0.2,
      Math.sin(timeSec * 1.9) * 0.14,
      Math.cos(timeSec * 2.4) * 0.075,
    );
    const noseSquash = 1 + Math.sin(hitRecoil * Math.PI) * 0.32 + Math.sin(timeSec * 6.2) * 0.04;
    nose.scale.set(noseSquash, 1 / Math.sqrt(noseSquash), noseSquash);

    // Furrow eyebrows deeply when winding up or throwing the giant counter-pie!
    const anger = Math.max(windup, giantRelease * 0.9, hitRecoil * 0.7);
    leftBrow.rotation.z = Math.PI * 0.5 + 0.14 - anger * 0.52;
    rightBrow.rotation.z = Math.PI * 0.5 - 0.14 + anger * 0.52;
    leftBrow.position.y = 0.84 - anger * 0.14;
    rightBrow.position.y = 0.84 - anger * 0.14;

    // Articulated arms:
    // - Normal taunt: cheerful rhythmic circus waves
    // - Windup: BOTH arms lift high overhead holding the Giant Counter-Pie!
    // - Release: BOTH arms heave forward violently to hurl the giant pie!
    const idleSwingL = Math.sin(timeSec * 3.4) * 0.32;
    const idleSwingR = Math.cos(timeSec * 3.4) * 0.32;

    if (windup > 0.01) {
      // Smoothly lift both arms straight up overhead cradling the giant pie
      const lift = Math.min(1, windup * 1.35);
      leftArm.rotation.set(-lift * 2.65, 0.22 * lift, -lift * 0.35);
      rightArm.rotation.set(-lift * 2.65, -0.22 * lift, lift * 0.35);
    } else if (giantRelease > 0.01) {
      // Follow-through heave forward!
      const heave = Math.sin(giantRelease * Math.PI);
      leftArm.rotation.set(-1.35 + heave * 0.65, 0.18, -0.15);
      rightArm.rotation.set(-1.35 + heave * 0.65, -0.18, 0.15);
    } else {
      leftArm.rotation.set(
        -0.38 + idleSwingL - throwL * 1.45 - hitRecoil * 0.85,
        0.18,
        -0.24 - Math.abs(idleSwingL) * 0.35 - hitRecoil * 0.35,
      );
      rightArm.rotation.set(
        -0.38 + idleSwingR - throwR * 1.45 - hitRecoil * 0.85,
        -0.18,
        0.24 + Math.abs(idleSwingR) * 0.35 + hitRecoil * 0.35,
      );
    }

    // Reveal progressive cream splats on the Giant Clown's face & suit as pies hit!
    for (let i = 0; i < splatGroups.length; i++) {
      splatGroups[i].visible = piesHit > i;
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
  };

  return {
    root,
    bodyGroup,
    headGroup,
    leftArm,
    rightArm,
    overheadLocalPos,
    update,
    dispose,
  };
}
