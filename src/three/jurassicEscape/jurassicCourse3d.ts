import * as THREE from 'three';
import { createCartoonMaterial, freezeStaticHierarchy } from '../../utils/tvPerformance';

export type JurassicLevel = 1 | 2 | 3;
export type JurassicTheme = 'classic' | 'jungle-temple';

export const JURASSIC_LANE_X = [-2.5, 0, 2.5] as const;

export interface JurassicLevelMeta {
  level: JurassicLevel;
  title: string;
  subtitle: string;
  baseSpeed: number;
  boostSpeed: number;
  dinoBaseSpeed: number;
  finishZ: number;
}

export const JURASSIC_LEVELS: Record<JurassicLevel, JurassicLevelMeta> = {
  1: {
    level: 1,
    title: 'Nivel 1 · Puente de la Selva',
    subtitle: 'Puentes de madera sobre el río jurásico: salta troncos, agáchate bajo lianas y escapa del T-Rex.',
    baseSpeed: 6.4,
    boostSpeed: 11.0,
    dinoBaseSpeed: 6.05,
    finishZ: -200,
  },
  2: {
    level: 2,
    title: 'Nivel 2 · Ruinas Mayas',
    subtitle: 'Saltos entre ruinas antiguas, tótems bloqueando carriles y un T-Rex más veloz.',
    baseSpeed: 7.6,
    boostSpeed: 12.8,
    dinoBaseSpeed: 7.35,
    finishZ: -245,
  },
  3: {
    level: 3,
    title: 'Nivel 3 · Cráter del Volcán',
    subtitle: '¡Fuga extrema junto al volcán! Tramos rápidos, dobles obstáculos y el T-Rex pisándote los talones.',
    baseSpeed: 8.8,
    boostSpeed: 14.6,
    dinoBaseSpeed: 8.65,
    finishZ: -285,
  },
};

export interface JurassicPlatform {
  zStart: number;
  zEnd: number;
  xMin: number;
  xMax: number;
  topY: number;
}

export interface JurassicBoostPad {
  x: number;
  z: number;
  radius: number;
  mesh: THREE.Group;
}

export interface JurassicSpringPad {
  x: number;
  z: number;
  radius: number;
  capMesh: THREE.Mesh;
  pressTimer: number;
}

export interface JurassicHazard {
  id: string;
  kind: 'jump-hurdle' | 'duck-gate' | 'lane-blocker';
  z: number;
  y: number;
  lanes: number[];
  halfDepth: number;
  mesh: THREE.Group;
  spinnerMesh?: THREE.Mesh;
}

export interface JurassicAmberEgg {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  collectedByP1: boolean;
  collectedByP2: boolean;
}

export interface JurassicWorld {
  level: JurassicLevel;
  levelConfig: JurassicLevelMeta;
  group: THREE.Group;
  platforms: JurassicPlatform[];
  boostPads: JurassicBoostPad[];
  springPads: JurassicSpringPad[];
  hazards: JurassicHazard[];
  checkpoints: Array<{ z: number; y: number }>;
  eggs: JurassicAmberEgg[];
  finishIdol: THREE.Mesh;
  finishZ: number;
  dispose: () => void;
}

function makeWoodPlankTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#92400e';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? '#a16207' : '#854d0e';
      ctx.fillRect(0, y + 2, 256, 28);
      ctx.fillStyle = '#451a03';
      ctx.fillRect(0, y, 256, 3);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.12)';
      ctx.fillRect(0, y + 6, 256, 4);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  return tex;
}

function makeStoneTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const bx = col * 64 + (row % 2 === 0 ? 0 : 32);
        const by = row * 64;
        ctx.fillStyle = (row + col) % 2 === 0 ? '#78716c' : '#57534e';
        ctx.fillRect((bx % 256) + 2, by + 2, 60, 60);
      }
    }
    // Moss accents
    ctx.fillStyle = 'rgba(101, 163, 13, 0.35)';
    ctx.fillRect(10, 10, 44, 18);
    ctx.fillRect(150, 130, 52, 22);
    ctx.fillRect(60, 200, 40, 16);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  return tex;
}

function makeDollarCoinTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.65, '#facc15');
    grad.addColorStop(1, '#ca8a04');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(64, 64, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 74px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 64, 67);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildJurassicCourseWorld(
  level: JurassicLevel = 1,
  theme: JurassicTheme = 'classic',
): JurassicWorld {
  const isJungleTemple = theme === 'jungle-temple';
  const levelConfig = JURASSIC_LEVELS[level];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const woodTex = makeWoodPlankTex();
  const stoneTex = makeStoneTex();
  const dollarCoinTex = isJungleTemple ? makeDollarCoinTex() : null;
  texs.push(woodTex, stoneTex);
  if (dollarCoinTex) texs.push(dollarCoinTex);

  const woodMat = trackMat(createCartoonMaterial({ map: woodTex, roughness: 0.74, metalness: 0.04 }));
  const ropeMat = trackMat(
    createCartoonMaterial({ color: isJungleTemple ? 0xe7cfa0 : 0xfde047, roughness: 0.85 }),
  );
  const stoneMat = trackMat(createCartoonMaterial({ map: stoneTex, roughness: 0.8, metalness: 0.05 }));
  const mossTopMat = trackMat(createCartoonMaterial({ color: 0x65a30d, roughness: 0.76 }));
  const jungleFloorMat = trackMat(createCartoonMaterial({ color: 0x166534, roughness: 0.92 }));
  const riverMat = trackMat(
    createCartoonMaterial({
      color: isJungleTemple ? 0x06b6d4 : level === 3 ? 0xf97316 : 0x0ea5e9,
      emissive: isJungleTemple ? 0x0891b2 : level === 3 ? 0xdc2626 : 0x0284c7,
      emissiveIntensity: isJungleTemple ? 0.24 : level === 3 ? 0.55 : 0.18,
      roughness: 0.22,
      metalness: 0.1,
    }),
  );
  const cliffMat = trackMat(
    createCartoonMaterial({ color: isJungleTemple ? 0x78716c : 0x44403c, roughness: 0.88 }),
  );
  const logMat = trackMat(createCartoonMaterial({ color: 0x78350f, roughness: 0.85 }));
  const vineMat = trackMat(createCartoonMaterial({ color: 0x22c55e, roughness: 0.58 }));
  const totemMat = trackMat(createCartoonMaterial({ color: 0xa8a29e, roughness: 0.72 }));
  const runeGlowMat = trackMat(
    createCartoonMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );
  const waterfallMat = trackMat(
    createCartoonMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    }),
  );
  const mushroomCapMat = trackMat(createCartoonMaterial({ color: 0xef4444, roughness: 0.42 }));
  const mushroomStemMat = trackMat(createCartoonMaterial({ color: 0xfef3c7, roughness: 0.65 }));
  const boostMat = trackMat(
    createCartoonMaterial({
      color: 0xf59e0b,
      emissive: 0xf97316,
      emissiveIntensity: 0.55,
      roughness: 0.28,
    }),
  );
  const amberEggMat = trackMat(
    createCartoonMaterial({
      color: 0xfde047,
      emissive: 0xd97706,
      emissiveIntensity: 0.38,
      metalness: 0.35,
      roughness: 0.2,
    }),
  );
  const goldCoinFaceMat = dollarCoinTex
    ? trackMat(
        createCartoonMaterial({
          map: dollarCoinTex,
          emissive: 0xca8a04,
          emissiveIntensity: 0.22,
          metalness: 0.45,
          roughness: 0.2,
        }),
      )
    : amberEggMat;

  const group = new THREE.Group();
  const platforms: JurassicPlatform[] = [];
  const boostPads: JurassicBoostPad[] = [];
  const springPads: JurassicSpringPad[] = [];
  const hazards: JurassicHazard[] = [];
  const checkpoints: Array<{ z: number; y: number }> = [];
  const eggs: JurassicAmberEgg[] = [];

  const courseLen = Math.abs(levelConfig.finishZ) + 45;

  // 1. Extended Outdoor Valley Floor, River/Lava Channel & Canyon Cliffs (never boxed in!)
  const valleyGeo = trackGeo(new THREE.PlaneGeometry(180, courseLen + 120));
  valleyGeo.rotateX(-Math.PI / 2);
  const valley = new THREE.Mesh(valleyGeo, jungleFloorMat);
  valley.position.set(0, -5.8, -courseLen * 0.42);
  valley.receiveShadow = true;
  freezeStaticHierarchy(valley);
  group.add(valley);

  const riverGeo = trackGeo(new THREE.PlaneGeometry(24, courseLen + 110));
  riverGeo.rotateX(-Math.PI / 2);
  const river = new THREE.Mesh(riverGeo, riverMat);
  river.position.set(0, -5.65, -courseLen * 0.42);
  freezeStaticHierarchy(river);
  group.add(river);

  // Outer canyon cliffs + distant volcanos
  const cliffGeo = trackGeo(new THREE.ConeGeometry(11, 22, 7));
  for (let cz = 15; cz >= levelConfig.finishZ - 55; cz -= 24) {
    for (const side of [-1, 1]) {
      const cliff = new THREE.Mesh(cliffGeo, cliffMat);
      cliff.position.set(side * (28 + Math.abs(Math.sin(cz * 0.13)) * 10), 4.2, cz);
      cliff.scale.set(1.2, 0.85 + Math.abs(Math.cos(cz * 0.2)) * 0.65, 1.35);
      freezeStaticHierarchy(cliff);
      group.add(cliff);
    }
  }

  // Smoking Volcanoes (classic) or Stepped Mayan Pyramids + Cascading Waterfalls (jungle-temple)
  if (isJungleTemple) {
    const step1Geo = trackGeo(new THREE.BoxGeometry(12, 5.2, 12));
    const step2Geo = trackGeo(new THREE.BoxGeometry(8.5, 4.4, 8.5));
    const step3Geo = trackGeo(new THREE.BoxGeometry(5.2, 3.6, 5.2));
    const shrineTopGeo = trackGeo(new THREE.BoxGeometry(3.2, 2.4, 3.2));
    const fallGeo = trackGeo(new THREE.PlaneGeometry(5.2, 14.5));
    const foamGeo = trackGeo(new THREE.SphereGeometry(2.0, 10, 8));

    for (let tz = -18; tz >= levelConfig.finishZ - 55; tz -= 38) {
      const side = Math.abs(Math.round(tz / 38)) % 2 === 0 ? -1 : 1;
      const px = side * 21.5;

      const s1 = new THREE.Mesh(step1Geo, stoneMat);
      s1.position.set(px, 0.5, tz);
      const s2 = new THREE.Mesh(step2Geo, stoneMat);
      s2.position.set(px, 5.0, tz);
      const s3 = new THREE.Mesh(step3Geo, stoneMat);
      s3.position.set(px, 8.8, tz);
      const st = new THREE.Mesh(shrineTopGeo, cliffMat);
      st.position.set(px, 11.6, tz);
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.7, 3.6)), mossTopMat);
      cap.position.set(px, 13.0, tz);

      // Waterfall beside temple
      const wfX = -side * 16.5;
      const wf = new THREE.Mesh(fallGeo, waterfallMat);
      wf.position.set(wfX, 1.2, tz - 8);
      wf.rotation.y = side * (Math.PI * 0.36);

      const foam = new THREE.Mesh(foamGeo, waterfallMat);
      foam.scale.set(1.4, 0.5, 1.4);
      foam.position.set(wfX, -5.2, tz - 8);

      freezeStaticHierarchy(s1);
      freezeStaticHierarchy(s2);
      freezeStaticHierarchy(s3);
      freezeStaticHierarchy(st);
      freezeStaticHierarchy(cap);
      freezeStaticHierarchy(wf);
      freezeStaticHierarchy(foam);
      group.add(s1, s2, s3, st, cap, wf, foam);
    }
  } else {
    const volcanoGeo = trackGeo(new THREE.ConeGeometry(22, 34, 10));
    const craterGlowGeo = trackGeo(new THREE.CylinderGeometry(4.5, 5.5, 1.2, 12));
    const volcanoCoords: Array<[number, number]> = [
      [-42, levelConfig.finishZ - 48],
      [45, levelConfig.finishZ - 65],
      [0, levelConfig.finishZ - 95],
    ];
    for (const [vx, vz] of volcanoCoords) {
      const volc = new THREE.Mesh(volcanoGeo, cliffMat);
      volc.position.set(vx, 10, vz);
      const crater = new THREE.Mesh(craterGlowGeo, runeGlowMat);
      crater.position.set(vx, 26.8, vz);
      freezeStaticHierarchy(volc);
      freezeStaticHierarchy(crater);
      group.add(volc, crater);
    }
  }

  // 2. Instanced Jungle Palm Trees & Ferns flanking the gorge
  const palmTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.44, 6.2, 7));
  const palmCrownGeo = trackGeo(new THREE.DodecahedronGeometry(2.3, 1));
  const fernGeo = trackGeo(new THREE.ConeGeometry(1.55, 2.2, 6));
  const trunkInstMat = trackMat(createCartoonMaterial({ color: 0x78350f, roughness: 0.88 }));
  const leafInstMat = trackMat(createCartoonMaterial({ roughness: 0.66 }));

  const treeCount = 68;
  const trunkInst = new THREE.InstancedMesh(palmTrunkGeo, trunkInstMat, treeCount);
  const crownInst = new THREE.InstancedMesh(palmCrownGeo, leafInstMat, treeCount);
  const fernInst = new THREE.InstancedMesh(fernGeo, leafInstMat, treeCount);
  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();
  const palmTints = [0x22c55e, 0x16a34a, 0x4ade80, 0x65a30d];

  for (let i = 0; i < treeCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = 12 - Math.floor(i / 2) * (courseLen / (treeCount / 2));
    const x = side * (9.5 + ((i * 37) % 10) * 1.15);
    const s = 0.85 + ((i * 19) % 11) * 0.03;

    dummy.position.set(x, -2.5, z);
    dummy.rotation.set(0, (i * 1.1) % Math.PI, side * -0.08);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x - side * 0.25, 0.9 * s, z);
    dummy.scale.set(s * 1.15, s * 0.72, s * 1.15);
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(side * (6.8 + ((i * 23) % 7) * 0.8), -4.6, z + 1.5);
    dummy.rotation.set(0, i * 0.7, 0);
    dummy.scale.setScalar(0.85 + ((i * 13) % 8) * 0.05);
    dummy.updateMatrix();
    fernInst.setMatrixAt(i, dummy.matrix);

    tintColor.setHex(palmTints[i % palmTints.length]);
    crownInst.setColorAt(i, tintColor);
    fernInst.setColorAt(i, tintColor);
  }
  trunkInst.computeBoundingSphere();
  crownInst.computeBoundingSphere();
  fernInst.computeBoundingSphere();
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
  group.add(trunkInst, crownInst, fernInst);

  // 3. Build Track Segments (Wooden Rope Bridges + Mayan Stone Causeways + Gaps)
  const addTrackSegment = (
    zStart: number,
    zEnd: number,
    topY: number,
    style: 'bridge' | 'stone',
    width = 9.0,
  ) => {
    const len = Math.abs(zStart - zEnd);
    const centerZ = (zStart + zEnd) * 0.5;

    const deckGeo = trackGeo(new THREE.BoxGeometry(width, 0.7, len));
    const deck = new THREE.Mesh(deckGeo, style === 'bridge' ? woodMat : stoneMat);
    deck.position.set(0, topY - 0.35, centerZ);
    deck.receiveShadow = true;
    freezeStaticHierarchy(deck);
    group.add(deck);

    if (style === 'bridge') {
      // Wooden bridge side posts & rope rails
      const postGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 1.35, 8));
      const railGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.1, len));
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, ropeMat);
        rail.position.set(side * (width * 0.5 - 0.22), topY + 0.78, centerZ);
        freezeStaticHierarchy(rail);
        group.add(rail);

        for (let pz = zStart - 2; pz >= zEnd + 1; pz -= 5.5) {
          const post = new THREE.Mesh(postGeo, logMat);
          post.position.set(side * (width * 0.5 - 0.22), topY + 0.55, pz);
          freezeStaticHierarchy(post);
          group.add(post);
        }
      }
    } else {
      // Mossy Mayan side curbs
      const curbGeo = trackGeo(new THREE.BoxGeometry(0.55, 0.42, len));
      for (const side of [-1, 1]) {
        const curb = new THREE.Mesh(curbGeo, mossTopMat);
        curb.position.set(side * (width * 0.5 - 0.28), topY + 0.2, centerZ);
        freezeStaticHierarchy(curb);
        group.add(curb);
      }
    }

    // Subtle stone lane dashes
    const dashGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.03, 1.4));
    for (let dz = zStart - 2; dz > zEnd + 2; dz -= 4.2) {
      for (const lx of [-1.25, 1.25]) {
        const dash = new THREE.Mesh(dashGeo, runeGlowMat);
        dash.position.set(lx, topY + 0.02, dz);
        freezeStaticHierarchy(dash);
        group.add(dash);
      }
    }

    platforms.push({
      zStart,
      zEnd,
      xMin: -width * 0.5,
      xMax: width * 0.5,
      topY,
    });
  };

  if (isJungleTemple) {
    // Continuous sunlit wooden rope suspension bridge feel matching the artwork
    if (level === 1) {
      addTrackSegment(14, levelConfig.finishZ - 18, 0, 'bridge');
    } else if (level === 2) {
      addTrackSegment(14, -95, 0, 'bridge');
      addTrackSegment(-99.5, -172, 0.25, 'bridge');
      addTrackSegment(-176.5, levelConfig.finishZ - 18, 0, 'bridge');
    } else {
      addTrackSegment(14, -78, 0, 'bridge');
      addTrackSegment(-82.5, -155, 0.35, 'bridge');
      addTrackSegment(-159.5, -225, 0.1, 'bridge');
      addTrackSegment(-229.5, levelConfig.finishZ - 18, 0.3, 'bridge');
    }
  } else if (level === 1) {
    // Continuous safe chase intro + bridge / stone alternation
    addTrackSegment(14, -75, 0, 'bridge');
    addTrackSegment(-75, -140, 0, 'stone');
    addTrackSegment(-140, levelConfig.finishZ - 18, 0, 'bridge');
  } else if (level === 2) {
    addTrackSegment(14, -68, 0, 'bridge');
    addTrackSegment(-72.5, -135, 0.35, 'stone');
    addTrackSegment(-139.5, -200, 0, 'bridge');
    addTrackSegment(-204.5, levelConfig.finishZ - 18, 0.25, 'stone');
  } else {
    addTrackSegment(14, -62, 0, 'stone');
    addTrackSegment(-66.5, -125, 0.45, 'bridge');
    addTrackSegment(-129.5, -190, 0.1, 'stone');
    addTrackSegment(-194.5, -242, 0.55, 'bridge');
    addTrackSegment(-246.5, levelConfig.finishZ - 18, 0.2, 'stone');
  }

  const getGroundY = (z: number): number => {
    for (const p of platforms) {
      if (z <= p.zStart && z >= p.zEnd) return p.topY;
    }
    return 0;
  };

  // Helper: Spawn Amber Egg (classic) or Golden $ Coin (jungle-temple)
  const eggGeo = trackGeo(new THREE.SphereGeometry(0.42, 12, 10));
  eggGeo.scale(0.85, 1.18, 0.85);
  const coinGeo = trackGeo(new THREE.CylinderGeometry(0.5, 0.5, 0.14, 18));
  coinGeo.rotateX(Math.PI / 2);

  const addEgg = (lane: number, z: number, heightOffset = 1.05) => {
    const g = new THREE.Group();
    const m = isJungleTemple
      ? new THREE.Mesh(coinGeo, goldCoinFaceMat)
      : new THREE.Mesh(eggGeo, amberEggMat);
    m.castShadow = true;
    g.add(m);
    const y = getGroundY(z) + heightOffset;
    const x = JURASSIC_LANE_X[lane];
    g.position.set(x, y, z);
    group.add(g);
    eggs.push({ mesh: g, x, y, z, collectedByP1: false, collectedByP2: false });
  };

  // Helper: Fallen Jungle Log (with green leafy vine wrap in jungle-temple)
  const logHurdleGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.46, 8.2, 10));
  logHurdleGeo.rotateZ(Math.PI / 2);
  const vineWrapGeo = trackGeo(new THREE.TorusGeometry(0.47, 0.085, 6, 12));
  vineWrapGeo.rotateY(Math.PI / 2);
  const addJumpLog = (id: string, z: number) => {
    const y = getGroundY(z);
    const hg = new THREE.Group();
    const log = new THREE.Mesh(logHurdleGeo, logMat);
    log.position.set(0, y + 0.42, z);
    log.castShadow = true;
    hg.add(log);
    // Decorative mossy leaf tufts on ends + vine coils
    const leafGeo = trackGeo(new THREE.SphereGeometry(0.36, 8, 8));
    for (const sx of [-3.6, 3.6]) {
      const tuft = new THREE.Mesh(leafGeo, vineMat);
      tuft.position.set(sx, y + 0.72, z);
      hg.add(tuft);
    }
    if (isJungleTemple) {
      for (const vx of [-2.0, 0, 2.0]) {
        const vw = new THREE.Mesh(vineWrapGeo, vineMat);
        vw.position.set(vx, y + 0.42, z);
        hg.add(vw);
      }
    }
    group.add(hg);
    hazards.push({
      id,
      kind: 'jump-hurdle',
      z,
      y,
      lanes: [0, 1, 2],
      halfDepth: 0.7,
      mesh: hg,
    });
    addEgg(1, z, 2.35);
  };

  // Helper: Mayan Vine Arch (Duck Gate)
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.7, 3.3, 0.7));
  const lintelGeo = trackGeo(new THREE.BoxGeometry(8.8, 0.95, 0.85));
  const addDuckVineGate = (id: string, z: number) => {
    const y = getGroundY(z);
    const dg = new THREE.Group();
    for (const sx of [-4.1, 4.1]) {
      const p = new THREE.Mesh(pillarGeo, totemMat);
      p.position.set(sx, y + 1.65, z);
      p.castShadow = true;
      dg.add(p);
    }
    const lintel = new THREE.Mesh(lintelGeo, stoneMat);
    lintel.position.set(0, y + 2.35, z);
    lintel.castShadow = true;
    dg.add(lintel);

    const vineStripGeo = trackGeo(new THREE.BoxGeometry(8.0, 0.55, 0.9));
    const vines = new THREE.Mesh(vineStripGeo, vineMat);
    vines.position.set(0, y + 1.82, z);
    dg.add(vines);

    group.add(dg);
    hazards.push({
      id,
      kind: 'duck-gate',
      z,
      y,
      lanes: [0, 1, 2],
      halfDepth: 0.75,
      mesh: dg,
    });
    addEgg(1, z, 0.7);
  };

  // Helper: Rolling Boulder / Carved Totem Pillar (Lane Blocker)
  const totemBlockGeo = trackGeo(new THREE.BoxGeometry(1.9, 2.75, 1.35));
  const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(1.18, 1));
  const addLaneBlocker = (id: string, z: number, blockedLanes: number[], useBoulder: boolean) => {
    const y = getGroundY(z);
    const bg = new THREE.Group();
    let spinner: THREE.Mesh | undefined;
    for (const lane of blockedLanes) {
      const x = JURASSIC_LANE_X[lane];
      if (useBoulder) {
        const b = new THREE.Mesh(boulderGeo, stoneMat);
        b.position.set(x, y + 1.15, z);
        b.castShadow = true;
        bg.add(b);
        spinner = b;
      } else {
        const t = new THREE.Mesh(totemBlockGeo, totemMat);
        t.position.set(x, y + 1.38, z);
        t.castShadow = true;
        bg.add(t);
        const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.05, 0.35, 1.5)), runeGlowMat);
        cap.position.set(x, y + 2.75, z);
        bg.add(cap);
      }
    }
    group.add(bg);
    hazards.push({
      id,
      kind: 'lane-blocker',
      z,
      y,
      lanes: blockedLanes,
      halfDepth: 0.9,
      mesh: bg,
      spinnerMesh: spinner,
    });
    const openLane = [0, 1, 2].find((l) => !blockedLanes.includes(l));
    if (openLane !== undefined) {
      addEgg(openLane, z, 1.1);
    }
  };

  // Helper: Amber Turbo Pad
  const padBaseGeo = trackGeo(new THREE.BoxGeometry(1.8, 0.1, 2.8));
  const addBoostPad = (lane: number, z: number) => {
    const y = getGroundY(z);
    const x = JURASSIC_LANE_X[lane];
    const g = new THREE.Group();
    const m = new THREE.Mesh(padBaseGeo, boostMat);
    m.position.set(x, y + 0.06, z);
    g.add(m);
    group.add(g);
    boostPads.push({ x, z, radius: 1.3, mesh: g });
  };

  // Helper: Jungle Mushroom Spring
  const stemGeo = trackGeo(new THREE.CylinderGeometry(0.45, 0.55, 0.45, 10));
  const capGeo = trackGeo(new THREE.SphereGeometry(0.95, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const addSpringPad = (lane: number, z: number) => {
    const y = getGroundY(z);
    const x = JURASSIC_LANE_X[lane];
    const stem = new THREE.Mesh(stemGeo, mushroomStemMat);
    stem.position.set(x, y + 0.22, z);
    const cap = new THREE.Mesh(capGeo, mushroomCapMat);
    cap.position.set(x, y + 0.42, z);
    cap.castShadow = true;
    group.add(stem, cap);
    springPads.push({ x, z, radius: 1.25, capMesh: cap, pressTimer: 0 });
  };

  // Populate Jungle Course Hazards & Collectibles
  const stepZ = level === 1 ? 16 : level === 2 ? 14 : 12.5;
  let idx = 0;
  for (let z = -22; z >= levelConfig.finishZ + 18; z -= stepZ) {
    // Skip gaps in levels 2 & 3
    const onSolid = platforms.some((p) => z <= p.zStart - 2 && z >= p.zEnd + 2);
    if (!onSolid) {
      addSpringPad(1, z + 3.2);
      continue;
    }

    const pattern = idx % 5;
    if (pattern === 0) {
      addJumpLog(`log-${idx}`, z);
    } else if (pattern === 1) {
      addLaneBlocker(`blk-${idx}`, z, [idx % 3], idx % 2 === 0);
    } else if (pattern === 2) {
      addDuckVineGate(`vine-${idx}`, z);
    } else if (pattern === 3) {
      const blocked = level === 3 ? [idx % 3, (idx + 1) % 3] : [(idx + 1) % 3];
      addLaneBlocker(`blk2-${idx}`, z, blocked, true);
    } else {
      addJumpLog(`log2-${idx}`, z);
      addBoostPad((idx + 1) % 3, z - 5);
    }

    if (idx % 2 === 0) {
      addEgg((idx + 2) % 3, z - stepZ * 0.45, 1.05);
    }
    if (idx % 4 === 2) {
      checkpoints.push({ z, y: getGroundY(z) });
    }
    idx++;
  }

  // Starting Boost Strip
  addBoostPad(1, -12);

  // 4. Finish Sanctuary Archway ("Templo Seguro")
  const finishY = getGroundY(levelConfig.finishZ);
  const archGroup = new THREE.Group();
  const archPillarGeo = trackGeo(new THREE.BoxGeometry(1.4, 6.4, 1.4));
  for (const sx of [-4.8, 4.8]) {
    const ap = new THREE.Mesh(archPillarGeo, stoneMat);
    ap.position.set(sx, finishY + 3.2, levelConfig.finishZ);
    ap.castShadow = true;
    archGroup.add(ap);
  }
  const archTopGeo = trackGeo(new THREE.BoxGeometry(11.6, 1.4, 1.8));
  const archTop = new THREE.Mesh(archTopGeo, stoneMat);
  archTop.position.set(0, finishY + 6.5, levelConfig.finishZ);
  archGroup.add(archTop);

  const idolGeo = trackGeo(new THREE.OctahedronGeometry(1.15, 0));
  const finishIdol = new THREE.Mesh(idolGeo, amberEggMat);
  finishIdol.position.set(0, finishY + 8.4, levelConfig.finishZ);
  archGroup.add(finishIdol);

  freezeStaticHierarchy(archGroup);
  group.add(archGroup);

  return {
    level,
    levelConfig,
    group,
    platforms,
    boostPads,
    springPads,
    hazards,
    checkpoints,
    eggs,
    finishIdol,
    finishZ: levelConfig.finishZ,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
