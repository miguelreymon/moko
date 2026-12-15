import * as THREE from 'three';
import { createCartoonMaterial, freezeStaticHierarchy } from '../../utils/tvPerformance';
import type { Character3DRig } from '../speedRun/characters3d';
import type { SpeedRunMaterials } from '../speedRun/materials';

export const ORCHARD_LANE_X = [-3.1, 0, 3.1] as const;

export type FruitKind3D = 'apple' | 'orange' | 'banana' | 'golden' | 'pinecone';

export interface OrchardWorld3D {
  group: THREE.Group;
  laneRings: THREE.Mesh[];
  clouds: THREE.Group[];
  createFruitMesh: (kind: FruitKind3D) => THREE.Group;
  createTargetRingMesh: (kind: FruitKind3D) => THREE.Mesh;
  dispose: () => void;
}

function createStarShape(outerR: number, innerR: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export function attachBasketToCharacter(
  rig: Character3DRig,
  mats: SpeedRunMaterials,
): () => void {
  const basketGeos: THREE.BufferGeometry[] = [];
  const basketMats: THREE.Material[] = [];

  const bodyGeo = new THREE.CylinderGeometry(0.46, 0.32, 0.44, 16);
  const rimGeo = new THREE.TorusGeometry(0.46, 0.065, 10, 20);
  rimGeo.rotateX(Math.PI / 2);
  basketGeos.push(bodyGeo, rimGeo);

  const basketMat = createCartoonMaterial({
    color: 0xd97706,
    roughness: 0.72,
    metalness: 0.04,
  });
  const rimMat = createCartoonMaterial({
    color: 0xf59e0b,
    roughness: 0.48,
    metalness: 0.08,
  });
  basketMats.push(basketMat, rimMat);

  const basket = new THREE.Group();
  basket.position.set(0, -0.34, 0.76);

  const body = new THREE.Mesh(bodyGeo, basketMat);
  body.castShadow = true;
  basket.add(body);

  const rim = new THREE.Mesh(rimGeo, rimMat);
  rim.position.y = 0.21;
  rim.castShadow = true;
  basket.add(rim);

  const stripe = new THREE.Mesh(rimGeo, mats.obstacleTrim);
  stripe.position.y = -0.02;
  stripe.scale.setScalar(0.86);
  basket.add(stripe);

  rig.bodyGroup.add(basket);

  return () => {
    basketGeos.forEach((g) => g.dispose());
    basketMats.forEach((m) => m.dispose());
  };
}

export function buildOrchardWorld3D(mats: SpeedRunMaterials): OrchardWorld3D {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const group = new THREE.Group();
  const laneRings: THREE.Mesh[] = [];
  const clouds: THREE.Group[] = [];

  // Main Meadow Island (matching Speed Run 3D terracotta + grass aesthetic)
  const cliffGeo = trackGeo(new THREE.BoxGeometry(11.2, 3.6, 7.2));
  const cliff = new THREE.Mesh(cliffGeo, mats.terracotta);
  cliff.position.set(0, -2.15, 0);
  cliff.receiveShadow = true;
  cliff.castShadow = true;
  group.add(cliff);
  freezeStaticHierarchy(cliff);

  const grassGeo = trackGeo(new THREE.BoxGeometry(11.8, 0.52, 7.8));
  const grass = new THREE.Mesh(grassGeo, mats.grassTop);
  grass.position.set(0, -0.26, 0);
  grass.receiveShadow = true;
  grass.castShadow = true;
  group.add(grass);
  freezeStaticHierarchy(grass);

  // Glowing Lane Target Pads (Left / Center / Right)
  const lanePadGeo = trackGeo(new THREE.RingGeometry(0.75, 1.02, 28));
  lanePadGeo.rotateX(-Math.PI / 2);
  const lanePadMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
    }),
  );

  for (const lx of ORCHARD_LANE_X) {
    const ring = new THREE.Mesh(lanePadGeo, lanePadMat);
    ring.position.set(lx, 0.02, 0.25);
    group.add(ring);
    freezeStaticHierarchy(ring);
    laneRings.push(ring);
  }

  // Stylized Fruit Trees around the meadow perimeter
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.44, 2.8, 10));
  const canopyGeo = trackGeo(new THREE.SphereGeometry(1.45, 14, 12));
  const miniFruitGeo = trackGeo(new THREE.SphereGeometry(0.24, 10, 8));
  const appleMat = trackMat(
    createCartoonMaterial({ color: 0xef4444, roughness: 0.28, metalness: 0.05 }),
  );
  const orangeMat = trackMat(
    createCartoonMaterial({ color: 0xf97316, roughness: 0.34, metalness: 0.05 }),
  );
  const bananaMat = trackMat(
    createCartoonMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.05 }),
  );
  const hazardDarkMat = trackMat(
    createCartoonMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.2 }),
  );
  const hazardSpikeMat = trackMat(
    createCartoonMaterial({
      color: 0xef4444,
      emissive: 0x991b1b,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    }),
  );
  const leafBrightMat = trackMat(
    createCartoonMaterial({ color: 0x22c55e, roughness: 0.5 }),
  );

  const treeCoords: Array<[number, number, number]> = [
    [-4.8, -2.5, 1.05],
    [4.9, -2.4, 1.1],
    [-2.0, -3.1, 0.92],
    [2.1, -3.0, 0.95],
  ];

  for (const [tx, tz, sc] of treeCoords) {
    const tree = new THREE.Group();
    tree.position.set(tx, 0, tz);
    tree.scale.setScalar(sc);

    const trunk = new THREE.Mesh(trunkGeo, mats.treeTrunk);
    trunk.position.y = 1.4;
    trunk.castShadow = true;
    tree.add(trunk);

    for (const [cx, cy, cz, cs] of [
      [0, 3.3, 0, 1.05],
      [-0.85, 2.85, 0.25, 0.82],
      [0.85, 2.9, -0.2, 0.85],
    ]) {
      const bush = new THREE.Mesh(canopyGeo, mats.treeFoliage);
      bush.position.set(cx, cy, cz);
      bush.scale.setScalar(cs);
      bush.castShadow = true;
      tree.add(bush);
    }

    // Little decorative fruits in treetops
    for (const [fx, fy, fz, useOrange] of [
      [-0.7, 3.0, 1.1, false],
      [0.65, 3.35, 0.95, true],
      [0.05, 2.55, 1.22, false],
    ] as const) {
      const mf = new THREE.Mesh(miniFruitGeo, useOrange ? orangeMat : appleMat);
      mf.position.set(fx, fy, fz);
      tree.add(mf);
    }

    group.add(tree);
    freezeStaticHierarchy(tree);
  }

  // Distant Floating Island + Fairytale Castle (matching Speed Run 3D backdrop)
  const castleIsland = new THREE.Group();
  castleIsland.position.set(16, 4.2, -26);

  const islRockGeo = trackGeo(new THREE.ConeGeometry(6.5, 7.5, 7));
  islRockGeo.rotateX(Math.PI);
  const islRock = new THREE.Mesh(islRockGeo, mats.terracotta);
  islRock.position.y = -3.8;
  castleIsland.add(islRock);

  const islTopGeo = trackGeo(new THREE.CylinderGeometry(7, 6.6, 1.1, 12));
  const islTop = new THREE.Mesh(islTopGeo, mats.grassTop);
  islTop.position.y = 0.2;
  castleIsland.add(islTop);

  const keepGeo = trackGeo(new THREE.BoxGeometry(3.4, 3.0, 3.0));
  const keep = new THREE.Mesh(keepGeo, mats.castleWall);
  keep.position.set(0, 2.2, 0);
  castleIsland.add(keep);

  const turretGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.8, 4.2, 12));
  const roofGeo = trackGeo(new THREE.ConeGeometry(1.05, 2.0, 12));
  for (const [cx, cz, hOff] of [
    [-1.8, 1.0, 0],
    [1.8, 1.0, 0],
    [0, -0.4, 1.2],
  ]) {
    const tur = new THREE.Mesh(turretGeo, mats.castleWall);
    tur.position.set(cx, 2.7 + hOff * 0.5, cz);
    castleIsland.add(tur);
    const rf = new THREE.Mesh(roofGeo, mats.castleRoof);
    rf.position.set(cx, 5.7 + hOff * 0.5, cz);
    castleIsland.add(rf);
  }
  group.add(castleIsland);
  freezeStaticHierarchy(castleIsland);

  // Left Floating Island
  const leftIsland = new THREE.Group();
  leftIsland.position.set(-16, 2.8, -22);
  const leftRock = new THREE.Mesh(islRockGeo, mats.terracotta);
  leftRock.scale.setScalar(0.72);
  leftRock.position.y = -2.8;
  leftIsland.add(leftRock);
  const leftTop = new THREE.Mesh(islTopGeo, mats.grassTop);
  leftTop.scale.setScalar(0.72);
  leftIsland.add(leftTop);
  group.add(leftIsland);
  freezeStaticHierarchy(leftIsland);

  // Fluffy 3D Clouds
  const cloudPuffGeo = trackGeo(new THREE.SphereGeometry(2.4, 12, 10));
  const cloudPlacements: Array<[number, number, number]> = [
    [-11, 6.5, -16],
    [0, 8.2, -24],
    [11, 7.0, -14],
    [-17, 1.5, -8],
    [17, 2.0, -7],
  ];
  for (const [cx, cy, cz] of cloudPlacements) {
    const cg = new THREE.Group();
    cg.position.set(cx, cy, cz);
    cg.userData.baseY = cy;
    for (const [px, py, s] of [
      [0, 0, 1],
      [-1.9, -0.35, 0.78],
      [1.9, -0.25, 0.82],
    ]) {
      const m = new THREE.Mesh(cloudPuffGeo, mats.cloudWhite);
      m.position.set(px, py, 0);
      m.scale.setScalar(s);
      cg.add(m);
    }
    group.add(cg);
    freezeStaticHierarchy(cg, true);
    clouds.push(cg);
  }

  // Shared 3D Fruit Geometries
  const fruitSphereGeo = trackGeo(new THREE.SphereGeometry(0.48, 16, 14));
  const stemGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.24, 8));
  const leafGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 8));
  leafGeo.scale(1.6, 0.5, 0.85);
  const bananaGeo = trackGeo(new THREE.TorusGeometry(0.42, 0.14, 10, 16, Math.PI * 1.15));

  const starShape = createStarShape(0.62, 0.28);
  const goldenStarGeo = trackGeo(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelSize: 0.05,
      bevelThickness: 0.05,
    }),
  );
  goldenStarGeo.center();

  const hazardCoreGeo = trackGeo(new THREE.IcosahedronGeometry(0.42, 0));
  const hazardConeGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.34, 8));

  const targetDiscGeo = trackGeo(new THREE.RingGeometry(0.28, 0.56, 20));
  targetDiscGeo.rotateX(-Math.PI / 2);

  const ringGoodMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  const ringGoldMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  const ringHazardMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    }),
  );

  const createFruitMesh = (kind: FruitKind3D): THREE.Group => {
    const fg = new THREE.Group();

    if (kind === 'apple' || kind === 'orange') {
      const body = new THREE.Mesh(
        fruitSphereGeo,
        kind === 'apple' ? appleMat : orangeMat,
      );
      body.castShadow = true;
      fg.add(body);

      const stem = new THREE.Mesh(stemGeo, mats.treeTrunk);
      stem.position.y = 0.52;
      fg.add(stem);

      const leaf = new THREE.Mesh(leafGeo, leafBrightMat);
      leaf.position.set(0.18, 0.54, 0);
      leaf.rotation.z = -0.35;
      fg.add(leaf);
    } else if (kind === 'banana') {
      const ban = new THREE.Mesh(bananaGeo, bananaMat);
      ban.rotation.z = -0.6;
      ban.castShadow = true;
      fg.add(ban);
    } else if (kind === 'golden') {
      const star = new THREE.Mesh(goldenStarGeo, mats.goldCoin);
      star.castShadow = true;
      fg.add(star);
    } else {
      const core = new THREE.Mesh(hazardCoreGeo, hazardDarkMat);
      core.castShadow = true;
      fg.add(core);
      const dirs: Array<[number, number, number, number, number]> = [
        [0, 0.48, 0, 0, 0],
        [0, -0.48, 0, Math.PI, 0],
        [0.48, 0, 0, 0, -Math.PI / 2],
        [-0.48, 0, 0, 0, Math.PI / 2],
        [0, 0, 0.48, Math.PI / 2, 0],
        [0, 0, -0.48, -Math.PI / 2, 0],
      ];
      for (const [sx, sy, sz, rx, rz] of dirs) {
        const sp = new THREE.Mesh(hazardConeGeo, hazardSpikeMat);
        sp.position.set(sx, sy, sz);
        sp.rotation.set(rx, 0, rz);
        fg.add(sp);
      }
    }

    return fg;
  };

  const createTargetRingMesh = (kind: FruitKind3D): THREE.Mesh => {
    const mat =
      kind === 'pinecone'
        ? ringHazardMat
        : kind === 'golden'
          ? ringGoldMat
          : ringGoodMat;
    const mesh = new THREE.Mesh(targetDiscGeo, mat);
    mesh.position.y = 0.03;
    return mesh;
  };

  return {
    group,
    laneRings,
    clouds,
    createFruitMesh,
    createTargetRingMesh,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
