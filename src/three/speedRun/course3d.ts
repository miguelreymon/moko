import * as THREE from 'three';
import { freezeStaticHierarchy } from '../../utils/tvPerformance';
import type { SpeedRunMaterials } from './materials';

export type SpeedRunLevel = 1 | 2 | 3;

export const LANE_X = [-2.5, 0, 2.5] as const;

export interface SpeedRunLevelMeta {
  level: SpeedRunLevel;
  title: string;
  subtitle: string;
  baseSpeed: number;
  boostSpeed: number;
  finishZ: number;
}

export const SPEED_RUN_LEVELS: Record<SpeedRunLevel, SpeedRunLevelMeta> = {
  1: {
    level: 1,
    title: 'Nivel 1 · Fácil',
    subtitle: 'Camino continuo, ritmo suave y obstáculos muy espaciados',
    baseSpeed: 6.0,
    boostSpeed: 10.2,
    finishZ: -205,
  },
  2: {
    level: 2,
    title: 'Nivel 2 · Medio',
    subtitle: 'Islas con saltos, barras giratorias y más velocidad',
    baseSpeed: 7.4,
    boostSpeed: 12.6,
    finishZ: -245,
  },
  3: {
    level: 3,
    title: 'Nivel 3 · Experto',
    subtitle: 'Circuito largo, ritmo turbo y doble bloqueo de carril',
    baseSpeed: 8.8,
    boostSpeed: 14.5,
    finishZ: -285,
  },
};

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

export type TrackHazardKind = 'jump-hurdle' | 'duck-gate' | 'lane-blocker';

export interface TrackHazard {
  id: string;
  kind: TrackHazardKind;
  z: number;
  y: number; // platform topY
  lanes: number[]; // blocked lane indices 0, 1, 2
  halfDepth: number;
  mesh: THREE.Group;
  spinnerMesh?: THREE.Mesh;
}

