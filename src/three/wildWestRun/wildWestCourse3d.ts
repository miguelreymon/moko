import * as THREE from 'three';
import { freezeStaticHierarchy } from '../../utils/tvPerformance';
import {
  spawnTinyCowboy,
  type CowboyOutfitKey,
  type CowboyPoseKind,
  type WildWestAssetLibrary,
  type WildWestBuildingKey,
  type WildWestCowboyActor,
  type WildWestMaterials,
} from './wildWestAssets';

export type WildWestLevel = 1 | 2 | 3;

export const WEST_LANE_X = [-2.5, 0, 2.5] as const;

export interface WildWestLevelMeta {
  level: WildWestLevel;
  title: string;
  subtitle: string;
  baseSpeed: number;
  boostSpeed: number;
  finishZ: number;
}

export const WILD_WEST_LEVELS: Record<WildWestLevel, WildWestLevelMeta> = {
  1: {
    level: 1,
    title: 'Nivel 1 · Forastero',
    subtitle: '1 minuto por el pueblo del Oeste: cactus, dinamita TNT, Saloon y carretas',
    baseSpeed: 8.6,
    boostSpeed: 12.8,
    finishZ: -520,
  },
  2: {
    level: 2,
    title: 'Nivel 2 · Vaquero',
    subtitle: 'Más ritmo con carretas en marcha, plantas rodadoras y vagonetas de mina',
    baseSpeed: 9.8,
    boostSpeed: 14.2,
    finishZ: -590,
  },
  3: {
    level: 3,
    title: 'Nivel 3 · Sheriff Leyenda',
    subtitle: 'Galope rápido por el cañón con doble carreta y saltos seguidos',
    baseSpeed: 11.0,
    boostSpeed: 15.8,
    finishZ: -660,
  },
};

export type WestHazardKind = 'cactus-jump' | 'tnt-jump' | 'saloon-duck' | 'wagon-dodge';

export interface WestHazard {
  id: string;
  kind: WestHazardKind;
  z: number;
  lanes: number[];
  halfDepth: number;
  mesh: THREE.Group;
  /** Animated spark meshes for TNT barrels */
  sparks?: THREE.Mesh[];
  /** Swinging sign board for Saloon duck gates */
  swingBoard?: THREE.Object3D;
  /** Spinning wheels for wagons / mine carts */
  wheels?: THREE.Object3D[];
  /** Optional slow oncoming movement for dynamic wagons */
  moveSpeed?: number;
  baseZ: number;
  /** True if TNT barrel was hit and popped */
  exploded?: boolean;
}

export interface WestTumbleweed {
  mesh: THREE.Group;
  z: number;
  baseX: number;
  phase: number;
  speed: number;
  amplitude: number;
}

export interface WestBoostPad {
  x: number;
  z: number;
  radius: number;
  mesh: THREE.Group;
}

export interface WestStarCollectible {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  collectedByP1: boolean;
  collectedByP2: boolean;
}

export interface WestCheckpoint {
  z: number;
  label: string;
  mesh: THREE.Group;
}

export interface WestSceneryProp {
  obj: THREE.Object3D;
  z: number;
}

export interface WildWestCourseWorld {
  level: WildWestLevel;
  levelConfig: WildWestLevelMeta;
  group: THREE.Group;
  hazards: WestHazard[];
  tumbleweeds: WestTumbleweed[];
  boostPads: WestBoostPad[];
  stars: WestStarCollectible[];
  checkpoints: WestCheckpoint[];
  sceneryProps: WestSceneryProp[];
  cowboys: WildWestCowboyActor[];
  finishStar: THREE.Mesh;
  finishZ: number;
  dispose: () => void;
}

/** Deterministic PRNG so each level is repeatable and well-balanced */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Creates a 5-point Sheriff Star geometry (shared across all collectibles) */
function createSheriffStarGeometry(outerR = 0.44, innerR = 0.2, depth = 0.14): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

/** Procedural fallback cactus if .3ds hasn't loaded */
function createFallbackCactusMesh(
  mats: WildWestMaterials,
  disposables: THREE.BufferGeometry[],
): THREE.Group {
  const g = new THREE.Group();
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.05, 8);
  const armGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.48, 7);
  const capGeo = new THREE.SphereGeometry(0.18, 8, 6);
  disposables.push(trunkGeo, armGeo, capGeo);

  const trunk = new THREE.Mesh(trunkGeo, mats.cactusGreen);
  trunk.position.y = 0.52;
  g.add(trunk);

  const cap = new THREE.Mesh(capGeo, mats.cactusGreen);
  cap.position.y = 1.04;
  g.add(cap);

  const leftArm = new THREE.Mesh(armGeo, mats.cactusGreen);
  leftArm.position.set(-0.28, 0.68, 0);
  leftArm.rotation.z = 0.55;
  g.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, mats.cactusGreen);
  rightArm.position.set(0.26, 0.56, 0);
  rightArm.rotation.z = -0.6;
  g.add(rightArm);

  return g;
}

