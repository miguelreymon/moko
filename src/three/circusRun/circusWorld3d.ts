import * as THREE from 'three';
import { createCartoonMaterial, freezeStaticHierarchy } from '../../utils/tvPerformance';

export interface GiantFrontClownRig {
  root: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  nose: THREE.Mesh;
}

export interface RearChaserRig {
  root: THREE.Group;
  clownGroup: THREE.Group;
  unicycleWheel: THREE.Object3D;
  cannonballGroup: THREE.Group;
}

export type CircusObstacleKind = 'fire-ring' | 'trapeze-bar' | 'circus-ball' | 'cream-pie';

export interface CircusObstacle {
  root: THREE.Group;
  spinPart: THREE.Object3D;
  kind: CircusObstacleKind;
  lane: -1 | 0 | 1;
  z: number;
  startZ: number;
  baseY: number;
  speed: number;
  active: boolean;
  resolved: boolean;
}

export interface ConfettiPiece {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  age: number;
  life: number;
  active: boolean;
}

export interface TightropeStageRig {
  root: THREE.Group;
  balancePole: THREE.Group;
}

export interface HumanCannonRig {
  root: THREE.Group;
  barrelPivot: THREE.Group;
  fuseSpark: THREE.Mesh;
  blastFlash: THREE.Mesh;
}

export interface SkyRingTarget {
  root: THREE.Group;
  ringMesh: THREE.Mesh;
  lane: -1 | 0 | 1;
  z: number;
  y: number;
  active: boolean;
  collected: boolean;
}

export interface CircusWorld {
  root: THREE.Group;
  tentChunks: THREE.Group[];
  chunkLength: number;
  frontBossClown: GiantFrontClownRig;
  rearChaser: RearChaserRig;
  tightropeStage: TightropeStageRig;
  humanCannon: HumanCannonRig;
  skyRings: SkyRingTarget[];
  obstacles: CircusObstacle[];
  confetti: ConfettiPiece[];
  finishArch: THREE.Group;
  spawnConfetti: (x: number, y: number, z: number, count?: number) => void;
  dispose: () => void;
}

