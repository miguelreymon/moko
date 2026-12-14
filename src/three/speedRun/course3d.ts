import * as THREE from 'three';
import type { SpeedRunMaterials } from './materials';

export const COURSE_LENGTH = 230;
export const LANE_X = [-2.5, 0, 2.5] as const;

export interface TrackPlatform {
  zStart: number; // closer to 0 (larger Z)
  zEnd: number;   // further down track (more negative Z)
  xMin: number;
  xMax: number;
  topY: number;
}

export interface BoostPadZone {
  x: number;
  z: number;
  radius: number;
  mesh: THREE.Group;
}

export interface SpringPadZone {
  x: number;
  z: number;
  radius: number;
  capMesh: THREE.Mesh;
  pressTimer: number;
}

export interface SweeperObstacle {
  pivot: THREE.Group;
  x: number;
  z: number;
  y: number;
  radius: number;
  speed: number;
  phase: number;
  type: 'low-bar' | 'high-bar';
}

export interface CollectibleCoin {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  collectedByP1: boolean;
  collectedByP2: boolean;
}

export interface SkyCourseWorld {
  group: THREE.Group;
  platforms: TrackPlatform[];
  boostPads: BoostPadZone[];
  springPads: SpringPadZone[];
  obstacles: SweeperObstacle[];
  coins: CollectibleCoin[];
  clouds: THREE.Group[];
  finishStar: THREE.Mesh;
  finishZ: number;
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

export function buildSkyCourseWorld(mats: SpeedRunMaterials): SkyCourseWorld {
  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const group = new THREE.Group();
  const platforms: TrackPlatform[] = [];
  const boostPads: BoostPadZone[] = [];
  const springPads: SpringPadZone[] = [];
  const obstacles: SweeperObstacle[] = [];
  const coins: CollectibleCoin[] = [];
  const clouds: THREE.Group[] = [];

  const addPlatformBlock = (cx: number, cz: number, w: number, d: number, topY = 0) => {
    const cliffH = 3.2;
    const grassH = 0.42;

    const cliffGeo = trackGeo(new THREE.BoxGeometry(w * 0.94, cliffH, d * 0.94));
    const cliff = new THREE.Mesh(cliffGeo, mats.terracotta);
    cliff.position.set(cx, topY - cliffH / 2 - grassH + 0.05, cz);
    cliff.receiveShadow = true;
    cliff.castShadow = true;
    group.add(cliff);

    const grassGeo = trackGeo(new THREE.BoxGeometry(w, grassH, d));
    const grass = new THREE.Mesh(grassGeo, mats.grassTop);
    grass.position.set(cx, topY - grassH / 2, cz);
    grass.receiveShadow = true;
    grass.castShadow = true;
    group.add(grass);

    platforms.push({
      zStart: cz + d / 2,
      zEnd: cz - d / 2,
      xMin: cx - w / 2,
      xMax: cx + w / 2,
      topY,
    });
  };

  // Starting meadow island
  addPlatformBlock(0, -10, 8.6, 26, 0);

  // Stepping islands + obstacle segments
  const segmentCenters = [
    { z: -31, w: 8.2, d: 12, y: 0 },
    { z: -47, w: 8.2, d: 14, y: 0.35 },
    { z: -65, w: 8.4, d: 16, y: 0.35 },
    { z: -85, w: 8.2, d: 18, y: 0.7 },
    { z: -107, w: 8.4, d: 18, y: 0.7 },
    { z: -129, w: 8.2, d: 20, y: 1.0 },
    { z: -153, w: 8.4, d: 20, y: 1.0 },
    { z: -178, w: 8.4, d: 22, y: 1.2 },
    { z: -204, w: 8.4, d: 22, y: 1.2 },
    { z: -228, w: 10.5, d: 20, y: 1.2 }, // Finish island
  ];

  for (const seg of segmentCenters) {
    addPlatformBlock(0, seg.z, seg.w, seg.d, seg.y);
  }

  // Reusable Boost Pad builder
  const padBaseGeo = trackGeo(new THREE.BoxGeometry(2.1, 0.14, 2.8));
  const chevronGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.08, 0.32));

  const addBoostPad = (x: number, z: number, topY: number) => {
    const pad = new THREE.Group();
    pad.position.set(x, topY + 0.04, z);
    const base = new THREE.Mesh(padBaseGeo, mats.boostPad);
    base.receiveShadow = true;
    pad.add(base);

    for (const zOff of [0.45, -0.45]) {
      const l = new THREE.Mesh(chevronGeo, mats.boostArrow);
      l.position.set(-0.34, 0.06, zOff);
      l.rotation.y = -0.55;
      pad.add(l);

      const r = new THREE.Mesh(chevronGeo, mats.boostArrow);
      r.position.set(0.34, 0.06, zOff);
      r.rotation.y = 0.55;
      pad.add(r);
    }

    group.add(pad);
    boostPads.push({ x, z, radius: 1.35, mesh: pad });
  };

  addBoostPad(0, -14, 0);
  addBoostPad(-2.2, -62, 0.35);
  addBoostPad(2.2, -104, 0.7);
  addBoostPad(0, -150, 1.0);
  addBoostPad(0, -198, 1.2);

  // Reusable Red Spring Bounce Pads
  const springBaseGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.05, 0.18, 16));
  const springCoilGeo = trackGeo(new THREE.TorusGeometry(0.55, 0.1, 8, 18));
  const springCapGeo = trackGeo(new THREE.BoxGeometry(1.7, 0.24, 1.7));

  const addSpringPad = (x: number, z: number, topY: number) => {
    const springGroup = new THREE.Group();
    springGroup.position.set(x, topY + 0.06, z);

    const base = new THREE.Mesh(springBaseGeo, mats.springMetal);
    springGroup.add(base);

    const coil = new THREE.Mesh(springCoilGeo, mats.springMetal);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.22;
    springGroup.add(coil);

    const cap = new THREE.Mesh(springCapGeo, mats.springRedCap);
    cap.position.y = 0.42;
    cap.castShadow = true;
    springGroup.add(cap);

    group.add(springGroup);
    springPads.push({ x, z, radius: 1.25, capMesh: cap, pressTimer: 0 });
  };

  addSpringPad(0, -35, 0);
  addSpringPad(2.2, -71, 0.35);
  addSpringPad(-2.2, -114, 0.7);
  addSpringPad(0, -161, 1.0);

  // Fall Guys Sweeper Bars / High Duck Bars
  const postGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 1.9, 12));
  const beamGeo = trackGeo(new THREE.CylinderGeometry(0.26, 0.26, 5.4, 14));
  const capRingGeo = trackGeo(new THREE.SphereGeometry(0.36, 12, 10));

  const addSweeper = (
    x: number,
    z: number,
    topY: number,
    type: 'low-bar' | 'high-bar',
    speed: number,
  ) => {
    const pivot = new THREE.Group();
    const barY = type === 'low-bar' ? topY + 0.55 : topY + 1.45;
    pivot.position.set(x, barY, z);

    const post = new THREE.Mesh(postGeo, mats.obstacleTrim);
    post.position.y = type === 'low-bar' ? 0.35 : -0.45;
    post.castShadow = true;
    pivot.add(post);

    const beam = new THREE.Mesh(beamGeo, mats.obstacleBeam);
    beam.rotation.z = Math.PI / 2;
    beam.castShadow = true;
    pivot.add(beam);

    for (const side of [-2.7, 2.7]) {
      const tip = new THREE.Mesh(capRingGeo, mats.obstacleTrim);
      tip.position.x = side;
      pivot.add(tip);
    }

    group.add(pivot);
    obstacles.push({
      pivot,
      x,
      z,
      y: barY,
      radius: 2.7,
      speed,
      phase: Math.random() * Math.PI * 2,
      type,
    });
  };

  addSweeper(0, -49, 0.35, 'low-bar', 1.6);
  addSweeper(0, -86, 0.7, 'high-bar', -1.8);
  addSweeper(0, -130, 1.0, 'low-bar', 2.1);
  addSweeper(0, -179, 1.2, 'high-bar', -2.0);
  addSweeper(0, -208, 1.2, 'low-bar', 2.3);

  // Collectible Spinning Golden Star Coins
  const coinRimGeo = trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 20));
  coinRimGeo.rotateX(Math.PI / 2);
  const starShape = createStarShape(0.32, 0.14);
  const coinStarGeo = trackGeo(
    new THREE.ExtrudeGeometry(starShape, {
      depth: 0.22,
      bevelEnabled: false,
    }),
  );
  coinStarGeo.center();

  const coinPositions: Array<[number, number, number]> = [
    [0, 1.1, -8],
    [-2.5, 1.1, -18],
    [2.5, 1.1, -18],
    [0, 1.1, -30],
    [0, 3.0, -39], // High after spring
    [-2.5, 1.45, -46],
    [2.5, 1.45, -46],
    [0, 1.45, -52],
    [-2.2, 1.45, -66],
    [2.2, 3.2, -75], // High after spring
    [-2.5, 1.8, -83],
    [2.5, 1.8, -83],
    [0, 1.8, -90],
    [2.2, 1.8, -108],
    [-2.2, 3.4, -118], // High after spring
    [0, 2.1, -126],
    [-2.5, 2.1, -134],
    [2.5, 2.1, -134],
    [0, 2.1, -155],
    [0, 3.8, -166], // High after spring
    [-2.5, 2.3, -175],
    [2.5, 2.3, -175],
    [0, 2.3, -184],
    [-2.5, 2.3, -202],
    [2.5, 2.3, -202],
    [0, 2.3, -216],
  ];

  for (const [x, y, z] of coinPositions) {
    const coin = new THREE.Group();
    coin.position.set(x, y, z);
    const rim = new THREE.Mesh(coinRimGeo, mats.goldCoin);
    rim.castShadow = true;
    coin.add(rim);
    const emblem = new THREE.Mesh(coinStarGeo, mats.obstacleTrim);
    coin.add(emblem);
    group.add(coin);
    coins.push({
      mesh: coin,
      x,
      y,
      z,
      collectedByP1: false,
      collectedByP2: false,
    });
  }

  // Finish Line Archway at z = -225
  const finishZ = -225;
  const finishGroup = new THREE.Group();
  finishGroup.position.set(0, 1.2, finishZ);

  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 14));
  for (const side of [-4.4, 4.4]) {
    const pole = new THREE.Mesh(poleGeo, mats.finishPole);
    pole.position.set(side, 2.6, 0);
    pole.castShadow = true;
    finishGroup.add(pole);
  }

  const bannerGeo = trackGeo(new THREE.BoxGeometry(8.8, 1.45, 0.25));
  const banner = new THREE.Mesh(bannerGeo, mats.finishChecker);
  banner.position.set(0, 4.4, 0);
  banner.castShadow = true;
  finishGroup.add(banner);

  const bigStarShape = createStarShape(1.05, 0.45);
  const bigStarGeo = trackGeo(
    new THREE.ExtrudeGeometry(bigStarShape, {
      depth: 0.35,
      bevelEnabled: true,
      bevelSize: 0.08,
      bevelThickness: 0.08,
    }),
  );
  bigStarGeo.center();
  const finishStar = new THREE.Mesh(bigStarGeo, mats.goldCoin);
  finishStar.position.set(0, 5.65, 0.15);
  finishGroup.add(finishStar);
  group.add(finishGroup);

  // Distant Floating Sky Island + Fairytale Castle (left & right backdrop)
  const makeDistantIsland = (ix: number, iy: number, iz: number, withCastle: boolean) => {
    const isl = new THREE.Group();
    isl.position.set(ix, iy, iz);

    const rockGeo = trackGeo(new THREE.ConeGeometry(7.5, 9, 7));
    rockGeo.rotateX(Math.PI);
    const rock = new THREE.Mesh(rockGeo, mats.terracotta);
    rock.position.y = -4.5;
    isl.add(rock);

    const topGeo = trackGeo(new THREE.CylinderGeometry(8, 7.6, 1.2, 12));
    const top = new THREE.Mesh(topGeo, mats.grassTop);
    top.position.y = 0.2;
    isl.add(top);

    // Cute Trees
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.35, 0.45, 2.4, 8));
    const leafGeo = trackGeo(new THREE.SphereGeometry(1.5, 10, 8));
    for (const [tx, tz] of [
      [-4.2, 1.5],
      [4.5, -1.8],
    ]) {
      const tr = new THREE.Mesh(trunkGeo, mats.treeTrunk);
      tr.position.set(tx, 1.8, tz);
      isl.add(tr);
      const lf = new THREE.Mesh(leafGeo, mats.treeFoliage);
      lf.position.set(tx, 3.6, tz);
      isl.add(lf);
    }

    if (withCastle) {
      const keepGeo = trackGeo(new THREE.BoxGeometry(3.8, 3.4, 3.4));
      const keep = new THREE.Mesh(keepGeo, mats.castleWall);
      keep.position.set(0, 2.4, 0);
      isl.add(keep);

      const turretGeo = trackGeo(new THREE.CylinderGeometry(0.85, 0.9, 4.8, 12));
      const roofGeo = trackGeo(new THREE.ConeGeometry(1.15, 2.2, 12));
      for (const [cx, cz, hOff] of [
        [-2.0, 1.2, 0],
        [2.0, 1.2, 0],
        [0, -0.5, 1.4],
      ]) {
        const tur = new THREE.Mesh(turretGeo, mats.castleWall);
        tur.position.set(cx, 3.0 + hOff * 0.5, cz);
        isl.add(tur);
        const rf = new THREE.Mesh(roofGeo, mats.castleRoof);
        rf.position.set(cx, 6.4 + hOff * 0.5, cz);
        isl.add(rf);
      }
    }

    group.add(isl);
  };

  makeDistantIsland(-26, 7, -95, true);
  makeDistantIsland(28, 9, -155, false);
  makeDistantIsland(-24, 10, -210, false);

  // Fluffy 3D Clouds surrounding the sky course
  const cloudPuffGeo = trackGeo(new THREE.SphereGeometry(2.8, 12, 10));
  for (let i = 0; i < 22; i++) {
    const cg = new THREE.Group();
    const side = i % 2 === 0 ? -1 : 1;
    cg.position.set(
      side * (12 + (i % 4) * 5.5),
      -5 + (i % 5) * 3.5,
      -10 - i * 11,
    );
    for (const [px, py, s] of [
      [0, 0, 1],
      [-2.2, -0.4, 0.78],
      [2.2, -0.3, 0.82],
    ]) {
      const m = new THREE.Mesh(cloudPuffGeo, mats.cloudWhite);
      m.position.set(px, py, 0);
      m.scale.setScalar(s);
      cg.add(m);
    }
    group.add(cg);
    clouds.push(cg);
  }

  return {
    group,
    platforms,
    boostPads,
    springPads,
    obstacles,
    coins,
    clouds,
    finishStar,
    finishZ,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