/** Procedural fallback Western building facade if .3ds hasn't loaded */
function createFallbackBuilding(
  mat: THREE.Material,
  mats: WildWestMaterials,
  height: number,
  disposables: THREE.BufferGeometry[],
): THREE.Group {
  const g = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(7.2, height, 6.4);
  const parapetGeo = new THREE.BoxGeometry(7.6, 1.8, 0.65);
  const porchGeo = new THREE.BoxGeometry(7.6, 0.25, 2.2);
  disposables.push(bodyGeo, parapetGeo, porchGeo);

  const body = new THREE.Mesh(bodyGeo, mat);
  body.position.y = height * 0.5;
  g.add(body);

  const parapet = new THREE.Mesh(parapetGeo, mats.darkTimber);
  parapet.position.set(0, height + 0.7, 3.0);
  g.add(parapet);

  const porch = new THREE.Mesh(porchGeo, mats.boardwalk);
  porch.position.set(0, 3.3, 4.1);
  g.add(porch);

  return g;
}

export function buildWildWestCourseWorld(
  level: WildWestLevel,
  assets: WildWestAssetLibrary,
  mats: WildWestMaterials,
  isSmartTv: boolean,
): WildWestCourseWorld {
  const levelConfig = WILD_WEST_LEVELS[level];
  const finishZ = levelConfig.finishZ;
  const totalLen = Math.abs(finishZ) + 90;
  const rand = mulberry32(level * 9137 + 421);

  const group = new THREE.Group();
  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  // Shared reusable obstacle geometries
  const flowerGeo = trackGeo(new THREE.OctahedronGeometry(0.16, 0));
  const railGeo = trackGeo(new THREE.BoxGeometry(8.2, 0.14, 0.16));
  const sparkGeo = trackGeo(new THREE.OctahedronGeometry(0.17, 0));
  const fuseGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.28, 5));
  const postTallGeo = trackGeo(new THREE.BoxGeometry(0.42, 4.1, 0.42));
  const beamTopGeo = trackGeo(new THREE.BoxGeometry(9.6, 0.36, 0.38));
  const signBoardGeo = trackGeo(new THREE.BoxGeometry(8.3, 1.48, 0.22));
  const chainGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.65, 5));
  const lanternGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.38, 0.28));
  const barrelFallbackGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.96, 10));
  const wagonBodyFallbackGeo = trackGeo(new THREE.BoxGeometry(2.1, 1.3, 3.6));
  const wagonCanopyGeo = trackGeo(
    new THREE.CylinderGeometry(1.06, 1.06, 3.2, 10, 1, false, 0, Math.PI),
  );
  wagonCanopyGeo.rotateZ(Math.PI / 2);
  wagonCanopyGeo.rotateY(Math.PI / 2);
  const wheelFallbackGeo = trackGeo(new THREE.TorusGeometry(0.46, 0.08, 6, 12));
  const mineRailTieGeo = trackGeo(new THREE.BoxGeometry(2.2, 0.08, 0.25));
  const mineRailBarGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.1, 6.2));
  const starGeo = trackGeo(createSheriffStarGeometry(0.45, 0.2, 0.14));
  const bigStarGeo = trackGeo(createSheriffStarGeometry(1.45, 0.65, 0.32));
  const tumbleRingGeo = trackGeo(new THREE.IcosahedronGeometry(0.56, 1));
  const boostPadGeo = trackGeo(new THREE.TorusGeometry(0.75, 0.16, 6, 14, Math.PI * 1.45));
  const boostPlateGeo = trackGeo(new THREE.CylinderGeometry(1.1, 1.15, 0.07, 14));

  // Sign board materials (front/back textured, sides dark wood)
  const makeSignMats = (tex: THREE.CanvasTexture): THREE.Material[] => {
    const faceMat = trackMat(
      isSmartTv
        ? new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff })
        : new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.72 }),
    );
    return [
      mats.darkTimber,
      mats.darkTimber,
      mats.darkTimber,
      mats.darkTimber,
      faceMat,
      faceMat,
    ];
  };
  const saloonSignMats = makeSignMats(mats.saloonSignTex);
  const wantedSignMats = makeSignMats(mats.wantedSignTex);
  const sheriffSignMats = makeSignMats(mats.sheriffSignTex);
  const startBannerMats = makeSignMats(mats.startBannerTex);
  const finishBannerMats = makeSignMats(mats.finishBannerTex);

  // -------------------------------------------------------------------------
  // 1. EXPANSIVE DESERT FLOOR + STRAIGHT 3-LANE DIRT ROAD + BOARDWALKS
  // -------------------------------------------------------------------------
  const staticGroundGroup = new THREE.Group();

  const desertGeo = trackGeo(new THREE.PlaneGeometry(340, totalLen + 180));
  desertGeo.rotateX(-Math.PI / 2);
  const desertMesh = new THREE.Mesh(desertGeo, mats.desertGround);
  desertMesh.position.set(0, -0.06, -totalLen * 0.5 + 30);
  desertMesh.receiveShadow = !isSmartTv;
  staticGroundGroup.add(desertMesh);

  // Main straight 3-lane dirt road (width 9.2m covers lanes -2.5, 0, +2.5 comfortably)
  const roadGeo = trackGeo(new THREE.PlaneGeometry(9.2, totalLen + 40));
  roadGeo.rotateX(-Math.PI / 2);
  const roadMesh = new THREE.Mesh(roadGeo, mats.roadDirt);
  roadMesh.position.set(0, 0.0, -totalLen * 0.5 + 20);
  roadMesh.receiveShadow = !isSmartTv;
  staticGroundGroup.add(roadMesh);

  // Raised wooden boardwalks lining the Town section (0% to 44% of course)
  const townEndZ = finishZ * 0.44;
  const townLen = Math.abs(townEndZ) + 28;
  const walkGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.24, townLen));
  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(walkGeo, mats.boardwalk);
    walk.position.set(side * 5.95, 0.12, townEndZ * 0.5 + 10);
    staticGroundGroup.add(walk);
  }

  // Timber road-edge curb rails extending through Frontier & Canyon sections
  const curbGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.22, totalLen));
  for (const side of [-1, 1]) {
    const curb = new THREE.Mesh(curbGeo, mats.darkTimber);
    curb.position.set(side * 4.75, 0.11, -totalLen * 0.5 + 22);
    staticGroundGroup.add(curb);
  }

  freezeStaticHierarchy(staticGroundGroup);
  group.add(staticGroundGroup);

  // -------------------------------------------------------------------------
  // 2. START & FINISH ARCHWAYS (REAL .3ds CityPortal "MONTAIN COUNTRY"!)
  // -------------------------------------------------------------------------
  const sceneryProps: WestSceneryProp[] = [];
  const cowboys: WildWestCowboyActor[] = [];

  const placeCowboy = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    worldZ: number,
    rotY: number,
    outfit: CowboyOutfitKey,
    pose: CowboyPoseKind,
    scale = 1.24,
    phase = 0,
  ) => {
    if (!assets.cowboyTemplate) return;
    const actor = spawnTinyCowboy(
      assets.cowboyTemplate,
      isSmartTv,
      outfit,
      pose,
      scale,
      phase,
      worldZ,
    );
    actor.root.position.set(x, y, z);
    actor.root.rotation.y = rotY;
    parent.add(actor.root);
    cowboys.push(actor);
  };

  const buildArchway = (z: number, bannerMats: THREE.Material[], isFinish: boolean): THREE.Group => {
    const arch = new THREE.Group();
    arch.position.set(0, 0, z);

    if (assets.cityPortal) {
      const portalMesh = new THREE.Mesh(assets.cityPortal, mats.cityPortalMat);
      portalMesh.scale.set(1.04, 1.04, 1.04);
      arch.add(portalMesh);
    } else {
      // Fallback timber Western archway
      const pL = new THREE.Mesh(postTallGeo, mats.darkTimber);
      pL.position.set(-4.9, 2.5, 0);
      pL.scale.set(1.4, 1.5, 1.4);
      const pR = pL.clone();
      pR.position.x = 4.9;
      const top = new THREE.Mesh(beamTopGeo, mats.darkTimber);
      top.position.set(0, 5.4, 0);
      top.scale.set(1.15, 1.4, 1.4);
      arch.add(pL, pR, top);
    }

    // At Start gate, let the real 3D "MONTAIN COUNTRY" sign shine cleanly when CityPortal is loaded!
    // At Finish gate (or fallback), mount the big celebratory banner cleanly above the beam.
    if (isFinish || !assets.cityPortal) {
      const banner = new THREE.Mesh(signBoardGeo, bannerMats);
      banner.position.set(0, isFinish ? 7.65 : 5.35, 0.35);
      banner.scale.set(0.95, 1.05, 1.0);
      arch.add(banner);
    }

    if (isFinish) {
      const stripeGeo = trackGeo(new THREE.PlaneGeometry(9.0, 1.4));
      stripeGeo.rotateX(-Math.PI / 2);
      const stripe = new THREE.Mesh(stripeGeo, mats.sheriffGold);
      stripe.position.set(0, 0.03, 0);
      arch.add(stripe);
    }

    group.add(arch);
    sceneryProps.push({ obj: arch, z });
    return arch;
  };

  buildArchway(-6.5, startBannerMats, false);
  const finishArch = buildArchway(finishZ, finishBannerMats, true);

  const finishStar = new THREE.Mesh(bigStarGeo, mats.sheriffGold);
  finishStar.position.set(0, 9.5, 0);
  finishArch.add(finishStar);

  // CASO 1: Sheriff (placa dorada + camisa azul) & Vaquero (camisa roja + chaleco) en la Salida
  placeCowboy(group, -5.55, 0.24, -5.2, -5.2, 0.55, 'sheriff', 'wave', 1.34, 0.0);
  placeCowboy(group, 5.55, 0.24, -5.2, -5.2, -0.55, 'vaquero', 'idle', 1.3, 1.4);

  // CASO 5: Comité de bienvenida celebrando en la Meta
  placeCowboy(finishArch, -5.4, 0.0, 2.2, finishZ + 2.2, 0.4, 'sheriff', 'cheer', 1.4, 0.2);
  placeCowboy(finishArch, 5.4, 0.0, 2.2, finishZ + 2.2, -0.4, 'vaquero', 'cheer', 1.4, 1.7);

  // Iconic sunny-yellow Capella (Chapel) crowning the horizon right behind the finish line!
  if (assets.buildings.capella) {
    const capellaMesh = new THREE.Mesh(assets.buildings.capella, mats.buildings.capella);
    capellaMesh.position.set(0, 0, finishZ - 16);
    capellaMesh.scale.setScalar(1.22);
    capellaMesh.updateMatrix();
    capellaMesh.matrixAutoUpdate = false;
    group.add(capellaMesh);
    sceneryProps.push({ obj: capellaMesh, z: finishZ - 16 });
  }

  // -------------------------------------------------------------------------
  // 3. ROADSIDE WESTERN TOWN BUILDINGS & FESTIVE BUNTING (REAL .3ds + PNG ATLASES!)
  // -------------------------------------------------------------------------
  // Ordered to recreate the iconic colorful skyline from the reference town right from the start!
  const leftPalette: { key: WildWestBuildingKey; extraX: number }[] = [
    { key: 'prison', extraX: 11.4 },
    { key: 'sheriff', extraX: 11.2 },
    { key: 'hotel', extraX: 12.2 },
    { key: 'store', extraX: 11.2 },
    { key: 'blacksmith', extraX: 11.4 },
    { key: 'capella', extraX: 12.4 },
    { key: 'gravedigger', extraX: 11.4 },
  ];
  const rightPalette: { key: WildWestBuildingKey; extraX: number }[] = [
    { key: 'restaurant', extraX: 11.6 },
    { key: 'saloon', extraX: 11.6 },
    { key: 'bank', extraX: 12.0 },
    { key: 'hotel', extraX: 12.2 },
    { key: 'store', extraX: 11.2 },
    { key: 'sheriff', extraX: 11.2 },
    { key: 'saloon', extraX: 11.6 },
  ];

  // Zone 1: Western Main Street (0% to 44% of finishZ) — colorful buildings on both sides!
  const buildingSpacing = isSmartTv ? 18.0 : 14.2;
  let leftIdx = 0;
  let rightIdx = 0;
  for (let z = -15; z > townEndZ; z -= buildingSpacing) {
    for (const side of [-1, 1]) {
      const spec =
        side === -1
          ? leftPalette[leftIdx++ % leftPalette.length]
          : rightPalette[rightIdx++ % rightPalette.length];
      const geo = assets.buildings[spec.key];
      const mat = mats.buildings[spec.key];
      let bObj: THREE.Object3D;
      if (geo) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = false;
        mesh.receiveShadow = !isSmartTv;
        bObj = mesh;
      } else {
        bObj = createFallbackBuilding(mat, mats, 7.5 + ((leftIdx + rightIdx) % 3) * 1.4, ownedGeometries);
      }
      const jitterZ = (rand() - 0.5) * 1.8;
      bObj.position.set(side * spec.extraX, 0, z + jitterZ);
      // Every building geometry has its front facade aligned to +Z -> rotate inward toward the street!
      bObj.rotation.y = side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      bObj.updateMatrix();
      bObj.matrixAutoUpdate = false;
      group.add(bObj);
      sceneryProps.push({ obj: bObj, z: z + jitterZ });

      // CASO 2: Vecinos y vaqueros en las aceras de madera del pueblo (alternando saludos e idle)
      const shouldSpawnNpc = isSmartTv ? leftIdx + rightIdx <= 6 && (leftIdx + rightIdx) % 2 === 0 : (leftIdx + rightIdx) % 2 === 1;
      if (shouldSpawnNpc && assets.cowboyTemplate) {
        const npcZ = z + jitterZ + 2.8;
        const npcPose: CowboyPoseKind = (leftIdx + rightIdx) % 4 === 0 ? 'wave' : 'idle';
        const npcOutfit: CowboyOutfitKey = (leftIdx + rightIdx) % 3 === 0 ? 'sheriff' : 'vaquero';
        placeCowboy(
          group,
          side * 5.65,
          0.24,
          npcZ,
          npcZ,
          side === -1 ? Math.PI * 0.42 : -Math.PI * 0.42,
          npcOutfit,
          npcPose,
          1.24,
          (leftIdx + rightIdx) * 0.9,
        );
      }
    }
  }

  // Festive overhead Party Decora bunting flags strung across the Western Main Street!
  if (assets.partyDecora) {
    const partyStep = isSmartTv ? 46 : 36;
    for (let z = -28; z > townEndZ + 12; z -= partyStep) {
      const bunting = new THREE.Mesh(assets.partyDecora, mats.partyDecoraMat);
      bunting.position.set(0, 4.9, z);
      bunting.updateMatrix();
      bunting.matrixAutoUpdate = false;
      group.add(bunting);
      sceneryProps.push({ obj: bunting, z });
    }
  }

  // Zone 2: Frontier Prairie (44% to 74%) — Windmills, Water Towers, Stylized Desert Trees
  const prairieEndZ = finishZ * 0.74;
  let landmarkIdx = 0;
  for (let z = townEndZ - 14; z > prairieEndZ; z -= isSmartTv ? 26 : 20) {
    const side = landmarkIdx % 2 === 0 ? -1 : 1;
    const isWindmill = landmarkIdx % 2 === 0;
    const key: WildWestBuildingKey = isWindmill ? 'windmill' : 'watertower';
    const geo = assets.buildings[key];
    const mat = mats.buildings[key];
    let obj: THREE.Object3D;
    if (geo) {
      obj = new THREE.Mesh(geo, mat);
    } else {
      obj = createFallbackBuilding(mat, mats, 9.5, ownedGeometries);
    }
    obj.position.set(side * (12.5 + rand() * 3.5), 0, z);
    obj.rotation.y = side * 0.4 + (rand() - 0.5) * 0.5;
    obj.updateMatrix();
    obj.matrixAutoUpdate = false;
    group.add(obj);
    sceneryProps.push({ obj, z });

    // Opposite side stylized green-canopy desert tree (Tree.png!)
    if (assets.tree) {
      const tMesh = new THREE.Mesh(assets.tree, mats.treeMat);
      tMesh.position.set(-side * (11 + rand() * 5), 0, z - 6);
      tMesh.rotation.y = rand() * Math.PI * 2;
      tMesh.updateMatrix();
      tMesh.matrixAutoUpdate = false;
      group.add(tMesh);
      sceneryProps.push({ obj: tMesh, z: z - 6 });
    }
    landmarkIdx++;
  }

  // -------------------------------------------------------------------------
  // 4. INSTANCED DESERT SCENERY (CACTI + CANYON ROCKS + RANCH FENCE POSTS)
  //    Single draw call per geometry type — super lightweight on Smart TV!
  // -------------------------------------------------------------------------
  const dummy = new THREE.Object3D();

  // Instanced roadside desert saguaros (real Cactus.png!)
  const cactusGeo = assets.cacti[0] ?? trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 1.8, 7));
  const cactusCount = isSmartTv ? 54 : 96;
  const instCacti = new THREE.InstancedMesh(cactusGeo, mats.cactusGreen, cactusCount);
  for (let i = 0; i < cactusCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -10 - (i / cactusCount) * (Math.abs(finishZ) + 20);
    // Keep cacti further out in Town section so they don't clip buildings
    const inTown = z > townEndZ;
    const xDist = inTown ? 20 + rand() * 24 : 7.8 + rand() * 26;
    const sc = 1.3 + rand() * 1.45;
    dummy.position.set(side * xDist, 0, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(sc, sc * (0.9 + rand() * 0.35), sc);
    dummy.updateMatrix();
    instCacti.setMatrixAt(i, dummy.matrix);
  }
  instCacti.instanceMatrix.needsUpdate = true;
  instCacti.frustumCulled = false;
  group.add(instCacti);

  // Instanced canyon boulders & mesas (warm Rock02.png + cool grey Rock01.png!)
  const rockGeoBrown = assets.rocks[1] ?? assets.rocks[0] ?? trackGeo(new THREE.DodecahedronGeometry(2.6, 0));
  const rockGeoGrey = assets.rocks[0] ?? rockGeoBrown;
  const rockCount = isSmartTv ? 48 : 84;
  const instRocksBrown = new THREE.InstancedMesh(rockGeoBrown, mats.canyonRock, rockCount);
  for (let i = 0; i < rockCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const t = i / rockCount;
    const z = -8 - t * (Math.abs(finishZ) + 40);
    const inCanyon = z < prairieEndZ;
    const xDist = inCanyon ? 9.5 + rand() * 24 : 23 + rand() * 42;
    const sx = (inCanyon ? 1.5 : 1.1) + rand() * 2.2;
    const sy = (inCanyon ? 1.8 : 0.9) + rand() * 2.5;
    const sz = 1.2 + rand() * 2.0;
    dummy.position.set(side * xDist, -0.35, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    instRocksBrown.setMatrixAt(i, dummy.matrix);
  }
  instRocksBrown.instanceMatrix.needsUpdate = true;
  instRocksBrown.frustumCulled = false;
  group.add(instRocksBrown);

  const rockGreyCount = isSmartTv ? 18 : 34;
  const instRocksGrey = new THREE.InstancedMesh(rockGeoGrey, mats.canyonRockGrey, rockGreyCount);
  for (let i = 0; i < rockGreyCount; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const z = -22 - (i / rockGreyCount) * (Math.abs(finishZ) + 30);
    const inCanyon = z < prairieEndZ;
    const xDist = inCanyon ? 13 + rand() * 22 : 28 + rand() * 36;
    const s = 1.0 + rand() * 1.9;
    dummy.position.set(side * xDist, -0.3, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.85 + rand() * 0.7), s);
    dummy.updateMatrix();
    instRocksGrey.setMatrixAt(i, dummy.matrix);
  }
  instRocksGrey.instanceMatrix.needsUpdate = true;
  instRocksGrey.frustumCulled = false;
  group.add(instRocksGrey);

  // Instanced frontier wooden fence posts outside the Prairie & Canyon stretches
  const fencePostGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.3, 0.18));
  const postPairs = isSmartTv ? 32 : 52;
  const instPosts = new THREE.InstancedMesh(fencePostGeo, mats.darkTimber, postPairs * 2);
  let pIdx = 0;
  for (let i = 0; i < postPairs; i++) {
    const z = townEndZ - 4 - (i / postPairs) * Math.abs(finishZ - townEndZ);
    for (const side of [-1, 1]) {
      dummy.position.set(side * 5.65, 0.65, z);
      dummy.rotation.set((rand() - 0.5) * 0.08, 0, (rand() - 0.5) * 0.08);
      dummy.scale.set(1, 0.9 + rand() * 0.25, 1);
      dummy.updateMatrix();
      instPosts.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  instPosts.instanceMatrix.needsUpdate = true;
  instPosts.frustumCulled = false;
  group.add(instPosts);

  // -------------------------------------------------------------------------
  // 5. OBSTACLES GENERATOR (CACTUS, TNT BARRELS, SALOON SIGNS, WAGONS, TUMBLEWEEDS)
  // -------------------------------------------------------------------------
  const hazards: WestHazard[] = [];
  const tumbleweeds: WestTumbleweed[] = [];
  const boostPads: WestBoostPad[] = [];
  const stars: WestStarCollectible[] = [];
  const checkpoints: WestCheckpoint[] = [];

  const addStarArc = (laneIdx: number, centerZ: number, overObstacle: boolean) => {
    const x = WEST_LANE_X[laneIdx];
    const offsets = overObstacle ? [-2.4, 0, 2.4] : [-3.2, -1.6, 0, 1.6];
    for (const dz of offsets) {
      const y = overObstacle ? (dz === 0 ? 2.15 : 1.35) : 1.05;
      const m = new THREE.Mesh(starGeo, mats.sheriffGold);
      m.position.set(x, y, centerZ + dz);
      group.add(m);
      stars.push({
        mesh: m,
        x,
        y,
        z: centerZ + dz,
        collectedByP1: false,
        collectedByP2: false,
      });
    }
  };

  const spawnCactusRow = (z: number, idx: number) => {
    const root = new THREE.Group();
    root.position.set(0, 0, z);

    // Low wooden ranch warning rail tying the 3-lane cactus barrier visually
    const rail = new THREE.Mesh(railGeo, mats.darkTimber);
    rail.position.set(0, 0.34, 0);
    root.add(rail);

    for (let l = 0; l < 3; l++) {
      const cGeo = assets.cacti.length > 0 ? assets.cacti[(idx + l) % assets.cacti.length] : null;
      const cactus = cGeo
        ? new THREE.Mesh(cGeo, mats.cactusGreen)
        : createFallbackCactusMesh(mats, ownedGeometries);
      cactus.position.set(WEST_LANE_X[l], 0, 0);
      // Keep track cactus compact (~0.95m tall) so kids jump cleanly over it!
      if (cGeo) {
        cactus.scale.set(0.62, 0.62, 0.62);
      } else {
        cactus.scale.set(0.85, 0.85, 0.85);
      }
      cactus.rotation.y = (l * 1.1 + idx) % (Math.PI * 2);
      root.add(cactus);

      // Bright yellow desert bloom on top for vivid silhouette contrast
      const flower = new THREE.Mesh(flowerGeo, mats.cactusFlower);
      flower.position.set(WEST_LANE_X[l], 1.0, 0);
      root.add(flower);
    }

    group.add(root);
    hazards.push({
      id: `cactus-${idx}`,
      kind: 'cactus-jump',
      z,
      baseZ: z,
      lanes: [0, 1, 2],
      halfDepth: 0.72,
      mesh: root,
    });

    // Rewarding arc of Sheriff Stars over the jump
    addStarArc(idx % 3, z, true);
  };

  const spawnTntRow = (z: number, idx: number) => {
    const root = new THREE.Group();
    root.position.set(0, 0, z);
    const sparks: THREE.Mesh[] = [];

    for (let l = 0; l < 3; l++) {
      const bGeo = assets.barrel ?? barrelFallbackGeo;
      const barrel = new THREE.Mesh(bGeo, mats.tntBarrel);
      barrel.position.set(WEST_LANE_X[l], assets.barrel ? 0 : 0.48, 0);
      if (assets.barrel) {
        barrel.scale.set(0.85, 0.84, 0.85);
      }
      root.add(barrel);

      // Sizzling fuse + glowing spark on top of each TNT barrel
      const fuse = new THREE.Mesh(fuseGeo, mats.darkTimber);
      fuse.position.set(WEST_LANE_X[l], 1.05, 0);
      fuse.rotation.z = 0.25;
      root.add(fuse);

      const spark = new THREE.Mesh(sparkGeo, mats.fuseSpark);
      spark.position.set(WEST_LANE_X[l] + 0.06, 1.24, 0);
      root.add(spark);
      sparks.push(spark);
    }

    group.add(root);
    hazards.push({
      id: `tnt-${idx}`,
      kind: 'tnt-jump',
      z,
      baseZ: z,
      lanes: [0, 1, 2],
      halfDepth: 0.74,
      mesh: root,
      sparks,
    });

    addStarArc((idx + 1) % 3, z, true);
  };

  const spawnSaloonSign = (z: number, idx: number) => {
    const root = new THREE.Group();
    root.position.set(0, 0, z);

    // Timber frontier posts on left & right of road
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postTallGeo, mats.darkTimber);
      post.position.set(side * 4.65, 2.05, 0);
      root.add(post);

      // Warm lantern hanging from each side post
      const lantern = new THREE.Mesh(lanternGeo, mats.fuseSpark);
      lantern.position.set(side * 4.2, 3.35, 0.25);
      root.add(lantern);
    }

    const topBeam = new THREE.Mesh(beamTopGeo, mats.darkTimber);
    topBeam.position.set(0, 3.92, 0);
    root.add(topBeam);

    // Hanging signboard pivot at top beam so it sways gently in the desert wind
    const swingPivot = new THREE.Group();
    swingPivot.position.set(0, 3.72, 0);

    for (const cx of [-3.3, 3.3]) {
      const chain = new THREE.Mesh(chainGeo, mats.rustIron);
      chain.position.set(cx, -0.34, 0);
      swingPivot.add(chain);
    }

    const signVariant = idx % 3;
    const signMats =
      signVariant === 0 ? saloonSignMats : signVariant === 1 ? wantedSignMats : sheriffSignMats;
    const board = new THREE.Mesh(signBoardGeo, signMats);
    // Board bottom edge sits at y = 3.72 - 1.62 - 0.74 = 1.36m -> ducks pass right underneath!
    board.position.set(0, -1.62, 0);
    swingPivot.add(board);

    root.add(swingPivot);
    group.add(root);

    hazards.push({
      id: `saloon-${idx}`,
      kind: 'saloon-duck',
      z,
      baseZ: z,
      lanes: [0, 1, 2],
      halfDepth: 0.85,
      mesh: root,
      swingBoard: swingPivot,
    });
  };

  const spawnWagonOrMineCart = (z: number, idx: number, inCanyon: boolean) => {
    const root = new THREE.Group();
    root.position.set(0, 0, z);
    const wheels: THREE.Object3D[] = [];

    // Level 1 blocks 1 lane (occasionally 2 late); Level 2-3 mix 1 and 2 blocked lanes
    const blockTwo =
      (level === 3 && idx % 2 === 0) ||
      (level === 2 && idx % 3 === 1) ||
      (level === 1 && idx % 4 === 3);

    let blockedLanes: number[];
    let openLane: number;
    if (blockTwo) {
      openLane = idx % 3;
      blockedLanes = [0, 1, 2].filter((l) => l !== openLane);
    } else {
      const blocked = idx % 3;
      blockedLanes = [blocked];
      openLane = blocked === 1 ? (idx % 2 === 0 ? 0 : 2) : 1;
    }

    for (const lane of blockedLanes) {
      const vehicle = new THREE.Group();
      vehicle.position.set(WEST_LANE_X[lane], 0, 0);

      if (inCanyon && assets.mineBuggy) {
        // Mine Cart on wooden track ties!
        const cart = new THREE.Mesh(assets.mineBuggy, mats.woodPropMat);
        cart.position.y = 0.14;
        vehicle.add(cart);

        // Glowing gold nugget mound inside the mine cart
        const goldMound = new THREE.Mesh(flowerGeo, mats.sheriffGold);
        goldMound.scale.set(3.2, 2.2, 3.8);
        goldMound.position.set(0, 1.05, 0);
        vehicle.add(goldMound);

        // Short mine rail under the cart
        for (const rx of [-0.68, 0.68]) {
          const bar = new THREE.Mesh(mineRailBarGeo, mats.rustIron);
          bar.position.set(rx, 0.05, 0);
          vehicle.add(bar);
        }
        for (let tz = -2.4; tz <= 2.4; tz += 1.2) {
          const tie = new THREE.Mesh(mineRailTieGeo, mats.darkTimber);
          tie.position.set(0, 0.04, tz);
          vehicle.add(tie);
        }
      } else {
        // Classic Wild West Covered Wagon / Stagecoach using real .3ds Buggy + Whell!
        if (assets.buggy) {
          const buggyMesh = new THREE.Mesh(assets.buggy, mats.wagonWood);
          buggyMesh.position.y = 0.42;
          vehicle.add(buggyMesh);
        } else {
          const body = new THREE.Mesh(wagonBodyFallbackGeo, mats.wagonWood);
          body.position.y = 1.05;
          vehicle.add(body);
        }

        // Cream canvas covered-wagon canopy hoop so it reads unmistakably from far away!
        const canopy = new THREE.Mesh(wagonCanopyGeo, mats.wagonCloth);
        canopy.position.set(0, 1.52, 0);
        vehicle.add(canopy);

        // CASO 3: Conductor vaquero (pañuelo turquesa + chaleco oscuro) al frente de la carreta!
        if (assets.cowboyTemplate && (!isSmartTv || idx % 2 === 0)) {
          placeCowboy(vehicle, 0, 0.72, 1.48, z, 0, 'conductor', 'driver', 0.96, idx * 1.1);
        }

        // 4 spinning wooden wagon wheels
        const wGeo = assets.wheel ?? wheelFallbackGeo;
        for (const wx of [-1.08, 1.08]) {
          for (const wz of [-1.15, 1.15]) {
            const wPivot = new THREE.Group();
            wPivot.position.set(wx, 0.52, wz);
            const wMesh = new THREE.Mesh(wGeo, mats.woodPropMat);
            if (!assets.wheel) {
              wMesh.rotation.y = Math.PI / 2;
            } else {
              wMesh.position.y = -0.52;
            }
            wPivot.add(wMesh);
            vehicle.add(wPivot);
            wheels.push(wPivot);
          }
        }
      }

      root.add(vehicle);
    }

    // Some wagons in Prairie & Canyon roll gently toward the player!
    const rollsTowardPlayer = !blockTwo && z < finishZ * 0.35 && idx % 2 === 0;
    const moveSpeed = rollsTowardPlayer ? (level === 1 ? 2.2 : level === 2 ? 3.2 : 4.2) : 0;

    group.add(root);
    hazards.push({
      id: `wagon-${idx}`,
      kind: 'wagon-dodge',
      z,
      baseZ: z,
      lanes: blockedLanes,
      halfDepth: inCanyon ? 1.45 : 1.95,
      mesh: root,
      wheels,
      moveSpeed,
    });

    // Guide Sheriff Stars along the open safe lane!
    addStarArc(openLane, z, false);
  };

  // Place balanced, rhythmic obstacle sequence along the entire 1-minute straight track!
  const obstacleStep = level === 1 ? 22.5 : level === 2 ? 20.5 : 18.8;
  const pattern: WestHazardKind[] = [
    'cactus-jump',
    'saloon-duck',
    'wagon-dodge',
    'tnt-jump',
    'wagon-dodge',
    'saloon-duck',
    'cactus-jump',
    'tnt-jump',
  ];

  let hIdx = 0;
  for (let z = -26; z > finishZ + 26; z -= obstacleStep) {
    const inCanyon = z < prairieEndZ;
    const kind = pattern[hIdx % pattern.length];

    if (kind === 'cactus-jump') {
      spawnCactusRow(z, hIdx);
    } else if (kind === 'tnt-jump') {
      spawnTntRow(z, hIdx);
    } else if (kind === 'saloon-duck') {
      spawnSaloonSign(z, hIdx);
    } else {
      spawnWagonOrMineCart(z, hIdx, inCanyon);
    }

    // Add a fun rolling Tumbleweed in open gaps between obstacles (Prairie & Canyon!)
    if (hIdx % 3 === 1 && z < -60 && z > finishZ + 40) {
      const twGroup = new THREE.Group();
      const twMesh = new THREE.Mesh(tumbleRingGeo, mats.tumbleweed);
      twMesh.position.y = 0.56;
      twGroup.add(twMesh);
      const twZ = z - obstacleStep * 0.5;
      twGroup.position.set(0, 0, twZ);
      group.add(twGroup);
      tumbleweeds.push({
        mesh: twGroup,
        z: twZ,
        baseX: 0,
        phase: hIdx * 1.37,
        speed: 1.55 + level * 0.25,
        amplitude: 3.1,
      });
    }

    // Add Horseshoe Turbo Pads every ~4 obstacles in a clear lane
    if (hIdx % 4 === 2 && z > finishZ + 50) {
      const padZ = z - obstacleStep * 0.48;
      const padLane = (hIdx + 1) % 3;
      const padX = WEST_LANE_X[padLane];
      const padGroup = new THREE.Group();
      padGroup.position.set(padX, 0.04, padZ);

      const plate = new THREE.Mesh(boostPlateGeo, mats.darkTimber);
      padGroup.add(plate);

      const horseshoe = new THREE.Mesh(boostPadGeo, mats.turboGlow);
      horseshoe.rotation.x = -Math.PI / 2;
      horseshoe.rotation.z = -Math.PI * 0.22;
      horseshoe.position.y = 0.08;
      padGroup.add(horseshoe);

      group.add(padGroup);
      boostPads.push({
        x: padX,
        z: padZ,
        radius: 1.4,
        mesh: padGroup,
      });
    }

    hIdx++;
  }

  // -------------------------------------------------------------------------
  // 6. FRONTIER CHECKPOINT GATES (AT 35% & 70% OF THE 1-MINUTE RUN)
  // -------------------------------------------------------------------------
  const cpDefs = [
    { z: Math.round(finishZ * 0.38), label: '🌵 ¡PRADERA DEL OESTE!' },
    { z: Math.round(finishZ * 0.72), label: '⛏️ ¡CAÑÓN DE LA MINA!' },
  ];
  for (const cp of cpDefs) {
    const cpGroup = new THREE.Group();
    cpGroup.position.set(0, 0, cp.z);
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(postTallGeo, mats.darkTimber);
      pole.position.set(side * 4.8, 2.05, 0);
      cpGroup.add(pole);

      const starTop = new THREE.Mesh(starGeo, mats.sheriffGold);
      starTop.position.set(side * 4.8, 4.35, 0);
      starTop.scale.setScalar(1.35);
      cpGroup.add(starTop);
    }
    group.add(cpGroup);
    checkpoints.push({ z: cp.z, label: cp.label, mesh: cpGroup });
    sceneryProps.push({ obj: cpGroup, z: cp.z });

    // CASO 4: Sheriff vigilante animando en cada punto de control
    placeCowboy(cpGroup, 5.75, 0, 0.6, cp.z + 0.6, -0.5, 'sheriff', 'cheer', 1.32, cp.z * 0.03);
  }

  return {
    level,
    levelConfig,
    group,
    hazards,
    tumbleweeds,
    boostPads,
    stars,
    checkpoints,
    sceneryProps,
    cowboys,
    finishStar,
    finishZ,
    dispose: () => {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
    },
  };
}