export function buildCircusWorld(lowMemory: boolean): CircusWorld {
  const root = new THREE.Group();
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

  const makeProceduralTex = (
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
    repeatX = 1,
    repeatY = 1,
  ): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.needsUpdate = true;
    return trackTex(tex);
  };

  const tentWallTex = makeProceduralTex(
    512,
    512,
    (ctx, w, h) => {
      const stripes = ['#dc2626', '#fef3c7', '#dc2626', '#fef3c7', '#dc2626', '#fef3c7'];
      const sw = w / stripes.length;
      for (let i = 0; i < stripes.length; i++) {
        const x = i * sw;
        ctx.fillStyle = stripes[i];
        ctx.fillRect(x, 0, sw + 1, h);
        const fold = ctx.createLinearGradient(x, 0, x + sw, 0);
        fold.addColorStop(0, 'rgba(55, 14, 14, 0.16)');
        fold.addColorStop(0.5, 'rgba(255, 255, 255, 0.14)');
        fold.addColorStop(1, 'rgba(55, 14, 14, 0.18)');
        ctx.fillStyle = fold;
        ctx.fillRect(x, 0, sw, h);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
        ctx.fillRect(x, 0, 3, h);
      }
      // Top decorative golden scallop valance
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, 0, w, 18);
      for (let sx = 0; sx < w; sx += 64) {
        ctx.fillStyle = '#b91c1c';
        ctx.beginPath();
        ctx.arc(sx + 32, 18, 26, 0, Math.PI);
        ctx.fill();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      // Warm wainscot skirt at base
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(0, h - 78, w, 78);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(0, h - 88, w, 12);
    },
    3,
    1,
  );

  const tentRoofTex = makeProceduralTex(
    512,
    256,
    (ctx, w, h) => {
      const stripes = ['#dc2626', '#fef3c7', '#ef4444', '#fef3c7', '#dc2626', '#fef3c7'];
      const sw = w / stripes.length;
      for (let i = 0; i < stripes.length; i++) {
        const x = i * sw;
        ctx.fillStyle = stripes[i];
        ctx.fillRect(x, 0, sw + 1, h);
        ctx.fillStyle = 'rgba(250, 204, 21, 0.7)';
        ctx.fillRect(x, 0, 3, h);
      }
      // Decorative bright circus stars
      ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
      for (let sy = 40; sy < h; sy += 64) {
        for (let sx = sw * 0.5; sx < w; sx += sw) {
          ctx.beginPath();
          ctx.arc(sx, sy, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
    3,
    2,
  );

  const outerFloorTex = makeProceduralTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#b97336';
      ctx.fillRect(0, 0, w, h);
      const tones = ['#c88342', '#b56e2e', '#d18e4b', '#aa6327', '#bf7838', '#b0692b'];
      const pw = w / 8;
      for (let i = 0; i < 8; i++) {
        const x = i * pw;
        ctx.fillStyle = tones[i % tones.length];
        ctx.fillRect(x, 0, pw, h);
        ctx.fillStyle = 'rgba(255, 226, 178, 0.14)';
        ctx.fillRect(x + 8, 0, 9, h);
        ctx.fillStyle = 'rgba(72, 32, 10, 0.36)';
        ctx.fillRect(x, 0, 3, h);
        const jy = ((i * 157) % 410) + 45;
        ctx.fillRect(x, jy, pw, 3);
      }
      for (let s = 0; s < 120; s++) {
        ctx.fillStyle = s % 2 === 0 ? 'rgba(254, 240, 185, 0.18)' : 'rgba(130, 68, 22, 0.12)';
        ctx.beginPath();
        ctx.arc((s * 97) % w, (s * 131) % h, 2 + (s % 4), 0, Math.PI * 2);
        ctx.fill();
      }
    },
    4,
    4,
  );

  const runwayFloorTex = makeProceduralTex(
    512,
    512,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#f59e0b');
      grad.addColorStop(0.08, '#fde68a');
      grad.addColorStop(0.5, '#fef3c7');
      grad.addColorStop(0.92, '#fde68a');
      grad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // Warm subtle sawdust speckles
      for (let s = 0; s < 220; s++) {
        ctx.fillStyle = s % 2 === 0 ? 'rgba(217, 119, 6, 0.14)' : 'rgba(255, 251, 235, 0.28)';
        ctx.beginPath();
        ctx.arc((s * 73) % w, (s * 149) % h, 2 + (s % 5), 0, Math.PI * 2);
        ctx.fill();
      }
      // Subtle outer crimson borders on runway
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(0, 0, 16, h);
      ctx.fillRect(w - 16, 0, 16, h);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(16, 0, 6, h);
      ctx.fillRect(w - 22, 0, 6, h);
    },
    1,
    3,
  );

  // Vibrant Circus Palette (matte finish in 4K so obstacles/props don't glare; stage bulbs keep HDR bloom)
  const makeMatteMat = (params: THREE.MeshStandardMaterialParameters) => {
    const mat = createCartoonMaterial({
      ...params,
      roughness: Math.max(params.roughness ?? 0.7, 0.84),
      metalness: Math.min(params.metalness ?? 0, 0.04),
    });
    if (mat instanceof THREE.MeshStandardMaterial) {
      mat.envMapIntensity = 0.08;
    }
    return trackMat(mat);
  };

  const matRed = makeMatteMat({ color: 0xef4444, roughness: 0.85 });
  const matCream = makeMatteMat({ color: 0xfef3c7, roughness: 0.88 });
  const matYellow = makeMatteMat({ color: 0xfacc15, roughness: 0.84 });
  const matBlue = makeMatteMat({ color: 0x2563eb, roughness: 0.85 });
  const matCyan = makeMatteMat({ color: 0x06b6d4, roughness: 0.84 });
  const matPurple = makeMatteMat({ color: 0x9333ea, roughness: 0.85 });
  const matGreen = makeMatteMat({ color: 0x22c55e, roughness: 0.85 });
  const matOrange = makeMatteMat({ color: 0xf97316, roughness: 0.84 });
  const matWhite = makeMatteMat({ color: 0xf8fafc, roughness: 0.88 });
  const matDark = makeMatteMat({ color: 0x0f172a, roughness: 0.9 });
  const matSandFloor = makeMatteMat({
    color: 0xffffff,
    map: runwayFloorTex ?? undefined,
    roughness: 0.92,
  });
  const matOuterFloor = makeMatteMat({
    color: 0xffffff,
    map: outerFloorTex ?? undefined,
    roughness: 0.9,
  });
  const matTentWall = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tentWallTex ?? undefined,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.1,
    }),
  );
  const matTentRoof = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: tentRoofTex ?? undefined,
      side: THREE.DoubleSide,
    }),
  );
  const matWood = makeMatteMat({ color: 0xb45309, roughness: 0.88 });
  const matFireGlow = makeMatteMat({ color: 0xf97316, roughness: 0.82 });
  const matGoldGlow = makeMatteMat({ color: 0xeab308, roughness: 0.82 });
  const matStageBulbGlow = trackMat(
    new THREE.MeshBasicMaterial({
      color: lowMemory ? 0xfde047 : new THREE.Color(0xfff3a8).multiplyScalar(1.45),
      toneMapped: lowMemory,
    }),
  );

  // ---------------------------------------------------------------------------
  // 1. Looping Big Top Circus Runway Chunks (Red & Cream Tent Arch + Flags!)
  // ---------------------------------------------------------------------------
  const chunkLength = 24;
  const numChunks = lowMemory ? 6 : 8;
  const tentChunks: THREE.Group[] = [];

  const outerFloorGeo = trackGeo(new THREE.BoxGeometry(24, 0.24, chunkLength));
  const floorGeo = trackGeo(new THREE.BoxGeometry(10.5, 0.3, chunkLength));
  const curbGeo = trackGeo(new THREE.BoxGeometry(0.65, 0.65, chunkLength));
  const stripeGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.04, 4.5));
  const pillarGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.44, 10.5, 8));
  const sideWallGeo = trackGeo(new THREE.PlaneGeometry(chunkLength, 10.6));
  const standTier1Geo = trackGeo(new THREE.BoxGeometry(3.2, 0.95, chunkLength - 0.4));
  const standTier2Geo = trackGeo(new THREE.BoxGeometry(1.9, 1.85, chunkLength - 0.4));
  const flagGeo = trackGeo(new THREE.ConeGeometry(0.45, 0.85, 3));
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.22, 8, 6));

  // Build seamless vaulted Big Top roof spanning from x = -10.2 to +10.2 (zero ceiling gaps!)
  const buildClassicVaultGeo = () => {
    const segs = lowMemory ? 12 : 18;
    const halfW = 10.2;
    const baseY = 9.6;
    const peakRise = 5.2;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let iz = 0; iz <= 1; iz++) {
      const z = iz === 0 ? -chunkLength : 0;
      for (let ix = 0; ix <= segs; ix++) {
        const u = ix / segs;
        const x = -halfW + u * halfW * 2;
        const y = baseY + Math.sin(u * Math.PI) * peakRise;
        positions.push(x, y, z);
        uvs.push(u, iz);
      }
    }
    const stride = segs + 1;
    for (let ix = 0; ix < segs; ix++) {
      const a = ix;
      const b = ix + 1;
      const c = stride + ix;
      const d = stride + ix + 1;
      indices.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return trackGeo(g);
  };
  const roofVaultGeo = buildClassicVaultGeo();

  const pennantMats = [matRed, matYellow, matCyan, matPurple, matGreen];

  for (let i = 0; i < numChunks; i++) {
    const chunk = new THREE.Group();
    chunk.position.set(0, 0, (1 - i) * chunkLength);

    // Full-width Wooden Circus Floor extending underneath stands & tent walls (no black outer ground!)
    const outerFloor = new THREE.Mesh(outerFloorGeo, matOuterFloor);
    outerFloor.position.set(0, -0.24, -chunkLength * 0.5);
    outerFloor.userData.__noOutline = true;
    chunk.add(outerFloor);

    // Sawdust / Golden Circus Runway Floor
    const floor = new THREE.Mesh(floorGeo, matSandFloor);
    floor.position.set(0, -0.15, -chunkLength * 0.5);
    floor.userData.__noOutline = true;
    chunk.add(floor);

    // Striped Red & White Circus Ring Curbs (Left & Right)
    const curbL = new THREE.Mesh(curbGeo, i % 2 === 0 ? matRed : matWhite);
    curbL.position.set(-5.4, 0.28, -chunkLength * 0.5);
    curbL.userData.__noOutline = true;
    chunk.add(curbL);

    const curbR = new THREE.Mesh(curbGeo, i % 2 === 0 ? matWhite : matRed);
    curbR.position.set(5.4, 0.28, -chunkLength * 0.5);
    curbR.userData.__noOutline = true;
    chunk.add(curbR);

    // Lane dividers on the circus runway
    for (let s = 0; s < 3; s++) {
      const zPos = -s * 8 - 4;
      const sL = new THREE.Mesh(stripeGeo, matRed);
      sL.position.set(-1.35, 0.02, zPos);
      sL.userData.__noOutline = true;
      chunk.add(sL);

      const sR = new THREE.Mesh(stripeGeo, matRed);
      sR.position.set(1.35, 0.02, zPos);
      sR.userData.__noOutline = true;
      chunk.add(sR);
    }

    // Continuous striped vaulted Big Top roof (seals overhead completely with zero gaps!)
    const roofVault = new THREE.Mesh(roofVaultGeo, matTentRoof);
    roofVault.userData.__noOutline = true;
    chunk.add(roofVault);

    // Circus Tent Wooden Poles, Striped Drapery Side Walls + 2-Tier Spectator Stands
    for (const side of [-1, 1] as const) {
      const pole = new THREE.Mesh(pillarGeo, matWood);
      pole.position.set(side * 7.8, 5.2, -12);
      pole.userData.__noOutline = true;
      chunk.add(pole);

      // Full-height Red & Cream Striped Big Top Tent Side Wall
      const wall = new THREE.Mesh(sideWallGeo, matTentWall);
      wall.position.set(side * 9.8, 5.0, -chunkLength * 0.5);
      wall.rotation.y = side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      wall.userData.__noOutline = true;
      chunk.add(wall);

      // Circus spectator stands (2 colorful grounded tiers sitting cleanly on the wooden floor)
      const stand1 = new THREE.Mesh(standTier1Geo, i % 2 === 0 ? matBlue : matPurple);
      stand1.position.set(side * 7.6, 0.36, -chunkLength * 0.5);
      stand1.userData.__noOutline = true;
      chunk.add(stand1);

      const stand2 = new THREE.Mesh(standTier2Geo, i % 2 === 0 ? matRed : matYellow);
      stand2.position.set(side * 8.65, 0.82, -chunkLength * 0.5);
      stand2.userData.__noOutline = true;
      chunk.add(stand2);

      // Warm marquee bulb on top of each pole (HDR stage light only)
      const bulb = new THREE.Mesh(bulbGeo, matStageBulbGlow);
      bulb.position.set(side * 7.2, 8.8, -12);
      bulb.userData.__noOutline = true;
      chunk.add(bulb);
    }

    // Overhead festive triangle pennant banner string across the runway!
    const bannerZ = -12;
    for (let f = -5; f <= 5; f++) {
      const sag = (1 - (f * f) / 28) * 1.1;
      const flag = new THREE.Mesh(flagGeo, pennantMats[Math.abs(f + i) % pennantMats.length]);
      flag.position.set(f * 1.25, 8.5 - sag, bannerZ);
      flag.rotation.x = Math.PI; // point down
      flag.userData.__noOutline = true;
      chunk.add(flag);
    }

    freezeStaticHierarchy(chunk, true);
    root.add(chunk);
    tentChunks.push(chunk);
  }

  // ---------------------------------------------------------------------------
  // 2. GIANT FRONT BOSS CLOWN ("El Gran Payaso") — ALWAYS IN FRONT OF YOU!
  //    Looms HUGE (~12m tall) on the far end of the runway, throwing obstacles!
  // ---------------------------------------------------------------------------
  const makeClownHead = (hairMat: THREE.Material, hatMat: THREE.Material) => {
    const headGroup = new THREE.Group();
    const skull = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.75, 16, 14)), matWhite);
    headGroup.add(skull);

    // Big shiny red clown nose!
    const nose = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.52, 12, 10)), matRed);
    nose.position.set(0, -0.08, 1.72);
    headGroup.add(nose);

    // Big joyful eyes + blue clown eye-makeup diamonds
    for (const sx of [-1, 1] as const) {
      const eyeBg = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.72, 0.16)), matCyan);
      eyeBg.position.set(sx * 0.62, 0.45, 1.48);
      eyeBg.rotation.z = Math.PI * 0.25;
      headGroup.add(eyeBg);

      const pupil = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), matDark);
      pupil.position.set(sx * 0.62, 0.45, 1.62);
      headGroup.add(pupil);

      // Rosy cheeks
      const cheek = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.32, 10, 8)), matOrange);
      cheek.scale.set(1, 0.7, 0.4);
      cheek.position.set(sx * 1.05, -0.22, 1.42);
      headGroup.add(cheek);

      // Fluffy curly clown hair tufts on sides!
      for (let h = 0; h < 3; h++) {
        const tuft = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.68, 10, 8)), hairMat);
        tuft.position.set(sx * (1.72 + (h === 1 ? 0.22 : 0)), 0.1 + (h - 1) * 0.72, -0.1);
        headGroup.add(tuft);
      }
    }

    // Wide painted red smile
    const smile = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.76, 0.16, 8, 16, Math.PI)),
      matRed,
    );
    smile.position.set(0, -0.45, 1.45);
    smile.rotation.z = Math.PI;
    headGroup.add(smile);

    // Pointy Polka-Dot Circus Hat
    const hatBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.15, 1.25, 0.26, 14)), matYellow);
    hatBase.position.set(0, 1.62, 0);
    headGroup.add(hatBase);

    const hatCone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.95, 2.2, 14)), hatMat);
    hatCone.position.set(0, 2.75, 0);
    hatCone.rotation.z = 0.14;
    headGroup.add(hatCone);

    const pomPom = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.38, 10, 8)), matYellow);
    pomPom.position.set(-0.28, 3.85, 0);
    headGroup.add(pomPom);

    return { headGroup, nose };
  };

  const bossRoot = new THREE.Group();
  bossRoot.position.set(0, 0, -42); // Always visible ahead on the horizon!

  // Giant striped torso & puffy ruffled collar
  const bossBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.3, 3.4, 5.2, 14)), matBlue);
  bossBody.position.set(0, 2.6, 0);
  bossRoot.add(bossBody);

  // Giant yellow & red buttons on belly
  for (let b = 0; b < 3; b++) {
    const btn = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.45, 10, 8)), b % 2 === 0 ? matYellow : matRed);
    btn.scale.set(1, 1, 0.45);
    btn.position.set(0, 1.5 + b * 1.15, 2.75 - b * 0.22);
    bossRoot.add(btn);
  }

  // Giant ruffled circus collar
  const collar = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.25, 0.55, 8, 18)), matYellow);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.set(0, 5.25, 0);
  bossRoot.add(collar);

  // Oversized Bowtie
  const bowL = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.75, 1.3, 4)), matRed);
  bowL.rotation.z = -Math.PI * 0.5;
  bowL.position.set(-0.75, 4.9, 2.35);
  const bowR = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.75, 1.3, 4)), matRed);
  bowR.rotation.z = Math.PI * 0.5;
  bowR.position.set(0.75, 4.9, 2.35);
  bossRoot.add(bowL, bowR);

  const { headGroup: bossHead, nose: bossNose } = makeClownHead(matOrange, matPurple);
  bossHead.position.set(0, 7.1, 0);
  bossRoot.add(bossHead);

  // Giant Left & Right Throwing Arms with Big White Gloves!
  const makeBossArm = (side: -1 | 1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 2.85, 4.6, 0.3);
    const sleeve = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.55, 0.68, 3.2, 10)),
      side === -1 ? matRed : matGreen,
    );
    sleeve.position.set(side * 1.1, -0.4, 0.6);
    sleeve.rotation.z = side * 0.72;
    sleeve.rotation.x = 0.5;
    const glove = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.95, 12, 10)), matWhite);
    glove.position.set(side * 2.1, -1.1, 1.55);
    armPivot.add(sleeve, glove);
    return armPivot;
  };

  const bossLeftArm = makeBossArm(-1);
  const bossRightArm = makeBossArm(1);
  bossRoot.add(bossLeftArm, bossRightArm);
  root.add(bossRoot);

  const frontBossClown: GiantFrontClownRig = {
    root: bossRoot,
    head: bossHead,
    leftArm: bossLeftArm,
    rightArm: bossRightArm,
    nose: bossNose,
  };

  // ---------------------------------------------------------------------------
  // 3. REAR SURPRISE CHASER (Revealed during 180° Camera Whip-Turn Look-Backs!)
  //    Mode A: Second Cheeky Clown pedaling a Giant Unicycle right behind you!
  //    Mode B: Giant Striped Circus Cannonball rolling straight at your heels!
  // ---------------------------------------------------------------------------
  const rearRoot = new THREE.Group();
  rearRoot.position.set(0, 0, 10); // Behind the player (+Z)
  rearRoot.visible = false;

  // Cheeky Unicycle Clown (scaled to ~3.4m tall, hilarious up close!)
  const rearClownGroup = new THREE.Group();
  rearClownGroup.rotation.y = Math.PI; // Faces -Z (chasing toward the player!)

  const unicycleWheel = new THREE.Group();
  unicycleWheel.position.set(0, 1.05, 0);
  const tire = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.95, 0.2, 8, 18)), matDark);
  tire.rotation.y = Math.PI * 0.5;
  const hub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.28, 10)), matYellow);
  hub.rotation.z = Math.PI * 0.5;
  const spoke1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 1.8, 0.14)), matRed);
  const spoke2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.14, 1.8)), matCyan);
  unicycleWheel.add(tire, hub, spoke1, spoke2);
  rearClownGroup.add(unicycleWheel);

  const seatPost = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 1.25, 8)), matYellow);
  seatPost.position.set(0, 1.65, 0);
  rearClownGroup.add(seatPost);

  const chaserBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.65, 0.85, 1.5, 12)), matPurple);
  chaserBody.position.set(0, 2.75, 0);
  rearClownGroup.add(chaserBody);

  const { headGroup: chaserHead } = makeClownHead(matGreen, matRed);
  chaserHead.scale.setScalar(0.45);
  chaserHead.position.set(0, 4.15, 0);
  rearClownGroup.add(chaserHead);

  // Arms waving wildly in the air!
  for (const sx of [-1, 1] as const) {
    const arm = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 1.4, 8)), matYellow);
    arm.position.set(sx * 1.15, 3.4, 0.2);
    arm.rotation.z = sx * -0.75;
    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.34, 10, 8)), matWhite);
    hand.position.set(sx * 1.65, 3.85, 0.25);
    rearClownGroup.add(arm, hand);
  }
  rearRoot.add(rearClownGroup);

  // Alternate Rear Surprise: Giant Rolling Striped Circus Ball / Cannonball!
  const cannonballGroup = new THREE.Group();
  cannonballGroup.position.set(0, 2.5, 0);
  const giantBall = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.45, 16, 14)), matRed);
  const band1 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.44, 0.26, 8, 22)), matYellow);
  const band2 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(2.44, 0.26, 8, 22)), matCyan);
  band2.rotation.y = Math.PI * 0.5;
  cannonballGroup.add(giantBall, band1, band2);
  cannonballGroup.visible = false;
  rearRoot.add(cannonballGroup);

  root.add(rearRoot);
  const rearChaser: RearChaserRig = {
    root: rearRoot,
    clownGroup: rearClownGroup,
    unicycleWheel,
    cannonballGroup,
  };

  // ---------------------------------------------------------------------------
  // 4. Circus Obstacles Pool (Thrown by the Giant Front Clown!)
  // ---------------------------------------------------------------------------
  const obstacles: CircusObstacle[] = [];

  // A) 3 Rolling Fire Rings / Circus Barrels (JUMP!)
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const spin = new THREE.Group();
    const log = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.52, 0.52, 7.6, 12)), matOrange);
    log.rotation.z = Math.PI * 0.5;
    const stripe1 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.56, 0.1, 6, 14)), matFireGlow);
    stripe1.rotation.y = Math.PI * 0.5;
    stripe1.position.x = -2.2;
    const stripe2 = stripe1.clone();
    stripe2.position.x = 0;
    const stripe3 = stripe1.clone();
    stripe3.position.x = 2.2;
    spin.add(log, stripe1, stripe2, stripe3);
    spin.position.y = 0.56;
    g.add(spin);
    g.visible = false;
    root.add(g);
    obstacles.push({
      root: g,
      spinPart: spin,
      kind: 'fire-ring',
      lane: 0,
      z: -42,
      startZ: -42,
      baseY: 0,
      speed: 22,
      active: false,
      resolved: false,
    });
  }

  // B) 3 Overhead Trapeze Bars (DUCK!)
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const bar = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 8.2, 10)), matYellow);
    bar.rotation.z = Math.PI * 0.5;
    bar.position.y = 1.85;
    const banner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(7.6, 0.65, 0.16)), matPurple);
    banner.position.y = 2.22;
    const ropeL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 8, 6)), matWhite);
    ropeL.position.set(-3.9, 5.8, 0);
    const ropeR = ropeL.clone();
    ropeR.position.set(3.9, 5.8, 0);
    g.add(bar, banner, ropeL, ropeR);
    g.visible = false;
    root.add(g);
    obstacles.push({
      root: g,
      spinPart: bar,
      kind: 'trapeze-bar',
      lane: 0,
      z: -42,
      startZ: -42,
      baseY: 0,
      speed: 21,
      active: false,
      resolved: false,
    });
  }

  // C) 4 Giant Bouncing Circus Balls / Cream Pies (DODGE LEFT / RIGHT!)
  for (let i = 0; i < 4; i++) {
    const isPie = i % 2 === 1;
    const g = new THREE.Group();
    const spin = new THREE.Group();

    if (isPie) {
      // Giant Cartoon Cream Pie flying toward your face!
      const tin = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.1, 0.85, 0.3, 14)), matCyan);
      tin.rotation.x = Math.PI * 0.5;
      const cream = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.95, 12, 10)), matWhite);
      cream.scale.set(1, 1, 0.55);
      cream.position.z = 0.22;
      const cherry = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.26, 10, 8)), matRed);
      cherry.position.z = 0.72;
      spin.add(tin, cream, cherry);
      spin.position.y = 1.45;
    } else {
      // Giant Striped Circus Ball!
      const ball = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.18, 14, 12)), matYellow);
      const band = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.16, 0.18, 6, 18)), matRed);
      const bandB = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.16, 0.18, 6, 18)), matBlue);
      bandB.rotation.y = Math.PI * 0.5;
      spin.add(ball, band, bandB);
      spin.position.y = 1.18;
    }

    g.add(spin);
    g.visible = false;
    root.add(g);
    obstacles.push({
      root: g,
      spinPart: spin,
      kind: isPie ? 'cream-pie' : 'circus-ball',
      lane: 0,
      z: -42,
      startZ: -42,
      baseY: 0,
      speed: 24,
      active: false,
      resolved: false,
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Golden Circus Finish Arch
  // ---------------------------------------------------------------------------
  const finishArch = new THREE.Group();
  const postL = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.45, 0.5, 6.2, 10)), matRed);
  postL.position.set(-4.8, 3.1, 0);
  const postR = postL.clone();
  postR.position.set(4.8, 3.1, 0);
  const topSign = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.6, 1.4, 0.7)), matYellow);
  topSign.position.set(0, 6.1, 0);
  finishArch.add(postL, postR, topSign);
  finishArch.visible = false;
  root.add(finishArch);

  // ---------------------------------------------------------------------------
  // 6. Zero-Allocation Confetti Pool
  // ---------------------------------------------------------------------------
  const confetti: ConfettiPiece[] = [];
  const confGeo = trackGeo(new THREE.PlaneGeometry(0.3, 0.18));
  const confCount = lowMemory ? 96 : 180;
  const confColors = [0xef4444, 0xfacc15, 0x06b6d4, 0x22c55e, 0xd946ef, 0xf97316];

  for (let i = 0; i < confCount; i++) {
    const m = new THREE.Mesh(
      confGeo,
      trackMat(
        new THREE.MeshBasicMaterial({
          color: confColors[i % confColors.length],
          side: THREE.DoubleSide,
        }),
      ),
    );
    m.visible = false;
    m.userData.__noOutline = true;
    root.add(m);
    confetti.push({
      mesh: m,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      age: 0,
      life: 0.9,
      active: false,
    });
  }

  const spawnConfetti = (x: number, y: number, z: number, count = 14) => {
    let n = 0;
    for (const c of confetti) {
      if (!c.active) {
        c.active = true;
        c.age = 0;
        c.life = 0.85 + Math.random() * 0.65;
        c.vx = (Math.random() - 0.5) * 11.5;
        c.vy = 3.2 + Math.random() * 6.8;
        c.vz = (Math.random() - 0.5) * 9.0;
        c.rx = (Math.random() - 0.5) * 16;
        c.ry = (Math.random() - 0.5) * 16;
        c.mesh.position.set(x, y, z);
        c.mesh.visible = true;
        n++;
        if (n >= count) break;
      }
    }
  };

  // ---------------------------------------------------------------------------
  // 5B. HIGH-WIRE TIGHTROPE STAGE ("Cuerda Floja · Brazos en Cruz")
  // ---------------------------------------------------------------------------
  const tightropeRoot = new THREE.Group();
  tightropeRoot.visible = false;

  // Taut golden high-wire stretching straight ahead!
  const wireMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 62, 10)),
    matGoldGlow,
  );
  wireMesh.rotation.x = Math.PI * 0.5;
  wireMesh.position.set(0, 0.08, -28);
  wireMesh.userData.__noOutline = true;
  tightropeRoot.add(wireMesh);

  // Side guide markers (subtle floating glowing ribbons along the wire)
  for (let m = 0; m < 8; m++) {
    const knot = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.16, 0.04, 6, 12)), matRed);
    knot.position.set(0, 0.08, -m * 7 - 3);
    knot.userData.__noOutline = true;
    tightropeRoot.add(knot);
  }

  // Deep circus floor + criss-cross safety net far below (gives thrilling sense of height!)
  const deepPitFloor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(34, 90)), matDark);
  deepPitFloor.rotation.x = -Math.PI * 0.5;
  deepPitFloor.position.set(0, -8.5, -26);
  deepPitFloor.userData.__noOutline = true;
  tightropeRoot.add(deepPitFloor);

  // Safety net bars below at y = -5.5
  const netMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 }));
  const netLongGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.08, 66));
  for (let nx = -6; nx <= 6; nx += 2) {
    const bar = new THREE.Mesh(netLongGeo, netMat);
    bar.position.set(nx, -5.5, -26);
    bar.userData.__noOutline = true;
    tightropeRoot.add(bar);
  }
  const netCrossGeo = trackGeo(new THREE.BoxGeometry(14, 0.08, 0.12));
  for (let nz = 0; nz < 14; nz++) {
    const bar = new THREE.Mesh(netCrossGeo, netMat);
    bar.position.set(0, -5.5, -nz * 4.5 + 2);
    bar.userData.__noOutline = true;
    tightropeRoot.add(bar);
  }

  // First-person Circus Balancing Pole (attached to camera — tilts live with your balance!)
  const balancePole = new THREE.Group();
  const poleRod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 3.4, 8)), matYellow);
  poleRod.rotation.z = Math.PI * 0.5;
  const tipL = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.12, 8, 8)), matRed);
  tipL.position.x = -1.72;
  const tipR = tipL.clone();
  tipR.position.x = 1.72;
  const gloveL = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 8, 8)), matWhite);
  gloveL.position.set(-0.52, -0.02, 0.06);
  const gloveR = gloveL.clone();
  gloveR.position.set(0.52, -0.02, 0.06);
  balancePole.add(poleRod, tipL, tipR, gloveL, gloveR);
  balancePole.visible = false;
  root.add(balancePole);

  root.add(tightropeRoot);
  const tightropeStage: TightropeStageRig = { root: tightropeRoot, balancePole };

  // ---------------------------------------------------------------------------
  // 5C. COLOSSAL HUMAN CIRCUS CANNON + MID-AIR GOLDEN SKY RINGS!
  // ---------------------------------------------------------------------------
  const cannonRoot = new THREE.Group();
  cannonRoot.visible = false;

  // Heavy wooden circus carriage base + giant wheels
  const carriage = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 1.0, 4.4)), matWood);
  carriage.position.set(0, 1.0, 0);
  cannonRoot.add(carriage);

  const wheelGeo = trackGeo(new THREE.CylinderGeometry(1.1, 1.1, 0.36, 14));
  for (const sx of [-1.85, 1.85]) {
    for (const sz of [-1.25, 1.25]) {
      const wheel = new THREE.Mesh(wheelGeo, matYellow);
      wheel.rotation.z = Math.PI * 0.5;
      wheel.position.set(sx, 1.1, sz);
      cannonRoot.add(wheel);
    }
  }

  // Tilted colossal red-and-gold cannon barrel aiming up toward the Big Top!
  const barrelPivot = new THREE.Group();
  barrelPivot.position.set(0, 2.2, 0.2);
  barrelPivot.rotation.x = 0.58; // tilted dramatically upward!

  const barrelBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.35, 1.55, 6.2, 16)), matRed);
  barrelBody.rotation.x = Math.PI * 0.5;
  barrelBody.position.set(0, 0, -1.2);
  barrelPivot.add(barrelBody);

  const goldRing1 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.42, 0.16, 8, 20)), matYellow);
  goldRing1.position.set(0, 0, -4.15);
  const goldRing2 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.48, 0.14, 8, 20)), matYellow);
  goldRing2.position.set(0, 0, -1.2);
  const goldRing3 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.56, 0.18, 8, 20)), matYellow);
  goldRing3.position.set(0, 0, 1.7);
  barrelPivot.add(goldRing1, goldRing2, goldRing3);

  const barrelHole = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(1.22, 16)), matDark);
  barrelHole.position.set(0, 0, -4.32);
  barrelHole.rotation.y = Math.PI;
  barrelHole.userData.__noOutline = true;
  barrelPivot.add(barrelHole);

  const fuseSpark = new THREE.Mesh(trackGeo(new THREE.OctahedronGeometry(0.42, 0)), matGoldGlow);
  fuseSpark.position.set(0, 1.4, 2.2);
  fuseSpark.userData.__noOutline = true;
  barrelPivot.add(fuseSpark);

  const blastFlash = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.3, 12, 10)), matFireGlow);
  blastFlash.position.set(0, 0, -4.8);
  blastFlash.visible = false;
  blastFlash.userData.__noOutline = true;
  barrelPivot.add(blastFlash);

  cannonRoot.add(barrelPivot);
  root.add(cannonRoot);

  const humanCannon: HumanCannonRig = {
    root: cannonRoot,
    barrelPivot,
    fuseSpark,
    blastFlash,
  };

  // 10 Giant Spinning Golden Sky-Rings suspended high in mid-air for the Human Cannon flight!
  const skyRings: SkyRingTarget[] = [];
  const skyRingGeo = trackGeo(new THREE.TorusGeometry(2.55, 0.28, 10, 24));
  const skyStarGeo = trackGeo(new THREE.OctahedronGeometry(0.45, 0));

  for (let i = 0; i < 10; i++) {
    const rg = new THREE.Group();
    const ringMesh = new THREE.Mesh(skyRingGeo, i % 2 === 0 ? matGoldGlow : matFireGlow);
    ringMesh.userData.__noOutline = true;
    rg.add(ringMesh);

    for (let s = 0; s < 4; s++) {
      const ang = (s / 4) * Math.PI * 2;
      const star = new THREE.Mesh(skyStarGeo, matWhite);
      star.position.set(Math.cos(ang) * 2.55, Math.sin(ang) * 2.55, 0);
      star.userData.__noOutline = true;
      rg.add(star);
    }

    rg.visible = false;
    root.add(rg);
    skyRings.push({
      root: rg,
      ringMesh,
      lane: 0,
      z: -60,
      y: 6.5,
      active: false,
      collected: false,
    });
  }

  return {
    root,
    tentChunks,
    chunkLength,
    frontBossClown,
    rearChaser,
    tightropeStage,
    humanCannon,
    skyRings,
    obstacles,
    confetti,
    finishArch,
    spawnConfetti,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
