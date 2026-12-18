import * as THREE from 'three';
import { createBlueSpiky3D, type Character3DRig } from '../speedRun/characters3d';
import { createSpeedRunMaterials } from '../speedRun/materials';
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
  giantBossPie: THREE.Group;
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

export interface PieAmbushClownRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  pieGroup: THREE.Group;
  update: (timeSec: number, lunge01: number) => void;
}

export interface ZiplineFinaleRig {
  root: THREE.Group;
  trolleyGroup: THREE.Group;
  podiumGroup: THREE.Group;
  trophyGroup: THREE.Group;
  heroRig: Character3DRig;
  podiumLight: THREE.PointLight;
  startLocalPos: THREE.Vector3;
  endAnchorLocalPos: THREE.Vector3;
  podiumLocalPos: THREE.Vector3;
  getCablePointAt: (u: number, out: THREE.Vector3) => void;
  updateTrolleyAt: (u: number, timeSec: number, leanOffsetX?: number) => void;
  updateZiplineBirds: (visible: boolean, progress01: number, cableU: number, timeSec: number) => void;
  updateHeroVictory: (timeSec: number, bounceInFrac?: number) => void;
  spawnFireworkBurst: (localX: number, localY: number, localZ: number, colorIdx?: number) => void;
  updateFireworks: (dt: number, timeSec: number) => void;
  reset: () => void;
}

export interface CircusOutdoorExtensions {
  pieBattle: PieBattleRig;
  outdoorRoot: THREE.Group;
  outdoorChunks: THREE.Group[];
  outdoorChunkLength: number;
  animalCages: AnimalCageInstance[];
  outdoorObstacles: OutdoorObstacle[];
  pieAmbushClown: PieAmbushClownRig;
  trampoline: GiantTrampolineRig;
  skyTightrope: SkyTightropeRig;
  ziplineFinale: ZiplineFinaleRig;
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

