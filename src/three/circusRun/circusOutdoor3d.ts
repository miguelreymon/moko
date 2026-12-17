import * as THREE from 'three';
import { createCartoonMaterial, freezeStaticHierarchy } from '../../utils/tvPerformance';

export type CircusAnimalKind = 'lion' | 'elephant' | 'tiger' | 'monkey';

export interface CatchPieTarget {
  root: THREE.Group;
  ring: THREE.Mesh;
  pieBody: THREE.Group;
  x: number;
  y: number;
  z: number;
  active: boolean;
  age: number;
}

export interface ThrownPieProjectile {
  root: THREE.Group;
  active: boolean;
  t: number;
  duration: number;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface BossExplosionRig {
  root: THREE.Group;
  shockRing: THREE.Mesh;
  creamCore: THREE.Mesh;
  stars: THREE.Mesh[];
}

export interface PieBattleRig {
  root: THREE.Group;
  leftGlove: THREE.Group;
  rightGlove: THREE.Group;
  catchPies: CatchPieTarget[];
  thrownPies: ThrownPieProjectile[];
  explosion: BossExplosionRig;
}

export interface AnimalCageInstance {
  root: THREE.Group;
  animalKind: CircusAnimalKind;
  animalGroup: THREE.Group;
  side: -1 | 1;
}

export type OutdoorObstacleKind = 'hurdle' | 'bunting-bar' | 'hay-barrel';

export interface OutdoorObstacle {
  root: THREE.Group;
  spinPart: THREE.Object3D;
  kind: OutdoorObstacleKind;
  lane: -1 | 0 | 1;
  z: number;
  speed: number;
  active: boolean;
  resolved: boolean;
}

export interface GiantTrampolineRig {
  root: THREE.Group;
  padGroup: THREE.Group;
  starMesh: THREE.Mesh;
}

export interface AmbushClownRig {
  root: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  head: THREE.Group;
}

export interface SkyTightropeRig {
  root: THREE.Group;
  farTowerZ: number;
  heightY: number;
  finishArch: THREE.Group;
  ambushClown: AmbushClownRig;
  clouds: THREE.Group[];
}

export interface CircusOutdoorExtensions {
  pieBattle: PieBattleRig;
  outdoorRoot: THREE.Group;
  outdoorChunks: THREE.Group[];
  outdoorChunkLength: number;
  animalCages: AnimalCageInstance[];
  outdoorObstacles: OutdoorObstacle[];
  trampoline: GiantTrampolineRig;
  skyTightrope: SkyTightropeRig;
  setProceduralSceneryVisible: (show: boolean) => void;
  dispose: () => void;
}

/**
 * Builds all 3D set-pieces for Acts 2-6 of El Gran Circo Loco 3D:
 * - Act 2: SuperPortero-style dual gloves, catchable pies, flying pies & Boss Mega-Explosion
 * - Act 4: Sunlit Outdoor Circus Menagerie (caged Lion, Elephant, Tiger & Monkey + outdoor obstacles)
 * - Act 5: Colossal Circus Trampoline ("Colchoneta Gigante") super-jump
 * - Act 6: Vertigo Sky-High Tower-to-Tower Tightrope (28m high above miniature circus grounds!)
 */
export function buildCircusOutdoorExtensions(lowMemory: boolean): CircusOutdoorExtensions {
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

  // Shared Vibrant Matte Palette (no blinding glare on obstacles, pies, trampoline, or tightrope in 4K)
  const makeMatteMat = (params: THREE.MeshStandardMaterialParameters) => {
    const mat = createCartoonMaterial({
      ...params,
      roughness: Math.max(params.roughness ?? 0.7, 0.85),
      metalness: Math.min(params.metalness ?? 0, 0.04),
    });
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.envMapIntensity = 0.08;
    }
    return trackMat(mat);
  };

