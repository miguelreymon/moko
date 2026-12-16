import * as THREE from 'three';
import { createCartoonMaterial, freezeStaticHierarchy } from '../../utils/tvPerformance';
import type { CityAssetLibrary, CityModelKey } from '../citySpeedRun/cityAssets';

export interface VirtualFeetRig {
  root: THREE.Group;
  leftShoe: THREE.Group;
  rightShoe: THREE.Group;
}

export interface WindowVillainRig {
  root: THREE.Group;
  torso: THREE.Group;
  gunBarrel: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  windowGlow: THREE.Mesh;
}

export interface AssaultDroneRig {
  root: THREE.Group;
  rotors: THREE.Object3D[];
  eyeMesh: THREE.Mesh;
  laserBeam: THREE.Mesh;
  verticalBeam: THREE.Mesh;
}

export interface MiniDroneTarget {
  root: THREE.Group;
  ring: THREE.Mesh;
  rotors: THREE.Object3D[];
  active: boolean;
  hit: boolean;
  side: -1 | 1; // -1 left jab, 1 right cross
  z: number;
  baseY: number;
  baseX: number;
  explodeAge: number;
}

export interface StreetObstacle {
  mesh: THREE.Object3D;
  kind: 'barrier-jump' | 'barrier-duck' | 'car-lane';
  lane: -1 | 0 | 1;
  z: number;
  active: boolean;
  resolved: boolean;
}

export interface SparkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  active: boolean;
}

export interface TracerBolt {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  t: number;
  speed: number;
  active: boolean;
}

export interface FirstPersonGlovesRig {
  root: THREE.Group;
  leftGlove: THREE.Group;
  rightGlove: THREE.Group;
}

export interface ActionCityWorld {
  root: THREE.Group;
  streetChunks: THREE.Group[];
  chunkLength: number;
  ambushBuildingGroup: THREE.Group;
  villain: WindowVillainRig;
  feet: VirtualFeetRig;
  gloves: FirstPersonGlovesRig;
  bossDrone: AssaultDroneRig;
  miniDrones: MiniDroneTarget[];
  obstacles: StreetObstacle[];
  sparks: SparkParticle[];
  tracers: TracerBolt[];
  groundSweepGlow: THREE.Mesh;
  extractionGate: THREE.Group;
  spawnSparks: (x: number, y: number, z: number, colorHex: number, count?: number) => void;
  spawnTracer: (from: THREE.Vector3, to: THREE.Vector3) => void;
  dispose: () => void;
}