  // Giant Counter-Pie hurled by the Giant Clown Boss on the 3rd pie hit!
  // Massive ~3.6x scale multi-layered whipped-cream pie with gold/red rim, sprinkles & giant cherry.
  const giantBossPie = new THREE.Group();
  giantBossPie.name = 'GiantBossCounterPie';
  const gPlate = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(1.75, 1.38, 0.42, 24)),
    matGoldGlow,
  );
  gPlate.rotation.x = Math.PI * 0.5;
  const gRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.74, 0.14, 12, 28)),
    matRed,
  );
  gRim.position.z = 0.16;
  const gCreamBase = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(1.52, 20, 16)),
    matWhite,
  );
  gCreamBase.scale.set(1, 1, 0.52);
  gCreamBase.position.z = 0.28;
  const gCreamSwirl = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.92, 16, 12)),
    matCream,
  );
  gCreamSwirl.scale.set(1, 1, 0.65);
  gCreamSwirl.position.z = 0.72;
  const gCherry = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.42, 14, 12)),
    matRed,
  );
  gCherry.position.z = 1.24;
  giantBossPie.add(gPlate, gRim, gCreamBase, gCreamSwirl, gCherry);

  // Scalloped whipped-cream tufts & colorful sprinkles around the giant pie
  const gTuftGeo = trackGeo(new THREE.SphereGeometry(0.42, 10, 8));
  const gSprinkleGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.34, 0.12));
  const sprinkleMats = [matRed, matBlue, matYellow, matGreen, matPinkGlow, matCyan];
  for (let i = 0; i < 10; i++) {
    const ang = (i / 10) * Math.PI * 2;
    const tuft = new THREE.Mesh(gTuftGeo, matWhite);
    tuft.position.set(Math.cos(ang) * 1.26, Math.sin(ang) * 1.26, 0.36);
    tuft.scale.set(1, 1, 0.75);
    giantBossPie.add(tuft);

    const spr = new THREE.Mesh(gSprinkleGeo, sprinkleMats[i % sprinkleMats.length]);
    spr.position.set(Math.cos(ang + 0.25) * 0.92, Math.sin(ang + 0.25) * 0.92, 0.78);
    spr.rotation.z = ang * 1.7;
    giantBossPie.add(spr);
  }
  giantBossPie.visible = false;
  pieBattleRoot.add(giantBossPie);

  const pieBattle: PieBattleRig = {
    root: pieBattleRoot,
    leftGlove,
    rightGlove,
    catchPies,
    thrownPies,
    giantBossPie,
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
  const barrelBodyGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.42, 0.92, 12));
  const barrelBandGeo = trackGeo(new THREE.TorusGeometry(0.45, 0.045, 6, 14));
  const barrelTopGeo = trackGeo(new THREE.CylinderGeometry(0.41, 0.41, 0.06, 12));
  for (let i = 0; i < 4; i++) {
    // 3 Circus Barrels side-by-side across the street (JUMP!)
    const g = new THREE.Group();
    const spin = new THREE.Group();
    for (const bx of [-1.02, 0, 1.02]) {
      const barrel = new THREE.Group();
      barrel.position.set(bx, 0, 0);
      const body = new THREE.Mesh(barrelBodyGeo, bx === 0 ? matRed : matWood);
      body.position.y = 0.46;
      const topRim = new THREE.Mesh(barrelTopGeo, matOrange);
      topRim.position.y = 0.92;
      const bandTop = new THREE.Mesh(barrelBandGeo, matYellow);
      bandTop.rotation.x = Math.PI * 0.5;
      bandTop.position.y = 0.72;
      const bandBot = new THREE.Mesh(barrelBandGeo, matYellow);
      bandBot.rotation.x = Math.PI * 0.5;
      bandBot.position.y = 0.24;
      barrel.add(body, topRim, bandTop, bandBot);
      spin.add(barrel);
    }
    g.add(spin);
    g.visible = false;
    outdoorRoot.add(g);
    outdoorObstacles.push({
      root: g,
      spinPart: spin,
      kind: 'hay-barrel',
      lane: 0,
      z: -48,
      speed: 22,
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

  // ===========================================================================
  // 4B. POST-COASTER PIE-HOLDING AMBUSH CLOWN (Dodge LEFT before Trampoline!)
  // ===========================================================================
  const pieClownRoot = new THREE.Group();
  pieClownRoot.visible = false;
  const pieClownBody = new THREE.Group();
  pieClownRoot.add(pieClownBody);

  // Oversized red clown shoes grounded flush at y = 0 + striped legs
  const shoeGeo = trackGeo(new THREE.SphereGeometry(0.26, 10, 8));
  const legGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.21, 0.78, 10));
  for (const sx of [-1, 1] as const) {
    const shoe = new THREE.Mesh(shoeGeo, matRed);
    shoe.scale.set(0.95, 0.56, 1.85);
    shoe.position.set(sx * 0.34, 0.14, 0.16);
    const leg = new THREE.Mesh(legGeo, sx < 0 ? matBlue : matCyan);
    leg.position.set(sx * 0.32, 0.58, 0);
    pieClownBody.add(shoe, leg);
  }

  // Plump colorful circus jumpsuit torso + oversized yellow ruffled collar + bowtie + buttons
  const pcTorso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.54, 0.72, 1.18, 14)), matPurple);
  pcTorso.position.set(0, 1.48, 0);
  const pcBellyPatch = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.52, 12, 10)), matYellow);
  pcBellyPatch.scale.set(0.92, 0.96, 0.52);
  pcBellyPatch.position.set(0, 1.38, 0.38);
  pieClownBody.add(pcTorso, pcBellyPatch);

  for (let b = 0; b < 3; b++) {
    const btn = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.11, 8, 8)),
      b % 2 === 0 ? matRed : matCyan,
    );
    btn.scale.set(1, 1, 0.45);
    btn.position.set(0, 1.12 + b * 0.28, 0.65);
    pieClownBody.add(btn);
  }

  const pcCollar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.56, 0.15, 8, 18)), matYellow);
  pcCollar.rotation.x = Math.PI * 0.5;
  pcCollar.position.set(0, 2.08, 0);
  const pcBowL = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.22, 0.38, 4)), matRed);
  pcBowL.rotation.z = -Math.PI * 0.5;
  pcBowL.position.set(-0.22, 1.98, 0.54);
  const pcBowR = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.22, 0.38, 4)), matRed);
  pcBowR.rotation.z = Math.PI * 0.5;
  pcBowR.position.set(0.22, 1.98, 0.54);
  pieClownBody.add(pcCollar, pcBowL, pcBowR);

  // Expressive Circus Clown Head (faces +Z toward oncoming player!)
  const pcHead = new THREE.Group();
  pcHead.position.set(0, 2.66, 0);
  const pcSkull = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.56, 14, 12)), matWhite);
  const pcNose = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 10, 8)), matRed);
  pcNose.position.set(0, -0.02, 0.55);
  const pcSmile = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.26, 0.055, 6, 14, Math.PI)),
    matRed,
  );
  pcSmile.position.set(0, -0.17, 0.48);
  pcSmile.rotation.z = Math.PI;
  const pcHatBrim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.5, 0.1, 12)), matYellow);
  pcHatBrim.position.set(0, 0.52, 0);
  const pcHatCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.36, 0.88, 12)), matRed);
  pcHatCone.position.set(0, 0.96, 0);
  pcHatCone.rotation.z = -0.14;
  const pcHatPom = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 8, 8)), matCyan);
  pcHatPom.position.set(0.12, 1.4, 0);
  pcHead.add(pcSkull, pcNose, pcSmile, pcHatBrim, pcHatCone, pcHatPom);

  for (const sx of [-1, 1] as const) {
    const diamond = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.24, 0.06)), matCyan);
    diamond.position.set(sx * 0.2, 0.14, 0.48);
    diamond.rotation.z = Math.PI * 0.25;
    const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.085, 8, 8)), matDark);
    eye.position.set(sx * 0.2, 0.14, 0.53);
    const cheek = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), matPinkGlow);
    cheek.scale.set(1, 0.72, 0.45);
    cheek.position.set(sx * 0.34, -0.08, 0.44);
    pcHead.add(diamond, eye, cheek);

    // Curly orange hair tufts
    for (let h = 0; h < 2; h++) {
      const tuft = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 8, 8)), matOrange);
      tuft.position.set(sx * (0.56 + h * 0.06), 0.05 + (h === 0 ? 0.16 : -0.14), -0.04);
      pcHead.add(tuft);
    }
  }
  pieClownBody.add(pcHead);

  // Left arm waving joyfully!
  const pcLeftArm = new THREE.Group();
  pcLeftArm.position.set(-0.68, 1.88, 0.06);
  const pcLSleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.92, 8)), matGreen);
  pcLSleeve.position.set(-0.22, 0.3, 0.12);
  pcLSleeve.rotation.z = 0.65;
  const pcLGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.24, 10, 8)), matWhite);
  pcLGlove.position.set(-0.5, 0.66, 0.22);
  pcLeftArm.add(pcLSleeve, pcLGlove);
  pieClownBody.add(pcLeftArm);

  // Right arm stretched forward holding a BIG unmistakable Cream Pie!
  const pcRightArm = new THREE.Group();
  pcRightArm.position.set(0.68, 1.82, 0.12);
  const pcRSleeve = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.15, 0.19, 1.05, 8)), matRed);
  pcRSleeve.rotation.x = Math.PI * 0.46;
  pcRSleeve.position.set(0.06, -0.04, 0.52);
  const pcRGlove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.25, 10, 8)), matWhite);
  pcRGlove.position.set(0.08, -0.05, 1.06);
  const pcPie = makeCartoonPie(1.42);
  pcPie.position.set(0.08, 0.05, 1.36);
  // Subtle golden highlight ring behind the held pie so it reads instantly from 25m away!
  const pcPieAura = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.66, 0.055, 6, 18)),
    matGoldGlow,
  );
  pcPieAura.position.set(0, 0, -0.06);
  pcPieAura.userData.__noOutline = true;
  pcPie.add(pcPieAura);
  pcRightArm.add(pcRSleeve, pcRGlove, pcPie);
  pieClownBody.add(pcRightArm);

  // Subtle grounded contact shadow disc at y = 0.03
  const pcShadow = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.95, 16)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.34, depthWrite: false })),
  );
  pcShadow.rotation.x = -Math.PI * 0.5;
  pcShadow.position.y = 0.03;
  pcShadow.userData.__noOutline = true;
  pieClownRoot.add(pcShadow);

  outdoorRoot.add(pieClownRoot);

  const pieAmbushClown: PieAmbushClownRig = {
    root: pieClownRoot,
    bodyGroup: pieClownBody,
    head: pcHead,
    leftArm: pcLeftArm,
    rightArm: pcRightArm,
    pieGroup: pcPie,
    update: (timeSec: number, lunge01: number) => {
      const bounce = Math.abs(Math.sin(timeSec * 6.4)) * 0.14;
      pieClownBody.position.y = bounce;
      pieClownBody.rotation.z = Math.sin(timeSec * 3.2) * 0.07;
      pcHead.rotation.y = Math.sin(timeSec * 4.5) * 0.18;
      pcHead.rotation.z = Math.sin(timeSec * 6.4) * 0.1;
      pcLeftArm.rotation.z = Math.sin(timeSec * 9.5) * 0.38;
      // Thrust pie arm eagerly forward & slightly inward as the player approaches!
      const thrust = THREE.MathUtils.clamp(lunge01, 0, 1);
      pcRightArm.position.z = 0.12 + thrust * 0.45;
      pcRightArm.rotation.y = -0.18 - thrust * 0.22;
      pcRightArm.rotation.x = -0.08 + Math.sin(timeSec * 10.5) * 0.08;
      pcPie.rotation.z = Math.sin(timeSec * 7.5) * 0.22;
    },
  };

  // ===========================================================================
  // 5. ACT 7 — GIANT ZIPLINE ("TIROLINA GIGANTE") + FIREWORKS + PODIUM & TROPHY
  // ===========================================================================
  const ziplineRoot = new THREE.Group();
  ziplineRoot.visible = false;
  outdoorRoot.add(ziplineRoot);

  const startLocalPos = new THREE.Vector3(0, heightY + 4.3, farTowerZ + 1.2); // (0, 40.3, -60.8)
  const endAnchorLocalPos = new THREE.Vector3(-3.4, 4.75, -186.8);
  const podiumLocalPos = new THREE.Vector3(-3.4, 0, -189.0);
  const CABLE_SAG = 3.2;

  const getCablePointAt = (u: number, out: THREE.Vector3) => {
    const f = THREE.MathUtils.clamp(u, 0, 1);
    out.lerpVectors(startLocalPos, endAnchorLocalPos, f);
    out.y -= Math.sin(f * Math.PI) * CABLE_SAG;
  };

  // Curved steel-gold zipline cable from the Sky Finish Arch down to the Entrance Plaza Podium!
  const cableCurvePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const pt = new THREE.Vector3();
    getCablePointAt(i / 20, pt);
    cableCurvePts.push(pt);
  }
  const cableCurve = new THREE.CatmullRomCurve3(cableCurvePts);
  const cableMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: lowMemory ? 0xfacc15 : new THREE.Color(0xffe066).multiplyScalar(1.35),
      toneMapped: lowMemory,
    }),
  );
  const cableMesh = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(cableCurve, 28, 0.085, 6, false)),
    cableMat,
  );
  cableMesh.userData.__noOutline = true;
  ziplineRoot.add(cableMesh);

  // Festive Red/Gold Zipline Trolley + Handlebar rig riding along the cable in 1st-person view
  const trolleyGroup = new THREE.Group();
  const pulleyWheel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 12)),
    matGoldGlow,
  );
  pulleyWheel.rotation.z = Math.PI * 0.5;
  const pulleyHousing = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.36, 0.42)), matRed);
  pulleyHousing.position.y = -0.14;
  const dropStrut = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8)), matDark);
  dropStrut.position.y = -0.45;
  const crossbar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.88, 8)), matYellow);
  crossbar.rotation.z = Math.PI * 0.5;
  crossbar.position.y = -0.74;
  const gripL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8)), matBlue);
  gripL.rotation.z = Math.PI * 0.5;
  gripL.position.set(-0.34, -0.74, 0);
  const gripR = gripL.clone();
  gripR.position.set(0.34, -0.74, 0);
  const sparkGlow = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.14, 8, 8)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: lowMemory ? 0xfbbf24 : new THREE.Color(0xfff0a0).multiplyScalar(2.4),
        toneMapped: lowMemory,
      }),
    ),
  );
  sparkGlow.position.set(0, 0.08, -0.18);
  sparkGlow.userData.__noOutline = true;
  trolleyGroup.add(pulleyWheel, pulleyHousing, dropStrut, crossbar, gripL, gripR, sparkGlow);
  ziplineRoot.add(trolleyGroup);

  // Celebration Podium + Arrival Finish Anchor Frame (rotated Math.PI so +Z always faces pulling-back camera!)
  const podiumGroup = new THREE.Group();
  podiumGroup.position.copy(podiumLocalPos);
  podiumGroup.rotation.y = Math.PI;
  ziplineRoot.add(podiumGroup);

  // 3-Tier Royal Circus Winner's Podium (top deck at y = 1.65)
  const tier1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(3.55, 3.85, 0.45, 18)), matRed);
  tier1.position.y = 0.225;
  const tier1Trim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(3.56, 0.09, 6, 24)), matYellow);
  tier1Trim.rotation.x = Math.PI * 0.5;
  tier1Trim.position.y = 0.45;

  const tier2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.8, 2.95, 0.55, 18)), matBlue);
  tier2.position.y = 0.725;
  const tier2Trim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.82, 0.09, 6, 24)), matWhite);
  tier2Trim.rotation.x = Math.PI * 0.5;
  tier2Trim.position.y = 1.0;

  const tier3 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.2, 2.32, 0.65, 18)), matWhite);
  tier3.position.y = 1.325;
  const topCarpet = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.12, 2.12, 0.08, 18)), matRed);
  topCarpet.position.y = 1.65;
  const topGoldRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.2, 0.11, 8, 24)), matGoldGlow);
  topGoldRing.rotation.x = Math.PI * 0.5;
  topGoldRing.position.y = 1.65;

  // Golden #1 front badge facing camera (+Z of podiumGroup)
  const badgeCircle = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 16)), matYellow);
  badgeCircle.rotation.x = Math.PI * 0.5;
  badgeCircle.position.set(0, 1.1, 2.75);
  const badgeOneBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.46, 0.08)), matRed);
  badgeOneBar.position.set(0, 1.1, 2.83);
  podiumGroup.add(tier1, tier1Trim, tier2, tier2Trim, tier3, topCarpet, topGoldRing, badgeCircle, badgeOneBar);

  // Twin side gantry towers BEHIND the podium (z = -2.2) holding the zipline landing beam at y = 4.7
  for (const sx of [-2.8, 2.8] as const) {
    const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.28, 5.1, 8)), matRed);
    post.position.set(sx, 2.55, -2.2);
    const cap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.36, 10, 8)), matYellow);
    cap.position.set(sx, 5.2, -2.2);
    podiumGroup.add(post, cap);
  }
  const gantryBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 0.45, 0.42)), matYellow);
  gantryBeam.position.set(0, 4.75, -2.2);
  podiumGroup.add(gantryBeam);

  // Festive Balloons clustered at both gantry posts
  const podiumBalloonMats = [matRed, matCyan, matYellow, matPinkGlow];
  for (let i = 0; i < 6; i++) {
    const side = i < 3 ? -2.95 : 2.95;
    const b = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.45, 10, 8)),
      podiumBalloonMats[i % podiumBalloonMats.length],
    );
    b.position.set(side + ((i % 3) - 1) * 0.42, 5.65 + (i % 2) * 0.4, -2.2);
    podiumGroup.add(b);
  }

  // Gleaming Golden Champion Trophy resting on top of the podium beside our hero!
  const trophyGoldMat = trackMat(
    createCartoonMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: lowMemory ? 0.22 : 0.45,
      roughness: 0.24,
      metalness: 0.68,
    }),
  );
  const trophyGroup = new THREE.Group();
  trophyGroup.position.set(1.08, 1.69, 0.42);
  const tBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.24, 0.68)), matDark);
  tBase.position.y = 0.12;
  const tBaseGold = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 0.18, 14)), trophyGoldMat);
  tBaseGold.position.y = 0.32;
  const tStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.34, 12)), trophyGoldMat);
  tStem.position.y = 0.54;
  const cupProfile = [
    new THREE.Vector2(0.08, 0.0),
    new THREE.Vector2(0.22, 0.08),
    new THREE.Vector2(0.38, 0.32),
    new THREE.Vector2(0.46, 0.64),
    new THREE.Vector2(0.4, 0.64),
    new THREE.Vector2(0.31, 0.32),
    new THREE.Vector2(0.06, 0.12),
    new THREE.Vector2(0.0, 0.12),
  ];
  const tCup = new THREE.Mesh(trackGeo(new THREE.LatheGeometry(cupProfile, 18)), trophyGoldMat);
  tCup.position.y = 0.68;
  for (const sx of [-1, 1] as const) {
    const handle = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.2, 0.045, 8, 14, Math.PI * 1.15)),
      trophyGoldMat,
    );
    handle.position.set(sx * 0.41, 1.06, 0);
    handle.rotation.z = sx * -Math.PI * 0.5;
    trophyGroup.add(handle);
  }
  const trophyStar = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.22, 0)), matGoldGlow);
  trophyStar.position.y = 1.56;
  trophyStar.userData.__noOutline = true;
  trophyGroup.add(tBase, tBaseGold, tStem, tCup, trophyStar);
  podiumGroup.add(trophyGroup);

  // Mount our happy Blue Spiky Hero standing on top of the podium!
  const speedRunMats = createSpeedRunMaterials();
  const heroRig = createBlueSpiky3D(speedRunMats);
  heroRig.root.position.set(-0.36, 1.69, 0.18);
  heroRig.root.scale.setScalar(1.22);
  heroRig.root.visible = false;
  podiumGroup.add(heroRig.root);

  // Dedicated warm celebration spotlight lighting hero + trophy crisply against twilight!
  // On Smart TV (lowMemory) omit from scene graph to avoid extra per-pixel PointLight cost.
  const podiumLight = new THREE.PointLight(0xfff4d4, 0, 22, 1.4);
  podiumLight.position.set(0, 5.2, 3.5);
  if (!lowMemory) {
    podiumGroup.add(podiumLight);
  }

  // 3D HDR Fireworks Particle Pool (8 bursts x 18 sparks = 144 pre-allocated spheres -> zero GC!)
  const fireworkMatPalette = [
    new THREE.Color(0xffd84d),
    new THREE.Color(0xff4fd8),
    new THREE.Color(0x38f2ff),
    new THREE.Color(0x4ade80),
    new THREE.Color(0xff7b29),
    new THREE.Color(0xa855f7),
  ].map((col) =>
    trackMat(
      new THREE.MeshBasicMaterial({
        color: lowMemory ? col : col.clone().multiplyScalar(2.4),
        toneMapped: lowMemory,
      }),
    ),
  );
  const fwSparkGeo = trackGeo(new THREE.SphereGeometry(0.32, 6, 6));
  const FW_SPARKS_PER_BURST = lowMemory ? 12 : 18;
  const FW_POOL_SIZE = 7;

  interface FireworkSpark {
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
  }
  interface FireworkBurst {
    group: THREE.Group;
    sparks: FireworkSpark[];
    active: boolean;
    age: number;
    life: number;
  }

  const fireworkPool: FireworkBurst[] = [];
  for (let b = 0; b < FW_POOL_SIZE; b++) {
    const bGroup = new THREE.Group();
    bGroup.visible = false;
    ziplineRoot.add(bGroup);
    const sparks: FireworkSpark[] = [];
    const mat = fireworkMatPalette[b % fireworkMatPalette.length];
    for (let s = 0; s < FW_SPARKS_PER_BURST; s++) {
      const m = new THREE.Mesh(fwSparkGeo, mat);
      m.userData.__noOutline = true;
      bGroup.add(m);
      sparks.push({ mesh: m, vx: 0, vy: 0, vz: 0 });
    }
    fireworkPool.push({ group: bGroup, sparks, active: false, age: 0, life: 1.6 });
  }
  let fwRingCursor = 0;

  const spawnFireworkBurst = (localX: number, localY: number, localZ: number, colorIdx?: number) => {
    const slot = fireworkPool.find((f) => !f.active) ?? fireworkPool[fwRingCursor % fireworkPool.length];
    fwRingCursor += 1;
    slot.active = true;
    slot.age = 0;
    slot.life = 1.65;
    slot.group.position.set(localX, localY, localZ);
    slot.group.visible = true;

    const mat = fireworkMatPalette[(colorIdx ?? fwRingCursor) % fireworkMatPalette.length];
    for (let i = 0; i < slot.sparks.length; i++) {
      const sp = slot.sparks[i];
      sp.mesh.material = mat;
      sp.mesh.position.set(0, 0, 0);
      sp.mesh.scale.setScalar(1.25);
      // Fibonacci sphere distribution for crisp symmetric 3D firework bursts!
      const phi = Math.acos(1 - (2 * (i + 0.5)) / slot.sparks.length);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const speed = 9.5 + (i % 3) * 3.4;
      sp.vx = Math.sin(phi) * Math.cos(theta) * speed;
      sp.vy = Math.cos(phi) * speed + 2.4;
      sp.vz = Math.sin(phi) * Math.sin(theta) * speed;
    }
  };

  const updateFireworks = (dt: number, timeSec: number) => {
    trophyStar.rotation.y = timeSec * 2.8;
    trophyStar.position.y = 1.56 + Math.sin(timeSec * 3.6) * 0.08;

    for (let b = 0; b < fireworkPool.length; b++) {
      const burst = fireworkPool[b];
      if (!burst.active) continue;
      burst.age += dt;
      if (burst.age >= burst.life) {
        burst.active = false;
        burst.group.visible = false;
        continue;
      }
      const u = burst.age / burst.life;
      const drag = Math.max(0.15, 1 - u * 0.65);
      const scale = Math.max(0.06, (1 - u * u) * 1.45);
      for (let i = 0; i < burst.sparks.length; i++) {
        const sp = burst.sparks[i];
        sp.vy -= 7.2 * dt;
        sp.mesh.position.x += sp.vx * drag * dt;
        sp.mesh.position.y += sp.vy * drag * dt;
        sp.mesh.position.z += sp.vz * drag * dt;
        sp.mesh.scale.setScalar(scale);
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 3-Bird Colorful Circus Flock flying head-on along the Zipline (Dodge RIGHT!)
  // ---------------------------------------------------------------------------
  interface ZiplineBirdEntry {
    root: THREE.Group;
    leftWingPivot: THREE.Group;
    rightWingPivot: THREE.Group;
    phaseOffset: number;
  }

  const zipBirdBodyGeo = trackGeo(new THREE.SphereGeometry(0.24, 12, 10));
  const zipBirdBellyGeo = trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
  const zipBirdHeadGeo = trackGeo(new THREE.SphereGeometry(0.165, 12, 10));
  const zipBirdCrestGeo = trackGeo(new THREE.ConeGeometry(0.06, 0.18, 7));
  const zipBirdBeakGeo = trackGeo(new THREE.ConeGeometry(0.072, 0.24, 8));
  const zipBirdEyeGeo = trackGeo(new THREE.SphereGeometry(0.034, 6, 6));
  const zipBirdGlintGeo = trackGeo(new THREE.SphereGeometry(0.014, 5, 5));
  const zipBirdTailGeo = trackGeo(new THREE.BoxGeometry(0.3, 0.045, 0.36));
  const zipBirdWingGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.045, 0.3));
  const zipBirdTipGeo = trackGeo(new THREE.ConeGeometry(0.13, 0.26, 6));

  const zipBirdBellyMat = trackMat(
    createCartoonMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.25,
      roughness: 0.5,
    }),
  );
  const zipBirdBeakMat = trackMat(
    createCartoonMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.28,
      roughness: 0.35,
    }),
  );
  const zipBirdEyeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x0f172a }));
  const zipBirdGlintMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));

  const zipBirdPalette: Array<[number, number, number, number]> = [
    [0xef4444, 0xfacc15, 0x38bdf8, 0.0], // Scarlet & Gold leader
    [0x06b6d4, 0x84cc16, 0xf43f5e, 1.5], // Turquoise & Lime wingman
    [0xd946ef, 0xfde047, 0x4ade80, 3.0], // Magenta & Lemon wingman
  ];

  const ziplineBirds: ZiplineBirdEntry[] = zipBirdPalette.map(
    ([bodyHex, wingHex, crestHex, phaseOffset]) => {
      const bRoot = new THREE.Group();
      bRoot.visible = false;

      const bBodyMat = trackMat(
        createCartoonMaterial({
          color: bodyHex,
          emissive: bodyHex,
          emissiveIntensity: 0.32,
          roughness: 0.42,
        }),
      );
      const bWingMat = trackMat(
        createCartoonMaterial({
          color: wingHex,
          emissive: wingHex,
          emissiveIntensity: 0.3,
          roughness: 0.4,
        }),
      );
      const bCrestMat = trackMat(
        createCartoonMaterial({
          color: crestHex,
          emissive: crestHex,
          emissiveIntensity: 0.32,
          roughness: 0.38,
        }),
      );

      const body = new THREE.Mesh(zipBirdBodyGeo, bBodyMat);
      body.scale.set(0.92, 0.85, 1.55);
      bRoot.add(body);

      const belly = new THREE.Mesh(zipBirdBellyGeo, zipBirdBellyMat);
      belly.scale.set(0.88, 0.72, 1.25);
      belly.position.set(0, -0.05, 0.04);
      bRoot.add(belly);

      // Faces +Z (flying straight toward the zipline rider!)
      const head = new THREE.Mesh(zipBirdHeadGeo, bBodyMat);
      head.position.set(0, 0.13, 0.32);
      bRoot.add(head);

      const crest = new THREE.Mesh(zipBirdCrestGeo, bCrestMat);
      crest.position.set(0, 0.29, 0.29);
      crest.rotation.x = -0.38;
      bRoot.add(crest);

      const beak = new THREE.Mesh(zipBirdBeakGeo, zipBirdBeakMat);
      beak.rotation.x = Math.PI * 0.5;
      beak.position.set(0, 0.1, 0.52);
      bRoot.add(beak);

      for (const side of [-1, 1] as const) {
        const eye = new THREE.Mesh(zipBirdEyeGeo, zipBirdEyeMat);
        eye.position.set(side * 0.1, 0.165, 0.42);
        const glint = new THREE.Mesh(zipBirdGlintGeo, zipBirdGlintMat);
        glint.position.set(side * 0.11, 0.178, 0.445);
        bRoot.add(eye, glint);
      }

      const tail = new THREE.Mesh(zipBirdTailGeo, bWingMat);
      tail.position.set(0, 0.04, -0.42);
      tail.rotation.x = 0.22;
      bRoot.add(tail);

      const makeWingPivot = (side: -1 | 1): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.18, 0.05, 0.02);
        const blade = new THREE.Mesh(zipBirdWingGeo, bWingMat);
        blade.position.set(side * 0.28, 0, -0.03);
        const tip = new THREE.Mesh(zipBirdTipGeo, bCrestMat);
        tip.rotation.z = side * -Math.PI * 0.5;
        tip.position.set(side * 0.62, 0, -0.04);
        pivot.add(blade, tip);
        bRoot.add(pivot);
        return pivot;
      };

      const leftWingPivot = makeWingPivot(-1);
      const rightWingPivot = makeWingPivot(1);

      ziplineRoot.add(bRoot);
      return { root: bRoot, leftWingPivot, rightWingPivot, phaseOffset };
    },
  );

  const ZIP_BIRD_FORMATION: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.0, 0.0, 1.55],
    [-0.95, 0.34, -1.75, 1.42],
    [0.52, -0.26, -3.1, 1.38],
  ];
  const _tmpBirdRefPt = new THREE.Vector3();

  const updateZiplineBirds = (
    visible: boolean,
    progress01: number,
    cableU: number,
    timeSec: number,
  ) => {
    if (!visible) {
      for (let i = 0; i < ziplineBirds.length; i++) {
        ziplineBirds[i].root.visible = false;
      }
      return;
    }

    const p = THREE.MathUtils.clamp(progress01, 0, 1);
    getCablePointAt(cableU, _tmpBirdRefPt);

    // Swoop straight up the zipline cable corridor toward the rider's left-center lane!
    const baseX = _tmpBirdRefPt.x + THREE.MathUtils.lerp(-2.3, -0.45, p);
    const baseY = _tmpBirdRefPt.y + THREE.MathUtils.lerp(-6.4, -0.95, p);
    const baseZ = _tmpBirdRefPt.z + THREE.MathUtils.lerp(-35.0, 5.5, p);

    for (let i = 0; i < ziplineBirds.length; i++) {
      const b = ziplineBirds[i];
      const [ox, oy, oz, sc] = ZIP_BIRD_FORMATION[i];
      const curZ = baseZ + oz;
      const distFromRider = curZ - _tmpBirdRefPt.z;
      b.root.visible = distFromRider > -38 && distFromRider < 4.5;
      if (!b.root.visible) continue;

      const flap = Math.sin(timeSec * 16.5 + b.phaseOffset);
      b.root.position.set(
        baseX + ox + Math.sin(timeSec * 3.8 + b.phaseOffset) * 0.14,
        baseY + oy + flap * 0.12,
        curZ,
      );
      b.root.scale.setScalar(sc);
      // Slight upward climb angle matching the zipline slope while flying straight at camera (+Z)
      b.root.rotation.set(-0.24, 0.06 * Math.sin(timeSec * 3 + b.phaseOffset), -flap * 0.12);
      b.leftWingPivot.rotation.z = flap * 0.76;
      b.rightWingPivot.rotation.z = -flap * 0.76;
    }
  };

  const _tmpTrolleyNow = new THREE.Vector3();
  const _tmpTrolleyNext = new THREE.Vector3();
  const updateTrolleyAt = (u: number, timeSec: number, leanOffsetX = 0) => {
    getCablePointAt(u, _tmpTrolleyNow);
    getCablePointAt(Math.min(1, u + 0.015), _tmpTrolleyNext);
    trolleyGroup.position.copy(_tmpTrolleyNow);
    trolleyGroup.position.x += leanOffsetX * 0.45;
    trolleyGroup.lookAt(_tmpTrolleyNext);
    trolleyGroup.rotation.z += -leanOffsetX * 0.16;
    pulleyWheel.rotation.x = timeSec * 28;
    sparkGlow.scale.setScalar(0.75 + Math.sin(timeSec * 42) * 0.35);
  };

  const updateHeroVictory = (timeSec: number, bounceInFrac = 1) => {
    heroRig.root.visible = true;
    const enterBounce =
      bounceInFrac < 1 ? Math.sin(THREE.MathUtils.clamp(bounceInFrac, 0, 1) * Math.PI) * 0.85 : 0;
    const happyHop = Math.abs(Math.sin(timeSec * 5.6)) * 0.44;
    heroRig.root.position.set(-0.36, 1.69 + happyHop + enterBounce, 0.18);

    // Squash & stretch + lively celebratory turn toward camera
    const stretch = 1 + (happyHop / 0.44) * 0.08;
    heroRig.bodyGroup.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
    heroRig.bodyGroup.rotation.y = Math.sin(timeSec * 2.6) * 0.24;
    heroRig.bodyGroup.rotation.z = Math.sin(timeSec * 5.6) * 0.08;

    // Both arms raised high cheering & waving!
    heroRig.leftArm.rotation.z = -1.78 + Math.sin(timeSec * 9.0) * 0.28;
    heroRig.rightArm.rotation.z = 1.78 - Math.sin(timeSec * 9.0) * 0.28;
    heroRig.leftArm.rotation.x = -0.35;
    heroRig.rightArm.rotation.x = -0.35;

    // Bouncy happy kicks!
    heroRig.leftLeg.rotation.x = Math.sin(timeSec * 5.6) * 0.38;
    heroRig.rightLeg.rotation.x = -Math.sin(timeSec * 5.6) * 0.38;
    heroRig.shadow.scale.setScalar(Math.max(0.55, 1 - happyHop * 0.65));
  };

  const resetZipline = () => {
    ziplineRoot.visible = false;
    trolleyGroup.visible = true;
    heroRig.root.visible = false;
    podiumLight.intensity = 0;
    for (let i = 0; i < ziplineBirds.length; i++) {
      ziplineBirds[i].root.visible = false;
    }
    for (let b = 0; b < fireworkPool.length; b++) {
      fireworkPool[b].active = false;
      fireworkPool[b].group.visible = false;
    }
  };

  const ziplineFinale: ZiplineFinaleRig = {
    root: ziplineRoot,
    trolleyGroup,
    podiumGroup,
    trophyGroup,
    heroRig,
    podiumLight,
    startLocalPos,
    endAnchorLocalPos,
    podiumLocalPos,
    getCablePointAt,
    updateTrolleyAt,
    updateZiplineBirds,
    updateHeroVictory,
    spawnFireworkBurst,
    updateFireworks,
    reset: resetZipline,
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
    pieAmbushClown,
    trampoline,
    skyTightrope,
    ziplineFinale,
    setProceduralSceneryVisible,
    dispose: () => {
      heroRig.dispose();
      speedRunMats.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