  const matRed = makeMatteMat({ color: 0xef4444, roughness: 0.86 });
  const matBlue = makeMatteMat({ color: 0x2563eb, roughness: 0.86 });
  const matYellow = makeMatteMat({ color: 0xeab308, roughness: 0.84 });
  const matOrange = makeMatteMat({ color: 0xf97316, roughness: 0.86 });
  const matWhite = makeMatteMat({ color: 0xf1f5f9, roughness: 0.9 });
  const matCream = makeMatteMat({ color: 0xfef3c7, roughness: 0.9 });
  const matCyan = makeMatteMat({ color: 0x06b6d4, roughness: 0.86 });
  const matPurple = makeMatteMat({ color: 0x9333ea, roughness: 0.86 });
  const matGreen = makeMatteMat({ color: 0x22c55e, roughness: 0.88 });
  const matLeafDark = makeMatteMat({ color: 0x15803d, roughness: 0.9 });
  const matGrass = makeMatteMat({ color: 0x4ade80, roughness: 0.94 });
  const matPath = makeMatteMat({ color: 0xfde68a, roughness: 0.92 });
  const matWood = makeMatteMat({ color: 0x92400e, roughness: 0.9 });
  const matDark = makeMatteMat({ color: 0x1e293b, roughness: 0.9 });
  const matElephant = makeMatteMat({ color: 0x64748b, roughness: 0.88 });
  const matLionBody = makeMatteMat({ color: 0xf59e0b, roughness: 0.88 });
  const matLionMane = makeMatteMat({ color: 0xb45309, roughness: 0.9 });
  const matMonkey = makeMatteMat({ color: 0x78350f, roughness: 0.9 });
  const matGoldGlow = makeMatteMat({ color: 0xeab308, roughness: 0.84 });
  const matPinkGlow = makeMatteMat({ color: 0xec4899, roughness: 0.84 });