export function buildActionCityWorld(
  cityAssets: CityAssetLibrary,
  lowMemory: boolean,
): ActionCityWorld {
  const root = new THREE.Group();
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

  // Shared materials (comic action aesthetic — vivid contrast, clean Toon+Ink look)
  const matDarkSuit = trackMat(createCartoonMaterial({ color: 0x1e293b, roughness: 0.7 }));
  const matRedAccent = trackMat(createCartoonMaterial({ color: 0xef4444, roughness: 0.45 }));
  const matAmber = trackMat(createCartoonMaterial({ color: 0xf59e0b, roughness: 0.4 }));
  const matCyan = trackMat(createCartoonMaterial({ color: 0x06b6d4, roughness: 0.35 }));
  const matSkin = trackMat(createCartoonMaterial({ color: 0xfdba74, roughness: 0.65 }));
  const matGunMetal = trackMat(createCartoonMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.6 }));
  const matWhite = trackMat(createCartoonMaterial({ color: 0xf8fafc, roughness: 0.4 }));
  const matAsphaltLine = trackMat(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  const matMuzzle = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.95 }),
  );
  const matLaserRed = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xff2e4c, transparent: true, opacity: 0.88 }),
  );
  const matLaserCyan = trackMat(
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 }),
  );
  const matWindowLit = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xfde68a }),
  );
  const matWindowFrame = trackMat(createCartoonMaterial({ color: 0x0f172a, roughness: 0.8 }));

  // ---------------------------------------------------------------------------
  // 1. Looping 3D Urban Avenue (reusing deduplicated City GLBs)
  // ---------------------------------------------------------------------------
  const chunkLength = 30; // 2 road tiles of 15m each
  const numChunks = lowMemory ? 6 : 8;
  const streetChunks: THREE.Group[] = [];
  const buildingPool: CityModelKey[] = ['building_grid', 'building_slope', 'building_terrace', 'building_tower'];
  const parkedCarPool: CityModelKey[] = ['car_06', 'car_13', 'van'];

  for (let i = 0; i < numChunks; i++) {
    const chunk = new THREE.Group();
    chunk.position.set(0, 0, -i * chunkLength);

    // Two 15m road segments
    for (let r = 0; r < 2; r++) {
      const road = cityAssets.clone(r === 0 ? 'road_009' : 'road_022');
      road.position.set(0, 0, -r * 15);
      chunk.add(road);
    }

    // Glowing lane stripes on the road for high-speed depth perception
    const stripeGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.02, 4.2));
    for (let s = 0; s < 3; s++) {
      const stripeL = new THREE.Mesh(stripeGeo, matAsphaltLine);
      stripeL.position.set(-1.35, 0.02, -s * 10 - 3);
      stripeL.userData.__noOutline = true;
      chunk.add(stripeL);

      const stripeR = new THREE.Mesh(stripeGeo, matAsphaltLine);
      stripeR.position.set(1.35, 0.02, -s * 10 - 3);
      stripeR.userData.__noOutline = true;
      chunk.add(stripeR);
    }

    // Left & Right City Buildings
    const leftKey = buildingPool[i % buildingPool.length];
    const rightKey = buildingPool[(i + 1) % buildingPool.length];

    const bLeft = cityAssets.clone(leftKey);
    bLeft.position.set(-13.8, 0, -14);
    bLeft.rotation.y = Math.PI * 0.5;
    bLeft.scale.setScalar(0.95);
    chunk.add(bLeft);

    const bRight = cityAssets.clone(rightKey);
    bRight.position.set(13.8, 0, -14);
    bRight.rotation.y = -Math.PI * 0.5;
    bRight.scale.setScalar(0.95);
    chunk.add(bRight);

    // Street lamps & palms along sidewalks
    const lampL = cityAssets.clone('street_lamp');
    lampL.position.set(-5.6, 0.2, -7);
    lampL.rotation.y = Math.PI * 0.5;
    chunk.add(lampL);

    const lampR = cityAssets.clone('street_lamp');
    lampR.position.set(5.6, 0.2, -21);
    lampR.rotation.y = -Math.PI * 0.5;
    chunk.add(lampR);

    if (i % 2 === 0) {
      const palm = cityAssets.clone('palm');
      palm.position.set(i % 4 === 0 ? -6.4 : 6.4, 0.2, -16);
      chunk.add(palm);
    }

    // Occasional parked car on sidewalk edge
    if (!lowMemory || i % 2 === 1) {
      const parked = cityAssets.clone(parkedCarPool[i % parkedCarPool.length]);
      parked.position.set(i % 2 === 0 ? -4.3 : 4.3, 0.05, -12);
      parked.rotation.y = i % 2 === 0 ? Math.PI : 0;
      parked.scale.setScalar(0.92);
      chunk.add(parked);
    }

    freezeStaticHierarchy(chunk, true);
    root.add(chunk);
    streetChunks.push(chunk);
  }

  // ---------------------------------------------------------------------------
  // 2. Hero Set Piece: The Ambush Window + Cartoon Mafia/Agent Villain
  //    Mounted right alongside the right-hand building facade during Scene 2!
  // ---------------------------------------------------------------------------
  const ambushBuildingGroup = new THREE.Group();
  ambushBuildingGroup.position.set(7.4, 0, -11.5);
  ambushBuildingGroup.visible = false;

  // Dedicated stylized urban brick facade with illuminated 2nd-floor window frame
  const facadeMat = trackMat(createCartoonMaterial({ color: 0x334155, roughness: 0.85 }));
  const facade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.5, 13, 8.5)), facadeMat);
  facade.position.set(2.4, 6.5, 0);
  facade.userData.__noOutline = true;
  ambushBuildingGroup.add(facade);

  // Illuminated window recess at y = 5.4
  const windowGlow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(2.8, 2.2)), matWindowLit);
  windowGlow.position.set(-0.37, 5.4, 0);
  windowGlow.rotation.y = -Math.PI * 0.5;
  windowGlow.userData.__noOutline = true;
  ambushBuildingGroup.add(windowGlow);

  // Dark window frame borders & sill
  const sillGeo = trackGeo(new THREE.BoxGeometry(0.6, 0.22, 3.2));
  const sill = new THREE.Mesh(sillGeo, matWindowFrame);
  sill.position.set(-0.55, 4.25, 0);
  ambushBuildingGroup.add(sill);

  const headerBar = new THREE.Mesh(sillGeo, matWindowFrame);
  headerBar.position.set(-0.45, 6.55, 0);
  ambushBuildingGroup.add(headerBar);

  // Villain leaning out of the window!
  const villainRoot = new THREE.Group();
  villainRoot.position.set(-0.55, 4.4, 0);
  villainRoot.rotation.y = -Math.PI * 0.5; // faces out into the street (-X)

  const torsoGroup = new THREE.Group();
  const bodyMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 1.15, 0.55)), matDarkSuit);
  bodyMesh.position.set(0, 0.65, 0);
  torsoGroup.add(bodyMesh);

  // Crimson tie
  const tieMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.65, 0.08)), matRedAccent);
  tieMesh.position.set(0, 0.72, 0.29);
  torsoGroup.add(tieMesh);

  // Head + Shades + Fedora Hat (stylish comic mobster look)
  const headMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.58, 0.54)), matSkin);
  headMesh.position.set(0, 1.52, 0.05);
  torsoGroup.add(headMesh);

  const shades = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.14, 0.12)), matWindowFrame);
  shades.position.set(0, 1.56, 0.3);
  torsoGroup.add(shades);

  const hatBrim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.52, 0.56, 0.07, 12)), matWindowFrame);
  hatBrim.position.set(0, 1.82, 0.04);
  torsoGroup.add(hatBrim);

  const hatTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.36, 0.3, 12)), matWindowFrame);
  hatTop.position.set(0, 1.98, 0.04);
  torsoGroup.add(hatTop);

  const hatBand = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.37, 0.37, 0.07, 12)), matRedAccent);
  hatBand.position.set(0, 1.87, 0.04);
  torsoGroup.add(hatBand);

  // Stylized Tommy-Gun / Blaster aimed downward at the player's feet!
  const gunGroup = new THREE.Group();
  gunGroup.position.set(0.38, 0.88, 0.42);
  gunGroup.rotation.x = 0.52; // tilted down toward the street

  const receiver = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 0.24, 0.95)), matGunMetal);
  gunGroup.add(receiver);

  const drumMag = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 12)), matAmber);
  drumMag.rotation.z = Math.PI * 0.5;
  drumMag.position.set(0, -0.18, 0.1);
  gunGroup.add(drumMag);

  const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 0.85, 8)), matGunMetal);
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0.03, 0.82);
  gunGroup.add(barrel);

  const muzzleFlash = new THREE.Mesh(
    trackGeo(new THREE.OctahedronGeometry(0.36, 0)),
    matMuzzle,
  );
  muzzleFlash.position.set(0, 0.03, 1.32);
  muzzleFlash.visible = false;
  muzzleFlash.userData.__noOutline = true;
  gunGroup.add(muzzleFlash);

  torsoGroup.add(gunGroup);
  villainRoot.add(torsoGroup);
  ambushBuildingGroup.add(villainRoot);
  root.add(ambushBuildingGroup);

  const villain: WindowVillainRig = {
    root: villainRoot,
    torso: torsoGroup,
    gunBarrel: muzzleFlash,
    muzzleFlash,
    windowGlow,
  };

  // ---------------------------------------------------------------------------
  // 3. Virtual Athletic Sneakers (Focused on during the Fast-Feet Bullet Dodge!)
  // ---------------------------------------------------------------------------
  const makeSneaker = (accentMat: THREE.Material) => {
    const shoe = new THREE.Group();

    // Chunky athletic midsole
    const sole = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.12, 0.72)), matWhite);
    sole.position.set(0, 0.06, 0);
    shoe.add(sole);

    // Upper body
    const upper = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.31, 0.2, 0.62)), matDarkSuit);
    upper.position.set(0, 0.2, 0.02);
    shoe.add(upper);

    // Glowing neon side stripe + toe cap
    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.33, 0.07, 0.42)), accentMat);
    stripe.position.set(0, 0.2, -0.02);
    shoe.add(stripe);

    const toeCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.31, 0.13, 0.2)), accentMat);
    toeCap.position.set(0, 0.16, -0.26);
    shoe.add(toeCap);

    // Ankle cuff
    const cuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.13, 0.15, 0.26, 10)), matDarkSuit);
    cuff.position.set(0, 0.36, 0.18);
    shoe.add(cuff);

    return shoe;
  };

  const feetRoot = new THREE.Group();
  const leftShoe = makeSneaker(matCyan);
  leftShoe.position.set(-0.34, 0, 0);
  const rightShoe = makeSneaker(matAmber);
  rightShoe.position.set(0.34, 0, 0);
  feetRoot.add(leftShoe, rightShoe);
  feetRoot.visible = false;
  root.add(feetRoot);

  const feet: VirtualFeetRig = { root: feetRoot, leftShoe, rightShoe };

  // Danger glow line on the asphalt under the feet showing incoming bullet sweep!
  const groundSweepGlow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(3.2, 0.38)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.75 })),
  );
  groundSweepGlow.rotation.x = -Math.PI * 0.5;
  groundSweepGlow.position.set(0, 0.04, 0);
  groundSweepGlow.visible = false;
  groundSweepGlow.userData.__noOutline = true;
  root.add(groundSweepGlow);

  // ---------------------------------------------------------------------------
  // 4. First-Person Tactical Boxing Gloves (for Scene 5 Close-Quarters Combat)
  // ---------------------------------------------------------------------------
  const makeGlove = (accent: THREE.Material) => {
    const g = new THREE.Group();
    const fist = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.24, 0.32)), matDarkSuit);
    const knuckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.11, 0.14)), accent);
    knuckle.position.set(0, 0.04, -0.14);
    const wrist = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.24, 10)), accent);
    wrist.rotation.x = Math.PI * 0.5;
    wrist.position.set(0, -0.02, 0.24);
    g.add(fist, knuckle, wrist);
    return g;
  };

  const glovesRoot = new THREE.Group();
  const leftGlove = makeGlove(matCyan);
  leftGlove.position.set(-0.46, -0.34, -0.78);
  const rightGlove = makeGlove(matAmber);
  rightGlove.position.set(0.46, -0.34, -0.78);
  glovesRoot.add(leftGlove, rightGlove);
  glovesRoot.visible = false;
  root.add(glovesRoot);

  const gloves: FirstPersonGlovesRig = { root: glovesRoot, leftGlove, rightGlove };

  // ---------------------------------------------------------------------------
  // 5. Boss Assault Drone (Scene 4 Laser Sweeps — Squat & Lateral Dodge!)
  // ---------------------------------------------------------------------------
  const bossRoot = new THREE.Group();
  bossRoot.visible = false;

  const hull = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(1.15, 1)), matDarkSuit);
  hull.scale.set(1.35, 0.65, 1.05);
  bossRoot.add(hull);

  const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.6, 0.34, 0.45)), matWindowFrame);
  visor.position.set(0, 0.04, 0.92);
  bossRoot.add(visor);

  const eyeMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 12, 10)), matLaserRed);
  eyeMesh.position.set(0, 0.04, 1.15);
  eyeMesh.userData.__noOutline = true;
  bossRoot.add(eyeMesh);

  const rotors: THREE.Object3D[] = [];
  const armOffsets: Array<[number, number]> = [
    [-1.65, -0.85],
    [1.65, -0.85],
    [-1.65, 0.85],
    [1.65, 0.85],
  ];
  const armGeo = trackGeo(new THREE.BoxGeometry(1.5, 0.14, 0.16));
  const rotorRingGeo = trackGeo(new THREE.TorusGeometry(0.52, 0.07, 6, 14));
  const bladeGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.04, 0.1));

  for (const [ax, az] of armOffsets) {
    const arm = new THREE.Mesh(armGeo, matGunMetal);
    arm.position.set(ax * 0.5, 0.18, az * 0.5);
    arm.rotation.y = Math.atan2(ax, az);
    bossRoot.add(arm);

    const ring = new THREE.Mesh(rotorRingGeo, matAmber);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(ax, 0.24, az);
    bossRoot.add(ring);

    const blade = new THREE.Mesh(bladeGeo, matCyan);
    blade.position.set(ax, 0.28, az);
    blade.userData.__noOutline = true;
    bossRoot.add(blade);
    rotors.push(blade);
  }

  // Horizontal sweeping laser bar (DUCK / SQUAT!)
  const laserBeam = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 14, 10)), matLaserRed);
  laserBeam.rotation.z = Math.PI * 0.5;
  laserBeam.visible = false;
  laserBeam.userData.__noOutline = true;
  root.add(laserBeam);

  // Vertical lane laser wall (DODGE LEFT / RIGHT!)
  const verticalBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 6.5, 0.25)), matLaserCyan);
  verticalBeam.visible = false;
  verticalBeam.userData.__noOutline = true;
  root.add(verticalBeam);

  root.add(bossRoot);
  const bossDrone: AssaultDroneRig = {
    root: bossRoot,
    rotors,
    eyeMesh,
    laserBeam,
    verticalBeam,
  };

  // ---------------------------------------------------------------------------
  // 6. Close-Quarters Mini-Drones Pool (Scene 5 Boxing Punches!)
  // ---------------------------------------------------------------------------
  const miniDrones: MiniDroneTarget[] = [];
  const miniBodyGeo = trackGeo(new THREE.SphereGeometry(0.38, 12, 10));
  const miniRingGeo = trackGeo(new THREE.TorusGeometry(0.56, 0.055, 8, 20));
  const miniBladeGeo = trackGeo(new THREE.BoxGeometry(0.6, 0.03, 0.08));

  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(miniBodyGeo, matDarkSuit);
    const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 10, 8)), matRedAccent);
    eye.position.set(0, 0, 0.33);
    const ring = new THREE.Mesh(miniRingGeo, i % 2 === 0 ? matCyan : matAmber);
    ring.userData.__noOutline = true;
    const blade = new THREE.Mesh(miniBladeGeo, matWhite);
    blade.position.set(0, 0.44, 0);
    blade.userData.__noOutline = true;

    g.add(core, eye, ring, blade);
    g.visible = false;
    root.add(g);
    miniDrones.push({
      root: g,
      ring,
      rotors: [blade],
      active: false,
      hit: false,
      side: i % 2 === 0 ? -1 : 1,
      z: -30,
      baseY: 1.55,
      baseX: 0,
      explodeAge: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // 7. Street Obstacles Pool (Sprint & Final Escape!)
  // ---------------------------------------------------------------------------
  const obstacles: StreetObstacle[] = [];
  const jumpBarrierGeo = trackGeo(new THREE.BoxGeometry(7.2, 0.85, 0.5));
  const duckBeamGeo = trackGeo(new THREE.BoxGeometry(7.6, 0.72, 0.48));
  const postGeo = trackGeo(new THREE.BoxGeometry(0.32, 3.1, 0.32));

  // 3 Jump Barriers (bright amber/black hazard stripes)
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const bar = new THREE.Mesh(jumpBarrierGeo, matAmber);
    bar.position.y = 0.5;
    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.25, 0.22, 0.54)), matRedAccent);
    stripe.position.y = 0.78;
    g.add(bar, stripe);
    g.visible = false;
    root.add(g);
    obstacles.push({
      mesh: g,
      kind: 'barrier-jump',
      lane: 0,
      z: -80,
      active: false,
      resolved: false,
    });
  }

  // 3 Duck Beams (overhead laser security gates)
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(duckBeamGeo, matRedAccent);
    beam.position.y = 1.95;
    const postL = new THREE.Mesh(postGeo, matDarkSuit);
    postL.position.set(-3.7, 1.55, 0);
    const postR = new THREE.Mesh(postGeo, matDarkSuit);
    postR.position.set(3.7, 1.55, 0);
    g.add(beam, postL, postR);
    g.visible = false;
    root.add(g);
    obstacles.push({
      mesh: g,
      kind: 'barrier-duck',
      lane: 0,
      z: -80,
      active: false,
      resolved: false,
    });
  }

  // 3 Oncoming Vehicles (Lane Dodge)
  for (let i = 0; i < 3; i++) {
    const car = cityAssets.clone(i % 2 === 0 ? 'car_06' : 'van');
    car.scale.setScalar(1.0);
    car.visible = false;
    root.add(car);
    obstacles.push({
      mesh: car,
      kind: 'car-lane',
      lane: 0,
      z: -90,
      active: false,
      resolved: false,
    });
  }

  // ---------------------------------------------------------------------------
  // 8. Extraction Finish Arch (appears at the end of Scene 6!)
  // ---------------------------------------------------------------------------
  const extractionGate = new THREE.Group();
  const archL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 6.2, 0.7)), matCyan);
  archL.position.set(-4.5, 3.1, 0);
  const archR = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.7, 6.2, 0.7)), matCyan);
  archR.position.set(4.5, 3.1, 0);
  const archTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.8, 1.1, 0.8)), matAmber);
  archTop.position.set(0, 6.0, 0);
  extractionGate.add(archL, archR, archTop);
  extractionGate.visible = false;
  root.add(extractionGate);

  // ---------------------------------------------------------------------------
  // 9. Zero-Allocation Sparks & Tracer Bolts Pools
  // ---------------------------------------------------------------------------
  const sparks: SparkParticle[] = [];
  const sparkGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.11, 0.11));
  const sparkCount = lowMemory ? 26 : 44;

  for (let i = 0; i < sparkCount; i++) {
    const m = new THREE.Mesh(
      sparkGeo,
      trackMat(new THREE.MeshBasicMaterial({ color: 0xfef08a })),
    );
    m.visible = false;
    m.userData.__noOutline = true;
    root.add(m);
    sparks.push({ mesh: m, vx: 0, vy: 0, vz: 0, age: 0, life: 0.4, active: false });
  }

  const spawnSparks = (x: number, y: number, z: number, colorHex: number, count = 8) => {
    let spawned = 0;
    for (const p of sparks) {
      if (!p.active) {
        p.active = true;
        p.age = 0;
        p.life = 0.25 + Math.random() * 0.25;
        p.vx = (Math.random() - 0.5) * 6.5;
        p.vy = 2.4 + Math.random() * 4.5;
        p.vz = (Math.random() - 0.5) * 5.0;
        p.mesh.position.set(x, y, z);
        p.mesh.scale.setScalar(0.8 + Math.random() * 0.8);
        (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
        p.mesh.visible = true;
        spawned++;
        if (spawned >= count) break;
      }
    }
  };

  const tracers: TracerBolt[] = [];
  const tracerGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.08, 1.35));
  const tracerMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfde047 }));
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(tracerGeo, tracerMat);
    m.visible = false;
    m.userData.__noOutline = true;
    root.add(m);
    tracers.push({
      mesh: m,
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
      t: 0,
      speed: 5.5,
      active: false,
    });
  }

  const spawnTracer = (from: THREE.Vector3, to: THREE.Vector3) => {
    for (const tr of tracers) {
      if (!tr.active) {
        tr.active = true;
        tr.start.copy(from);
        tr.end.copy(to);
        tr.t = 0;
        tr.speed = 6.2;
        tr.mesh.position.copy(from);
        tr.mesh.lookAt(to);
        tr.mesh.visible = true;
        break;
      }
    }
  };

  return {
    root,
    streetChunks,
    chunkLength,
    ambushBuildingGroup,
    villain,
    feet,
    gloves,
    bossDrone,
    miniDrones,
    obstacles,
    sparks,
    tracers,
    groundSweepGlow,
    extractionGate,
    spawnSparks,
    spawnTracer,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