export interface CheckpointGate {
  z: number;
  y: number;
  bannerMesh: THREE.Mesh;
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
  level: SpeedRunLevel;
  levelConfig: SpeedRunLevelMeta;
  group: THREE.Group;
  platforms: TrackPlatform[];
  boostPads: BoostPadZone[];
  springPads: SpringPadZone[];
  obstacles: SweeperObstacle[];
  trackHazards: TrackHazard[];
  checkpoints: CheckpointGate[];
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

export function buildSkyCourseWorld(
  mats: SpeedRunMaterials,
  level: SpeedRunLevel = 1,
): SkyCourseWorld {
  const levelConfig = SPEED_RUN_LEVELS[level];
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
  const trackHazards: TrackHazard[] = [];
  const checkpoints: CheckpointGate[] = [];
  const coins: CollectibleCoin[] = [];
  const clouds: THREE.Group[] = [];

  const laneDashGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.03, 1.35));
  const laneDashCoords: Array<[number, number, number]> = [];

  const addPlatformBlock = (cx: number, cz: number, w: number, d: number, topY = 0) => {
    const cliffH = 3.2;
    const grassH = 0.42;

    const cliffGeo = trackGeo(new THREE.BoxGeometry(w * 0.94, cliffH, d * 0.94));
    const cliff = new THREE.Mesh(cliffGeo, mats.terracotta);
    cliff.position.set(cx, topY - cliffH / 2 - grassH + 0.05, cz);
    cliff.receiveShadow = true;
    cliff.castShadow = true;
    freezeStaticHierarchy(cliff);
    group.add(cliff);

    const grassGeo = trackGeo(new THREE.BoxGeometry(w, grassH, d));
    const grass = new THREE.Mesh(grassGeo, mats.grassTop);
    grass.position.set(cx, topY - grassH / 2, cz);
    grass.receiveShadow = true;
    grass.castShadow = true;
    freezeStaticHierarchy(grass);
    group.add(grass);

    const zStart = cz + d / 2;
    const zEnd = cz - d / 2;
    for (let dz = zStart - 1.4; dz >= zEnd + 1.4; dz -= 2.8) {
      for (const lx of [-1.25, 1.25]) {
        laneDashCoords.push([cx + lx, topY + 0.015, dz]);
      }
    }

    platforms.push({
      zStart,
      zEnd,
      xMin: cx - w / 2,
      xMax: cx + w / 2,
      topY,
    });
  };

  // Reusable builders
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

    freezeStaticHierarchy(pad);
    group.add(pad);
    boostPads.push({ x, z, radius: 1.35, mesh: pad });
  };

  const springBaseGeo = trackGeo(new THREE.CylinderGeometry(0.95, 1.05, 0.18, 16));
  const springCoilGeo = trackGeo(new THREE.TorusGeometry(0.55, 0.1, 8, 18));
  const springCapGeo = trackGeo(new THREE.BoxGeometry(1.7, 0.24, 1.7));
  const addSpringPad = (x: number, z: number, topY: number) => {
    const springGroup = new THREE.Group();
    springGroup.position.set(x, topY + 0.06, z);

    const base = new THREE.Mesh(springBaseGeo, mats.springMetal);
    freezeStaticHierarchy(base);
    springGroup.add(base);

    const coil = new THREE.Mesh(springCoilGeo, mats.springMetal);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.22;
    freezeStaticHierarchy(coil);
    springGroup.add(coil);

    const cap = new THREE.Mesh(springCapGeo, mats.springRedCap);
    cap.position.y = 0.42;
    cap.castShadow = true;
    springGroup.add(cap);

    springGroup.updateMatrix();
    springGroup.matrixAutoUpdate = false;
    group.add(springGroup);
    springPads.push({ x, z, radius: 1.25, capMesh: cap, pressTimer: 0 });
  };

  const hurdlePostGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.05, 10));
  const hurdleBarGeo = trackGeo(new THREE.BoxGeometry(7.6, 0.42, 0.38));
  const hurdleStripeGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.44, 0.42));
  const addJumpHurdle = (id: string, z: number, topY: number) => {
    const g = new THREE.Group();
    g.position.set(0, topY, z);

    for (const sx of [-3.6, 3.6]) {
      const post = new THREE.Mesh(hurdlePostGeo, mats.obstacleTrim);
      post.position.set(sx, 0.52, 0);
      post.castShadow = true;
      g.add(post);
    }

    const bar = new THREE.Mesh(hurdleBarGeo, mats.jumpHurdle);
    bar.position.set(0, 0.56, 0);
    bar.castShadow = true;
    g.add(bar);

    for (const sx of [-2.5, 0, 2.5]) {
      const stripe = new THREE.Mesh(hurdleStripeGeo, mats.cloudWhite);
      stripe.position.set(sx, 0.56, 0);
      g.add(stripe);
    }

    freezeStaticHierarchy(g);
    group.add(g);
    trackHazards.push({
      id,
      kind: 'jump-hurdle',
      z,
      y: topY,
      lanes: [0, 1, 2],
      halfDepth: 0.6,
      mesh: g,
    });
  };

  const gatePostGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.25, 2.6, 12));
  const gateBeamGeo = trackGeo(new THREE.BoxGeometry(7.8, 0.78, 0.55));
  const gateArrowGeo = trackGeo(new THREE.ConeGeometry(0.32, 0.52, 4));
  const addDuckGate = (id: string, z: number, topY: number) => {
    const g = new THREE.Group();
    g.position.set(0, topY, z);

    for (const sx of [-3.7, 3.7]) {
      const post = new THREE.Mesh(gatePostGeo, mats.duckGate);
      post.position.set(sx, 1.3, 0);
      post.castShadow = true;
      g.add(post);
    }

    const beam = new THREE.Mesh(gateBeamGeo, mats.duckGate);
    beam.position.set(0, 1.65, 0);
    beam.castShadow = true;
    g.add(beam);

    for (const sx of [-2.5, 0, 2.5]) {
      const arrow = new THREE.Mesh(gateArrowGeo, mats.obstacleTrim);
      arrow.rotation.x = Math.PI;
      arrow.position.set(sx, 1.65, 0.34);
      g.add(arrow);
    }

    freezeStaticHierarchy(g);
    group.add(g);
    trackHazards.push({
      id,
      kind: 'duck-gate',
      z,
      y: topY,
      lanes: [0, 1, 2],
      halfDepth: 0.65,
      mesh: g,
    });
  };

  const blockerBodyGeo = trackGeo(new THREE.BoxGeometry(2.05, 2.35, 1.15));
  const blockerCapGeo = trackGeo(new THREE.CylinderGeometry(1.15, 1.15, 0.35, 14));
  const blockerSpikeGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.55, 8));
  const addLaneBlocker = (id: string, z: number, topY: number, lanes: number[]) => {
    const g = new THREE.Group();
    g.position.set(0, topY, z);
    let spinnerMesh: THREE.Mesh | undefined;

    for (const laneIdx of lanes) {
      const lx = LANE_X[laneIdx];
      const block = new THREE.Mesh(blockerBodyGeo, mats.laneHazard);
      block.position.set(lx, 1.18, 0);
      block.castShadow = true;
      block.receiveShadow = true;
      freezeStaticHierarchy(block);
      g.add(block);

      const cap = new THREE.Mesh(blockerCapGeo, mats.obstacleTrim);
      cap.position.set(lx, 2.45, 0);
      cap.castShadow = true;
      if (!spinnerMesh) {
        spinnerMesh = cap;
      } else {
        freezeStaticHierarchy(cap);
      }
      g.add(cap);

      for (const [sx, sy] of [
        [-0.55, 1.55],
        [0.55, 1.55],
        [0, 0.95],
      ]) {
        const spike = new THREE.Mesh(blockerSpikeGeo, mats.cloudWhite);
        spike.rotation.x = Math.PI / 2;
        spike.position.set(lx + sx, sy, 0.78);
        freezeStaticHierarchy(spike);
        g.add(spike);
      }
    }

    g.updateMatrix();
    g.matrixAutoUpdate = false;
    group.add(g);
    trackHazards.push({
      id,
      kind: 'lane-blocker',
      z,
      y: topY,
      lanes,
      halfDepth: 0.85,
      mesh: g,
      spinnerMesh,
    });
  };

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

  const cpPoleGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 3.8, 10));
  const cpBannerGeo = trackGeo(new THREE.BoxGeometry(7.6, 0.55, 0.2));
  const addCheckpoint = (z: number, topY: number) => {
    const cg = new THREE.Group();
    cg.position.set(0, topY, z);
    for (const sx of [-3.8, 3.8]) {
      const p = new THREE.Mesh(cpPoleGeo, mats.checkpointPole);
      p.position.set(sx, 1.9, 0);
      p.castShadow = true;
      cg.add(p);
    }
    const banner = new THREE.Mesh(cpBannerGeo, mats.checkpointPole);
    banner.position.set(0, 3.55, 0);
    cg.add(banner);
    freezeStaticHierarchy(cg);
    group.add(cg);
    checkpoints.push({ z, y: topY, bannerMesh: banner });
  };

  const coinPositions: Array<[number, number, number]> = [];
  const finishZ = levelConfig.finishZ;
  let finishPlatformTopY = 0;

  // Helper to resolve platform surface height at z for coins/props
  const getPlatY = (z: number): number => {
    for (const p of platforms) {
      if (z <= p.zStart && z >= p.zEnd) return p.topY;
    }
    return 0;
  };

  if (level === 1) {
    // NIVEL 1 (FÁCIL): Camino amplio y continuo (sin huecos difíciles) y obstáculos espaciados cada ~34m
    finishPlatformTopY = 0;
    addPlatformBlock(0, -104, 8.8, 218, 0);

    addBoostPad(0, -14, 0);
    addJumpHurdle('l1-hurdle-1', -28, 0);

    addSpringPad(0, -45, 0);
    addLaneBlocker('l1-blocker-1', -62, 0, [1]); // Solo centro -> fácil izquierda o derecha

    addCheckpoint(-78, 0);
    addBoostPad(-2.5, -84, 0);
    addDuckGate('l1-duck-1', -98, 0);

    addSpringPad(2.5, -116, 0);
    addLaneBlocker('l1-blocker-2', -134, 0, [0]); // Solo izquierda -> derecha o centro

    addCheckpoint(-148, 0);
    addJumpHurdle('l1-hurdle-2', -164, 0);
    addDuckGate('l1-duck-2', -192, 0);

    coinPositions.push(
      [0, 1.1, -9],
      [-2.5, 1.1, -20],
      [2.5, 1.1, -20],
      [0, 1.8, -28],
      [0, 3.0, -49],
      [-2.5, 1.1, -62],
      [2.5, 1.1, -62],
      [-2.5, 1.1, -88],
      [0, 1.1, -98],
      [2.5, 3.0, -120],
      [0, 1.1, -134],
      [2.5, 1.1, -134],
      [0, 1.8, -164],
      [-2.5, 1.1, -178],
      [2.5, 1.1, -178],
      [0, 1.1, -198],
    );
  } else if (level === 2) {
    // NIVEL 2 (MEDIO): Islas con saltos justos y obstáculos cada ~26-28m
    finishPlatformTopY = 0.8;
    const segs = [
      { z: -16, w: 8.6, d: 38, y: 0 },
      { z: -50, w: 8.6, d: 26, y: 0.25 },
      { z: -80, w: 8.6, d: 30, y: 0.25 },
      { z: -112, w: 8.6, d: 30, y: 0.5 },
      { z: -144, w: 8.6, d: 30, y: 0.5 },
      { z: -178, w: 8.6, d: 34, y: 0.8 },
      { z: -214, w: 8.6, d: 34, y: 0.8 },
      { z: -244, w: 10.5, d: 24, y: 0.8 },
    ];
    for (const s of segs) addPlatformBlock(0, s.z, s.w, s.d, s.y);

    addBoostPad(0, -12, getPlatY(-12));
    addJumpHurdle('l2-hurdle-1', -26, getPlatY(-26));

    addLaneBlocker('l2-blocker-1', -52, getPlatY(-52), [1]);
    addCheckpoint(-66, getPlatY(-66));
    addDuckGate('l2-duck-1', -80, getPlatY(-80));

    addSpringPad(0, -98, getPlatY(-98));
    addLaneBlocker('l2-blocker-2', -112, getPlatY(-112), [0, 1]); // Derecha libre
    addCheckpoint(-128, getPlatY(-128));

    addSweeper(0, -142, getPlatY(-142), 'low-bar', 1.35);
    addBoostPad(2.5, -162, getPlatY(-162));
    addLaneBlocker('l2-blocker-3', -172, getPlatY(-172), [1, 2]); // Izquierda libre

    addCheckpoint(-188, getPlatY(-188));
    addDuckGate('l2-duck-2', -202, getPlatY(-202));
    addLaneBlocker('l2-blocker-4', -226, getPlatY(-226), [0, 2]); // Centro libre

    coinPositions.push(
      [0, 1.1, -8],
      [0, 1.9, -26],
      [-2.5, 1.35, -52],
      [2.5, 1.35, -52],
      [0, 1.35, -80],
      [0, 3.2, -102],
      [2.5, 1.6, -112],
      [-2.5, 1.6, -142],
      [-2.5, 1.9, -172],
      [0, 1.9, -202],
      [0, 1.9, -226],
      [0, 1.9, -238],
    );
  } else {
    // NIVEL 3 (EXPERTO): Circuito largo y rápido con obstáculos variados cada ~22-24m
    finishPlatformTopY = 1.2;
    const segs = [
      { z: -15, w: 8.6, d: 36, y: 0 },
      { z: -48, w: 8.4, d: 26, y: 0.35 },
      { z: -76, w: 8.4, d: 26, y: 0.35 },
      { z: -105, w: 8.4, d: 28, y: 0.7 },
      { z: -136, w: 8.4, d: 30, y: 0.7 },
      { z: -168, w: 8.4, d: 30, y: 1.0 },
      { z: -200, w: 8.4, d: 30, y: 1.0 },
      { z: -232, w: 8.4, d: 30, y: 1.2 },
      { z: -262, w: 8.4, d: 26, y: 1.2 },
      { z: -286, w: 10.5, d: 22, y: 1.2 },
    ];
    for (const s of segs) addPlatformBlock(0, s.z, s.w, s.d, s.y);

    addBoostPad(0, -10, getPlatY(-10));
    addJumpHurdle('l3-hurdle-1', -24, getPlatY(-24));
    addLaneBlocker('l3-blocker-1', -48, getPlatY(-48), [1]);
    addCheckpoint(-60, getPlatY(-60));
    addDuckGate('l3-duck-1', -74, getPlatY(-74));
    addSweeper(0, -98, getPlatY(-98), 'low-bar', 1.65);
    addLaneBlocker('l3-blocker-2', -116, getPlatY(-116), [0, 1]);
    addCheckpoint(-128, getPlatY(-128));
    addDuckGate('l3-duck-2', -144, getPlatY(-144));
    addSpringPad(0, -158, getPlatY(-158));
    addLaneBlocker('l3-blocker-3', -172, getPlatY(-172), [1, 2]);
    addSweeper(0, -196, getPlatY(-196), 'high-bar', -1.75);
    addCheckpoint(-208, getPlatY(-208));
    addBoostPad(0, -218, getPlatY(-218));
    addLaneBlocker('l3-blocker-4', -232, getPlatY(-232), [0, 2]);
    addJumpHurdle('l3-hurdle-2', -256, getPlatY(-256));
    addSweeper(0, -270, getPlatY(-270), 'low-bar', 1.9);

    coinPositions.push(
      [0, 1.1, -7],
      [0, 1.9, -24],
      [-2.5, 1.45, -48],
      [2.5, 1.45, -48],
      [0, 1.45, -74],
      [2.5, 1.8, -116],
      [0, 1.8, -144],
      [0, 3.6, -162],
      [-2.5, 2.1, -172],
      [0, 2.1, -232],
      [0, 2.8, -256],
      [0, 2.3, -278],
    );
  }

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

  // Finish Line Archway
  const finishGroup = new THREE.Group();
  finishGroup.position.set(0, finishPlatformTopY, finishZ);

  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 14));
  for (const side of [-4.4, 4.4]) {
    const pole = new THREE.Mesh(poleGeo, mats.finishPole);
    pole.position.set(side, 2.6, 0);
    pole.castShadow = true;
    freezeStaticHierarchy(pole);
    finishGroup.add(pole);
  }

  const bannerGeo = trackGeo(new THREE.BoxGeometry(8.8, 1.45, 0.25));
  const banner = new THREE.Mesh(bannerGeo, mats.finishChecker);
  banner.position.set(0, 4.4, 0);
  banner.castShadow = true;
  freezeStaticHierarchy(banner);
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
  finishGroup.updateMatrix();
  finishGroup.matrixAutoUpdate = false;
  group.add(finishGroup);

  // Distant Floating Sky Islands + Castle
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

    freezeStaticHierarchy(isl);
    group.add(isl);
  };

  makeDistantIsland(-26, 7, -95, true);
  makeDistantIsland(28, 9, -165, false);
  makeDistantIsland(-24, 10, -235, false);

  // Fluffy 3D Clouds surrounding the sky course
  const cloudPuffGeo = trackGeo(new THREE.SphereGeometry(2.8, 12, 10));
  for (let i = 0; i < 24; i++) {
    const cg = new THREE.Group();
    const side = i % 2 === 0 ? -1 : 1;
    cg.position.set(
      side * (12 + (i % 4) * 5.5),
      -5 + (i % 5) * 3.5,
      -10 - i * 12,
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
    freezeStaticHierarchy(cg);
    group.add(cg);
    clouds.push(cg);
  }

  // Batch all lane dashes across platforms into a single InstancedMesh draw call
  if (laneDashCoords.length > 0) {
    const dashInst = new THREE.InstancedMesh(laneDashGeo, mats.laneLine, laneDashCoords.length);
    const dashDummy = new THREE.Object3D();
    for (let i = 0; i < laneDashCoords.length; i++) {
      const [dx, dy, dz] = laneDashCoords[i];
      dashDummy.position.set(dx, dy, dz);
      dashDummy.updateMatrix();
      dashInst.setMatrixAt(i, dashDummy.matrix);
    }
    dashInst.instanceMatrix.needsUpdate = true;
    dashInst.computeBoundingSphere();
    freezeStaticHierarchy(dashInst);
    group.add(dashInst);
  }

  return {
    level,
    levelConfig,
    group,
    platforms,
    boostPads,
    springPads,
    obstacles,
    trackHazards,
    checkpoints,
    coins,
    clouds,
    finishStar,
    finishZ,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
    },
  };
}