  // Helper: build a chunky cartoon cream pie mesh group
  const pieTinGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.32, 0.14, 14));
  const pieCreamGeo = trackGeo(new THREE.SphereGeometry(0.38, 12, 10));
  const pieCherryGeo = trackGeo(new THREE.SphereGeometry(0.11, 8, 8));

  const makeCartoonPie = (scale = 1): THREE.Group => {
    const g = new THREE.Group();
    const tin = new THREE.Mesh(pieTinGeo, matCyan);
    tin.rotation.x = Math.PI * 0.5;
    const cream = new THREE.Mesh(pieCreamGeo, matWhite);
    cream.scale.set(1, 1, 0.58);
    cream.position.z = 0.08;
    const cherry = new THREE.Mesh(pieCherryGeo, matRed);
    cherry.position.z = 0.28;
    g.add(tin, cream, cherry);
    g.scale.setScalar(scale);
    return g;
  };

  // ===========================================================================
  // 1. ACT 2 — PIE BATTLE RIG (SuperPortero-style Gloves + Pies + Boss Explosion)
  // ===========================================================================
  const pieBattleRoot = new THREE.Group();
  pieBattleRoot.visible = false;

  const makeGlove = (mainMat: THREE.Material, cuffMat: THREE.Material, side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    const palm = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), mainMat);
    palm.scale.set(1.05, 1.15, 0.55);
    const cuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.2, 0.22, 0.22, 10)), cuffMat);
    cuff.position.set(0, -0.32, 0);
    const thumb = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 8, 8)), matWhite);
    thumb.position.set(-side * 0.26, -0.02, 0.06);
    const starBadge = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.1, 0)), matYellow);
    starBadge.position.set(0, 0.02, 0.16);
    g.add(palm, cuff, thumb, starBadge);
    g.visible = false;
    return g;
  };

  const leftGlove = makeGlove(matRed, matYellow, -1);
  const rightGlove = makeGlove(matBlue, matYellow, 1);
  pieBattleRoot.add(leftGlove, rightGlove);

  // 4 Catchable floating cream pies positioned in the glove-reach plane (z = -2.8)
  const catchPies: CatchPieTarget[] = [];
  const ringGeo = trackGeo(new THREE.TorusGeometry(0.56, 0.06, 8, 20));
  for (let i = 0; i < 4; i++) {
    const root = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, matGoldGlow);
    ring.userData.__noOutline = true;
    const pieBody = makeCartoonPie(1.05);
    root.add(ring, pieBody);
    root.visible = false;
    pieBattleRoot.add(root);
    catchPies.push({
      root,
      ring,
      pieBody,
      x: 0,
      y: 1.7,
      z: -2.8,
      active: false,
      age: 0,
    });
  }

  // 5 Flying thrown pie projectiles arcing into Giant Pomni!
  const thrownPies: ThrownPieProjectile[] = [];
  for (let i = 0; i < 5; i++) {
    const root = makeCartoonPie(1.35);
    root.visible = false;
    pieBattleRoot.add(root);
    thrownPies.push({
      root,
      active: false,
      t: 0,
      duration: 0.52,
      startX: 0,
      startY: 1.6,
      startZ: -2.8,
      targetX: 0,
      targetY: 6.5,
      targetZ: -22,
    });
  }

  // Boss Mega-Explosion Rig (expanding golden shockwave + cream blast + cartoon stars!)
  const expRoot = new THREE.Group();
  expRoot.visible = false;
  const shockRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.5, 0.45, 10, 26)), matGoldGlow);
  shockRing.userData.__noOutline = true;
  const creamCore = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.2, 14, 12)), matWhite);
  creamCore.userData.__noOutline = true;
  expRoot.add(shockRing, creamCore);

  const expStars: THREE.Mesh[] = [];
  const expStarGeo = trackGeo(new THREE.OctahedronGeometry(0.85, 0));
  const expMats = [matGoldGlow, matPinkGlow, matRed, matCyan, matYellow];
  for (let s = 0; s < 14; s++) {
    const st = new THREE.Mesh(expStarGeo, expMats[s % expMats.length]);
    st.userData.__noOutline = true;
    expRoot.add(st);
    expStars.push(st);
  }
  pieBattleRoot.add(expRoot);

  const pieBattle: PieBattleRig = {
    root: pieBattleRoot,
    leftGlove,
    rightGlove,
    catchPies,
    thrownPies,
    explosion: {
      root: expRoot,
      shockRing,
      creamCore,
      stars: expStars,
    },
  };

  // ===========================================================================
  // 2. ACT 4 — SUNLIT OUTDOOR CIRCUS MENAGERIE (Animals in Cages + Fairground)
  // ===========================================================================
  const outdoorRoot = new THREE.Group();
  outdoorRoot.visible = false;

  // Vast open sunlit green meadow floor (no indoor walls — open natural horizon!)
  const vastMeadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(240, 280)), matGrass);
  vastMeadow.rotation.x = -Math.PI * 0.5;
  vastMeadow.position.set(0, -0.22, -60);
  vastMeadow.userData.__noOutline = true;
  outdoorRoot.add(vastMeadow);

  // Distant Big Top Circus Tent behind the player (shows you blasted OUT of the tent!)
  const exitTent = new THREE.Group();
  exitTent.position.set(0, 0, 26);
  const tentDome = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(14, 12, 12)), matRed);
  tentDome.position.set(0, 12, 0);
  const tentWall = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(13.5, 14, 7, 12)), matCream);
  tentWall.position.set(0, 3.5, 0);
  const tentFlag = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.9, 2.6, 4)), matYellow);
  tentFlag.position.set(0, 18.8, 0);
  exitTent.add(tentDome, tentWall, tentFlag);
  freezeStaticHierarchy(exitTent, true);
  outdoorRoot.add(exitTent);

  // Composite 3-12 part Circus Animals inside vintage red-and-gold Circus Wagons!
  const makeCircusAnimal = (kind: CircusAnimalKind): THREE.Group => {
    const a = new THREE.Group();
    if (kind === 'lion') {
      // Tawny Lion with big fluffy mane + snout + tufted tail
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 1.05, 1.9)), matLionBody);
      body.position.set(0, 0.95, 0);
      const mane = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.88, 0)), matLionMane);
      mane.position.set(0, 1.55, 0.85);
      const face = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.56, 10, 8)), matLionBody);
      face.position.set(0, 1.55, 1.2);
      const snout = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 8, 8)), matCream);
      snout.position.set(0, 1.42, 1.65);
      const nose = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), matDark);
      nose.position.set(0, 1.5, 1.84);
      a.add(body, mane, face, snout, nose);
      for (const sx of [-0.42, 0.42]) {
        const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 8, 8)), matLionBody);
        ear.position.set(sx, 2.08, 1.05);
        const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.09, 6, 6)), matDark);
        eye.position.set(sx * 0.58, 1.68, 1.66);
        a.add(ear, eye);
        for (const sz of [-0.62, 0.62]) {
          const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.16, 0.72, 8)), matLionBody);
          leg.position.set(sx, 0.36, sz);
          a.add(leg);
        }
      }
      const tail = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6)), matLionBody);
      tail.position.set(0, 1.2, -1.15);
      tail.rotation.x = -0.7;
      a.add(tail);
    } else if (kind === 'elephant') {
      // Chunky Circus Elephant with big flapping ears, raised trunk, tusks & red circus hat!
      const body = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.15, 12, 10)), matElephant);
      body.scale.set(0.95, 1.0, 1.25);
      body.position.set(0, 1.4, -0.15);
      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.82, 12, 10)), matElephant);
      head.position.set(0, 1.95, 1.0);
      const trunk1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.16, 1.15, 8)), matElephant);
      trunk1.position.set(0, 1.65, 1.72);
      trunk1.rotation.x = 0.85;
      const trunk2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.11, 0.75, 8)), matElephant);
      trunk2.position.set(0, 2.05, 2.15);
      trunk2.rotation.x = -0.35;
      const hat = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.32, 0.6, 8)), matRed);
      hat.position.set(0, 2.95, 1.0);
      a.add(body, head, trunk1, trunk2, hat);
      for (const sx of [-1, 1]) {
        const ear = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 1.05, 0.88)), matElephant);
        ear.position.set(sx * 0.92, 1.98, 0.82);
        ear.rotation.y = sx * 0.35;
        const tusk = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.09, 0.55, 6)), matWhite);
        tusk.position.set(sx * 0.32, 1.52, 1.72);
        tusk.rotation.x = 1.25;
        const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.1, 6, 6)), matDark);
        eye.position.set(sx * 0.36, 2.12, 1.64);
        a.add(ear, tusk, eye);
        for (const sz of [-0.72, 0.55]) {
          const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.26, 0.28, 0.95, 8)), matElephant);
          leg.position.set(sx * 0.52, 0.48, sz);
          a.add(leg);
        }
      }
    } else if (kind === 'tiger') {
      // Vibrant Orange Circus Tiger with bold black stripes!
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.22, 0.98, 1.95)), matOrange);
      body.position.set(0, 0.92, 0);
      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.62, 10, 8)), matOrange);
      head.position.set(0, 1.48, 1.15);
      const snout = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.28, 8, 8)), matWhite);
      snout.position.set(0, 1.35, 1.62);
      const nose = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), matRed);
      nose.position.set(0, 1.42, 1.85);
      a.add(body, head, snout, nose);
      // Black tiger stripes across back
      for (let st = -1; st <= 1; st++) {
        const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.28, 0.52, 0.2)), matDark);
        stripe.position.set(0, 1.18, st * 0.58);
        a.add(stripe);
      }
      for (const sx of [-0.42, 0.42]) {
        const ear = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.18, 0.34, 6)), matOrange);
        ear.position.set(sx, 2.02, 1.05);
        const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.09, 6, 6)), matYellow);
        eye.position.set(sx * 0.58, 1.6, 1.64);
        a.add(ear, eye);
        for (const sz of [-0.62, 0.62]) {
          const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.17, 0.15, 0.72, 8)), matOrange);
          leg.position.set(sx, 0.36, sz);
          a.add(leg);
        }
      }
    } else {
      // Playful Circus Monkey with circus vest, big ears, waving arms & bouncy posture!
      const torso = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.68, 10, 8)), matMonkey);
      torso.scale.set(0.95, 1.2, 0.85);
      torso.position.set(0, 1.08, 0);
      const vest = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.6, 0.62, 0.72, 10)), matRed);
      vest.position.set(0, 1.12, 0.05);
      const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.56, 10, 8)), matMonkey);
      head.position.set(0, 2.05, 0.15);
      const muzzle = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.36, 8, 8)), matCream);
      muzzle.position.set(0, 1.92, 0.54);
      const fez = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.34, 8)), matYellow);
      fez.position.set(0, 2.66, 0.15);
      a.add(torso, vest, head, muzzle, fez);
      for (const sx of [-1, 1]) {
        const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 8, 8)), matCream);
        ear.position.set(sx * 0.62, 2.08, 0.1);
        const arm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.13, 0.12, 1.05, 8)), matMonkey);
        arm.position.set(sx * 0.82, 1.65, 0.25);
        arm.rotation.z = sx * -0.9;
        const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.09, 6, 6)), matDark);
        eye.position.set(sx * 0.22, 2.15, 0.64);
        a.add(ear, arm, eye);
      }
    }
    return a;
  };

  // Build Vintage Circus Animal Cage Wagon (red wooden deck, yellow wheels, golden bars, striped roof!)
  const cageDeckGeo = trackGeo(new THREE.BoxGeometry(3.4, 0.45, 5.2));
  const cageRoofGeo = trackGeo(new THREE.BoxGeometry(3.6, 0.55, 5.4));
  const cageBarGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 3.3, 6));
  const wagonWheelGeo = trackGeo(new THREE.CylinderGeometry(0.75, 0.75, 0.24, 12));

  const buildAnimalCageWagon = (kind: CircusAnimalKind, side: -1 | 1): AnimalCageInstance => {
    const cage = new THREE.Group();
    const deck = new THREE.Mesh(cageDeckGeo, matRed);
    deck.position.set(0, 1.05, 0);
    const roof = new THREE.Mesh(cageRoofGeo, side < 0 ? matYellow : matBlue);
    roof.position.set(0, 4.6, 0);
    const roofCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.1, 0.35, 4.8)), matRed);
    roofCap.position.set(0, 5.02, 0);
    cage.add(deck, roof, roofCap);

    // 4 Yellow Circus Wagon Wheels
    for (const wx of [-1.72, 1.72]) {
      for (const wz of [-1.7, 1.7]) {
        const w = new THREE.Mesh(wagonWheelGeo, matYellow);
        w.rotation.z = Math.PI * 0.5;
        w.position.set(wx, 0.75, wz);
        cage.add(w);
      }
    }

    // Golden vertical cage bars on front-facing & back-facing sides
    for (let bz = -2.2; bz <= 2.21; bz += 0.74) {
      const barIn = new THREE.Mesh(cageBarGeo, matYellow);
      barIn.position.set(-side * 1.55, 2.85, bz);
      const barOut = new THREE.Mesh(cageBarGeo, matDark);
      barOut.position.set(side * 1.55, 2.85, bz);
      cage.add(barIn, barOut);
    }
    for (let bx = -1.2; bx <= 1.21; bx += 0.8) {
      const barF = new THREE.Mesh(cageBarGeo, matYellow);
      barF.position.set(bx, 2.85, 2.4);
      const barB = new THREE.Mesh(cageBarGeo, matYellow);
      barB.position.set(bx, 2.85, -2.4);
      cage.add(barF, barB);
    }

    // Animal inside facing INWARD toward the runner!
    const animalGroup = makeCircusAnimal(kind);
    animalGroup.position.set(0, 1.28, 0);
    animalGroup.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    cage.add(animalGroup);

    return { root: cage, animalKind: kind, animalGroup, side };
  };

  // Looping Outdoor Fairground Chunks (6 chunks x 24m)
  const outdoorChunkLength = 24;
  const outdoorChunkCount = lowMemory ? 5 : 6;
  const outdoorChunks: THREE.Group[] = [];
  const animalCages: AnimalCageInstance[] = [];
  const animalRotation: CircusAnimalKind[] = ['lion', 'elephant', 'tiger', 'monkey'];

  const pathGeo = trackGeo(new THREE.BoxGeometry(10.2, 0.2, outdoorChunkLength));
  const fenceRailGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.18, outdoorChunkLength));
  const fencePostGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 1.5, 6));
  const treeTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.52, 3.6, 7));
  const treeTopGeo = trackGeo(new THREE.ConeGeometry(2.3, 4.8, 8));
  const outdoorFlagGeo = trackGeo(new THREE.ConeGeometry(0.42, 0.8, 3));
  const flagPalette = [matRed, matYellow, matCyan, matPurple, matOrange];

  for (let i = 0; i < outdoorChunkCount; i++) {
    const chunk = new THREE.Group();
    chunk.position.set(0, 0, -i * outdoorChunkLength);

    // Golden fairground dirt/cobble runway path
    const path = new THREE.Mesh(pathGeo, matPath);
    path.position.set(0, -0.09, -outdoorChunkLength * 0.5);
    path.userData.__noOutline = true;
    chunk.add(path);

    // Striped red/white fairground wooden curbs & fence posts
    for (const side of [-1, 1] as const) {
      const railTop = new THREE.Mesh(fenceRailGeo, matWhite);
      railTop.position.set(side * 5.6, 1.05, -outdoorChunkLength * 0.5);
      railTop.userData.__noOutline = true;
      const railBot = new THREE.Mesh(fenceRailGeo, matRed);
      railBot.position.set(side * 5.6, 0.55, -outdoorChunkLength * 0.5);
      railBot.userData.__noOutline = true;
      chunk.add(railTop, railBot);

      for (let p = 0; p < 3; p++) {
        const post = new THREE.Mesh(fencePostGeo, matWood);
        post.position.set(side * 5.6, 0.72, -p * 8 - 4);
        post.userData.__noOutline = true;
        chunk.add(post);
      }

      // Circus Animal Cage Wagon on every chunk (alternating animals on left & right!)
      const kind = animalRotation[(i * 2 + (side > 0 ? 1 : 0)) % animalRotation.length];
      const cage = buildAnimalCageWagon(kind, side);
      cage.root.position.set(side * 8.6, 0, side < 0 ? -9 : -16);
      chunk.add(cage.root);
      animalCages.push(cage);

      // Lush Pine/Fairground Trees flanking behind the cages for natural open perimeter
      for (let t = 0; t < 2; t++) {
        const tx = side * (14.5 + ((i + t) % 2) * 3.5);
        const tz = -t * 12 - 5;
        const trunk = new THREE.Mesh(treeTrunkGeo, matWood);
        trunk.position.set(tx, 1.8, tz);
        trunk.userData.__noOutline = true;
        const crown = new THREE.Mesh(treeTopGeo, (i + t) % 2 === 0 ? matGreen : matLeafDark);
        crown.position.set(tx, 5.2, tz);
        crown.userData.__noOutline = true;
        chunk.add(trunk, crown);
      }
    }

    // Overhead sunny outdoor festive pennant bunting between wooden poles
    for (const side of [-1, 1] as const) {
      const tallPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 8.2, 6)), matWood);
      tallPole.position.set(side * 6.0, 4.1, -12);
      tallPole.userData.__noOutline = true;
      chunk.add(tallPole);
    }
    for (let f = -4; f <= 4; f++) {
      const sag = (1 - (f * f) / 20) * 0.85;
      const flag = new THREE.Mesh(outdoorFlagGeo, flagPalette[Math.abs(f + i) % flagPalette.length]);
      flag.position.set(f * 1.25, 7.6 - sag, -12);
      flag.rotation.x = Math.PI;
      flag.userData.__noOutline = true;
      chunk.add(flag);
    }

    outdoorRoot.add(chunk);
    outdoorChunks.push(chunk);
  }

  // Outdoor Obstacles Pool (Hurdles to JUMP, Low Bunting Bars to DUCK, Hay Barrels to DODGE)
  const outdoorObstacles: OutdoorObstacle[] = [];
  for (let i = 0; i < 3; i++) {
    // Wooden circus hurdle (JUMP!)
    const g = new THREE.Group();
    const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.8, 0.62, 0.45)), matRed);
    beam.position.set(0, 0.72, 0);
    const stripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.85, 0.22, 0.48)), matWhite);
    stripe.position.set(0, 0.72, 0);
    const footL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.4, 0.9, 0.8)), matWood);
    footL.position.set(-3.7, 0.45, 0);
    const footR = footL.clone();
    footR.position.set(3.7, 0.45, 0);
    g.add(beam, stripe, footL, footR);
    g.visible = false;
    outdoorRoot.add(g);
    outdoorObstacles.push({
      root: g,
      spinPart: beam,
      kind: 'hurdle',
      lane: 0,
      z: -48,
      speed: 22,
      active: false,
      resolved: false,
    });
  }
  for (let i = 0; i < 3; i++) {
    // Low striped circus gate (DUCK!)
    const g = new THREE.Group();
    const topBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.2, 0.72, 0.35)), matYellow);
    topBar.position.set(0, 2.15, 0);
    const pL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 3.2, 8)), matBlue);
    pL.position.set(-4.1, 1.6, 0);
    const pR = pL.clone();
    pR.position.set(4.1, 1.6, 0);
    g.add(topBar, pL, pR);
    g.visible = false;
    outdoorRoot.add(g);
    outdoorObstacles.push({
      root: g,
      spinPart: topBar,
      kind: 'bunting-bar',
      lane: 0,
      z: -48,
      speed: 21,
      active: false,
      resolved: false,
    });
  }
  for (let i = 0; i < 4; i++) {
    // Rolling circus hay barrel (DODGE LEFT / RIGHT!)
    const g = new THREE.Group();
    const spin = new THREE.Group();
    const cyl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.05, 1.05, 1.65, 12)), matOrange);
    cyl.rotation.z = Math.PI * 0.5;
    const bandA = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.06, 0.1, 6, 16)), matYellow);
    bandA.rotation.y = Math.PI * 0.5;
    bandA.position.x = -0.5;
    const bandB = bandA.clone();
    bandB.position.x = 0.5;
    spin.add(cyl, bandA, bandB);
    spin.position.y = 1.08;
    g.add(spin);
    g.visible = false;
    outdoorRoot.add(g);
    outdoorObstacles.push({
      root: g,
      spinPart: spin,
      kind: 'hay-barrel',
      lane: 0,
      z: -48,
      speed: 24,
      active: false,
      resolved: false,
    });
  }

  // ===========================================================================
  // 3. ACT 5 — GIANT CIRCUS TRAMPOLINE ("Colchoneta Gigante" Super-Jump!)
  // ===========================================================================
  const trampRoot = new THREE.Group();
  trampRoot.visible = false;

  const trampLegs = new THREE.Group();
  for (let l = 0; l < 6; l++) {
    const ang = (l / 6) * Math.PI * 2;
    const leg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.26, 1.1, 8)), matYellow);
    leg.position.set(Math.cos(ang) * 3.1, 0.55, Math.sin(ang) * 3.1);
    trampLegs.add(leg);
  }
  trampRoot.add(trampLegs);

  const padGroup = new THREE.Group();
  padGroup.position.set(0, 1.1, 0);
  const outerRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.3, 0.52, 10, 22)), matRed);
  outerRim.rotation.x = Math.PI * 0.5;
  const bounceMat = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.15, 3.15, 0.36, 20)), matBlue);
  const starMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.4, 1.4, 0.42, 5)), matGoldGlow);
  starMesh.userData.__noOutline = true;
  padGroup.add(outerRim, bounceMat, starMesh);
  trampRoot.add(padGroup);

  outdoorRoot.add(trampRoot);
  const trampoline: GiantTrampolineRig = { root: trampRoot, padGroup, starMesh };

  // ===========================================================================
  // 4. ACT 6 — SKY-HIGH TOWER-TO-TOWER TIGHTROPE (28M HIGH IN THE CLOUDS!)
  // ===========================================================================
  const skyRoot = new THREE.Group();
  skyRoot.visible = false;
  const heightY = 36;
  const farTowerZ = -62;

  const makeSkyTower = (zPos: number, isFinish: boolean): THREE.Group => {
    const t = new THREE.Group();
    t.position.set(0, 0, zPos);
    // Tall sturdy striped circus pole rising 28m from the fairground!
    const mast = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 1.55, heightY, 12)), matWood);
    mast.position.set(0, heightY * 0.5, 0);
    t.add(mast);

    // Decorative red & gold rings along the giant pole so you feel the massive height!
    for (let ry = 4; ry < heightY; ry += 5) {
      const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.3, 0.22, 6, 14)), ry % 10 === 4 ? matRed : matYellow);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.set(0, ry, 0);
      t.add(collar);
    }

    // Top circular circus platform at y = 28
    const platform = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.4, 2.8, 0.9, 14)), isFinish ? matYellow : matRed);
    platform.position.set(0, heightY - 0.45, 0);
    const trim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.4, 0.22, 8, 20)), matWhite);
    trim.rotation.x = Math.PI * 0.5;
    trim.position.set(0, heightY, 0);
    t.add(platform, trim);

    return t;
  };

  const startTower = makeSkyTower(2.5, false);
  const endTower = makeSkyTower(farTowerZ, true);
  skyRoot.add(startTower, endTower);

  // Super-long glowing golden tightrope stretched across the dizzying 64m gap at y = 28!
  const skyWire = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.08, 0.08, Math.abs(farTowerZ) + 4, 10)),
    matGoldGlow,
  );
  skyWire.rotation.x = Math.PI * 0.5;
  skyWire.position.set(0, heightY + 0.06, farTowerZ * 0.5 + 1);
  skyWire.userData.__noOutline = true;
  skyRoot.add(skyWire);

  // Red distance ribbons tied along the high wire
  for (let z = -4; z > farTowerZ + 2; z -= 6) {
    const marker = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.16, 0.045, 6, 10)), matRed);
    marker.position.set(0, heightY + 0.06, z);
    marker.userData.__noOutline = true;
    skyRoot.add(marker);
  }

  // Golden Finish Arch + Floating Colorful Balloons on top of the far tower!
  const skyFinishArch = new THREE.Group();
  skyFinishArch.position.set(0, heightY, farTowerZ + 1.2);
  const archL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 5.2, 8)), matRed);
  archL.position.set(-2.6, 2.6, 0);
  const archR = archL.clone();
  archR.position.set(2.6, 2.6, 0);
  const archTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 1.15, 0.5)), matYellow);
  archTop.position.set(0, 5.2, 0);
  skyFinishArch.add(archL, archR, archTop);

  const balloonMats = [matRed, matCyan, matPurple, matYellow];
  for (let b = 0; b < 4; b++) {
    const bal = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.65, 10, 8)), balloonMats[b]);
    bal.position.set((b - 1.5) * 1.9, 6.7 + (b % 2) * 0.5, 0);
    skyFinishArch.add(bal);
  }
  skyRoot.add(skyFinishArch);

  // Miniature Circus Fairground vista FAR BELOW (y = 0) to accentuate the huge vertigo drop!
  const miniVista = new THREE.Group();
  const miniTentPositions: Array<[number, number, number]> = [
    [-16, 0, -24],
    [18, 0, -34],
    [-14, 0, -52],
    [15, 0, -14],
  ];
  miniTentPositions.forEach(([mx, my, mz], idx) => {
    const mCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(4.5, 4.2, 10)), idx % 2 === 0 ? matRed : matBlue);
    mCone.position.set(mx, my + 4.4, mz);
    const mBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(4.3, 4.5, 2.4, 10)), matCream);
    mBase.position.set(mx, my + 1.2, mz);
    miniVista.add(mCone, mBase);
  });
  // Huge circus ring painted on the grass directly underneath the wire!
  const groundRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(9.5, 0.8, 6, 22)), matRed);
  groundRing.rotation.x = Math.PI * 0.5;
  groundRing.position.set(0, 0.35, farTowerZ * 0.5);
  miniVista.add(groundRing);
  freezeStaticHierarchy(miniVista, true);
  skyRoot.add(miniVista);

  // Puffy White Clouds drifting BELOW the tightrope (at y = 14..21) for epic altitude feel!
  const clouds: THREE.Group[] = [];
  const cloudPuffGeo = trackGeo(new THREE.SphereGeometry(2.2, 10, 8));
  const cloudCoords: Array<[number, number, number]> = [
    [-14, 18, -15],
    [16, 15, -26],
    [-18, 20, -40],
    [14, 19, -52],
    [0, 12, -32],
    [-8, 16, -68],
  ];
  for (const [cx, cy, cz] of cloudCoords) {
    const cg = new THREE.Group();
    cg.position.set(cx, cy, cz);
    const p1 = new THREE.Mesh(cloudPuffGeo, matWhite);
    const p2 = new THREE.Mesh(cloudPuffGeo, matWhite);
    p2.scale.set(0.8, 0.72, 0.8);
    p2.position.set(2.0, -0.3, 0.3);
    const p3 = new THREE.Mesh(cloudPuffGeo, matWhite);
    p3.scale.set(0.75, 0.7, 0.75);
    p3.position.set(-2.0, -0.4, -0.2);
    p1.userData.__noOutline = true;
    p2.userData.__noOutline = true;
    p3.userData.__noOutline = true;
    cg.add(p1, p2, p3);
    skyRoot.add(cg);
    clouds.push(cg);
  }

  // Cheeky Ambush Clown waiting at the end of the Sky Tightrope to push you off!
  const ambushRoot = new THREE.Group();
  ambushRoot.position.set(0, heightY, farTowerZ + 3.2);
  ambushRoot.visible = false;

  const acBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.65, 0.85, 1.8, 12)), matPurple);
  acBody.position.set(0, 0.95, 0);
  const acCollar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.66, 0.16, 6, 16)), matYellow);
  acCollar.rotation.x = Math.PI * 0.5;
  acCollar.position.set(0, 1.85, 0);
  ambushRoot.add(acBody, acCollar);

  const acHead = new THREE.Group();
  acHead.position.set(0, 2.45, 0);
  const acSkull = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.62, 12, 10)), matWhite);
  const acNose = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.2, 8, 8)), matRed);
  acNose.position.set(0, -0.02, 0.6);
  const acHat = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.45, 0.95, 10)), matRed);
  acHat.position.set(0, 0.92, 0);
  const acSmile = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.28, 0.06, 6, 12, Math.PI)), matRed);
  acSmile.position.set(0, -0.18, 0.52);
  acSmile.rotation.z = Math.PI;
  acHead.add(acSkull, acNose, acHat, acSmile);
  for (const sx of [-1, 1] as const) {
    const acEye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.1, 6, 6)), matDark);
    acEye.position.set(sx * 0.22, 0.16, 0.55);
    const acHair = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 8, 8)), matOrange);
    acHair.position.set(sx * 0.64, 0.1, -0.05);
    acHead.add(acEye, acHair);
  }
  ambushRoot.add(acHead);

  const makeAmbushArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.85, 1.65, 0.15);
    const sleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.25, 8)), matRed);
    sleeve.rotation.x = Math.PI * 0.5;
    sleeve.position.set(0, 0, 0.65);
    const glove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.38, 10, 8)), matWhite);
    glove.position.set(0, 0, 1.35);
    arm.add(sleeve, glove);
    return arm;
  };
  const acLeftArm = makeAmbushArm(-1);
  const acRightArm = makeAmbushArm(1);
  ambushRoot.add(acLeftArm, acRightArm);
  skyRoot.add(ambushRoot);

  const ambushClown: AmbushClownRig = {
    root: ambushRoot,
    leftArm: acLeftArm,
    rightArm: acRightArm,
    head: acHead,
  };

  outdoorRoot.add(skyRoot);
  const skyTightrope: SkyTightropeRig = {
    root: skyRoot,
    farTowerZ,
    heightY,
    finishArch: skyFinishArch,
    ambushClown,
    clouds,
  };

  const setProceduralSceneryVisible = (show: boolean) => {
    vastMeadow.visible = show;
    exitTent.visible = show;
    miniVista.visible = show;
    for (const chunk of outdoorChunks) {
      chunk.visible = show;
    }
  };

  return {
    pieBattle,
    outdoorRoot,
    outdoorChunks,
    outdoorChunkLength,
    animalCages,
    outdoorObstacles,
    trampoline,
    skyTightrope,
    setProceduralSceneryVisible,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
