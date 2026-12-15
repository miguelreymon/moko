import * as THREE from 'three';
import {
  type CartoonMaterial,
  createCartoonMaterial,
  freezeStaticHierarchy,
} from '../../utils/tvPerformance';

export const LAVA_LANE_X = [-2.9, 0, 2.9] as const;

export interface SafePillar {
  laneIdx: 0 | 1 | 2;
  group: THREE.Group;
  topMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  topMat: CartoonMaterial;
  ringMat: CartoonMaterial;
  baseY: number;
  currentY: number;
  state: 'SAFE' | 'WARNING' | 'SUNK';
  timer: number;
}

export interface LavaWaveHazard {
  mesh: THREE.Group;
  active: boolean;
  z: number;
  speed: number;
  hitP1: boolean;
  hitP2: boolean;
}

export interface LavaStarCollectible {
  mesh: THREE.Mesh;
  laneIdx: 0 | 1 | 2;
  active: boolean;
  respawnTimer: number;
  baseY: number;
}

export interface LavaBubble {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  phase: number;
  speed: number;
  maxScale: number;
}

export interface LavaArenaWorld {
  group: THREE.Group;
  lavaMesh: THREE.Mesh;
  lavaBasePos: Float32Array;
  lavaMat: CartoonMaterial;
  pillars: [SafePillar, SafePillar, SafePillar];
  wave: LavaWaveHazard;
  stars: LavaStarCollectible[];
  bubbles: LavaBubble[];
  dispose: () => void;
}

function makeLavaTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich molten orange base
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(0, 0, 512, 512);

    // Bright yellow-gold hot magma cells
    for (let i = 0; i < 42; i++) {
      const x = (Math.sin(i * 19.3) * 0.5 + 0.5) * 512;
      const y = (Math.cos(i * 11.7) * 0.5 + 0.5) * 512;
      const r = 28 + (i % 5) * 16;
      const grad = ctx.createRadialGradient(x, y, 4, x, y, r);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.55, '#f97316');
      grad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dark cooled volcanic crust islands
    ctx.fillStyle = 'rgba(124, 45, 18, 0.55)';
    for (let i = 0; i < 24; i++) {
      const x = ((i * 97) % 512);
      const y = ((i * 173) % 512);
      ctx.beginPath();
      ctx.ellipse(x, y, 18 + (i % 4) * 7, 11 + (i % 3) * 5, i * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function buildLavaArenaWorld(options?: { isLowPerf?: boolean }): LavaArenaWorld {
  const isLowPerf = Boolean(options?.isLowPerf);
  const group = new THREE.Group();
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

  // 1. Animated Molten Lava Sea
  const lavaTex = makeLavaTexture();
  textures.push(lavaTex);

  const segs = isLowPerf ? 12 : 24;
  const lavaGeo = trackGeo(new THREE.PlaneGeometry(150, 150, segs, segs));
  lavaGeo.rotateX(-Math.PI / 2);
  const posAttr = lavaGeo.attributes.position as THREE.BufferAttribute;
  const lavaBasePos = new Float32Array(posAttr.array.length);
  lavaBasePos.set(posAttr.array as Float32Array);

  const lavaMat = trackMat(
    createCartoonMaterial({
      map: lavaTex,
      emissiveMap: lavaTex,
      emissive: new THREE.Color(0xff5500),
      emissiveIntensity: 0.9,
      roughness: 0.45,
      metalness: 0.05,
    }),
  );
  const lavaMesh = new THREE.Mesh(lavaGeo, lavaMat);
  lavaMesh.position.y = -0.35;
  lavaMesh.receiveShadow = true;
  group.add(lavaMesh);

  // 2. Three Composite Multi-Part Safe Stepping Islands (Left, Center, Right)
  const rockBaseMat = trackMat(
    createCartoonMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.08 }),
  );
  const trimStoneMat = trackMat(
    createCartoonMaterial({ color: 0x475569, roughness: 0.72, metalness: 0.12 }),
  );

  const pillarBaseGeo = trackGeo(new THREE.CylinderGeometry(1.18, 1.48, 2.2, 10));
  const pillarNeckGeo = trackGeo(new THREE.CylinderGeometry(1.26, 1.15, 0.42, 12));
  const pillarTopGeo = trackGeo(new THREE.CylinderGeometry(1.22, 1.24, 0.28, 16));
  const pillarRingGeo = trackGeo(new THREE.TorusGeometry(1.24, 0.09, 10, 28));

  const createPillar = (laneIdx: 0 | 1 | 2): SafePillar => {
    const pGroup = new THREE.Group();
    pGroup.position.set(LAVA_LANE_X[laneIdx], 0, 0);

    const base = new THREE.Mesh(pillarBaseGeo, rockBaseMat);
    base.position.y = -0.3;
    base.castShadow = true;
    base.receiveShadow = true;
    pGroup.add(base);

    const neck = new THREE.Mesh(pillarNeckGeo, trimStoneMat);
    neck.position.y = 0.75;
    neck.castShadow = true;
    neck.receiveShadow = true;
    pGroup.add(neck);

    const topMat = trackMat(
      createCartoonMaterial({
        color: 0x84cc16,
        roughness: 0.55,
        metalness: 0.04,
      }),
    );
    const topMesh = new THREE.Mesh(pillarTopGeo, topMat);
    topMesh.position.y = 1.02;
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    pGroup.add(topMesh);

    const ringMat = trackMat(
      createCartoonMaterial({
        color: 0xfef08a,
        emissive: 0x000000,
        emissiveIntensity: 0.5,
        roughness: 0.35,
      }),
    );
    const ringMesh = new THREE.Mesh(pillarRingGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = 1.14;
    pGroup.add(ringMesh);

    freezeStaticHierarchy(pGroup, true);
    group.add(pGroup);
    return {
      laneIdx,
      group: pGroup,
      topMesh,
      ringMesh,
      topMat,
      ringMat,
      baseY: 0,
      currentY: 0,
      state: 'SAFE',
      timer: 0,
    };
  };

  const pillars: [SafePillar, SafePillar, SafePillar] = [
    createPillar(0),
    createPillar(1),
    createPillar(2),
  ];

  // 3. Natural Basalt Volcano Perimeter & Distant Peaks (no boxy void)
  const cliffMat = trackMat(
    createCartoonMaterial({ color: 0x27272a, roughness: 0.92, metalness: 0.04 }),
  );
  const volcanoCapMat = trackMat(
    createCartoonMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.75,
      roughness: 0.5,
    }),
  );

  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 0));
  const peakGeo = trackGeo(new THREE.ConeGeometry(7.5, 16, 7));
  const craterGlowGeo = trackGeo(new THREE.CylinderGeometry(1.6, 2.2, 1.2, 8));

  // Distant volcanic mountain peaks along horizon
  const peakPositions: Array<[number, number, number, number]> = [
    [-26, -34, 1.3, 0.2],
    [-9, -42, 1.65, 0.8],
    [13, -38, 1.4, -0.4],
    [29, -32, 1.25, 0.5],
    [-36, -12, 1.1, 0.9],
    [36, -14, 1.15, -0.6],
  ];
  for (const [px, pz, scale, rotY] of peakPositions) {
    const volcano = new THREE.Group();
    volcano.position.set(px, -0.5, pz);
    volcano.rotation.y = rotY;
    volcano.scale.setScalar(scale);

    const body = new THREE.Mesh(peakGeo, cliffMat);
    body.position.y = 7.2;
    volcano.add(body);

    const glow = new THREE.Mesh(craterGlowGeo, volcanoCapMat);
    glow.position.y = 14.3;
    volcano.add(glow);

    freezeStaticHierarchy(volcano);
    group.add(volcano);
  }

  // Scattered basalt rocks framing the midground magma bay (InstancedMesh)
  const rockCount = 24;
  const rockInst = new THREE.InstancedMesh(rockGeo, cliffMat, rockCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 1.45 - Math.PI * 0.72;
    const radius = 12 + (i % 4) * 4.5;
    dummy.position.set(
      Math.sin(angle) * radius,
      -0.3 + (i % 3) * 0.25,
      -Math.cos(angle) * radius - 4,
    );
    const s = 1.1 + (i % 5) * 0.45;
    dummy.scale.set(s * 1.25, s * 0.85, s);
    dummy.rotation.set(i * 0.4, i * 0.9, i * 0.2);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  rockInst.computeBoundingSphere();
  freezeStaticHierarchy(rockInst);
  group.add(rockInst);

  // 4. Sweeping Molten Wave Wall ("¡Salta la ola de lava!")
  const waveGroup = new THREE.Group();
  const waveMat = trackMat(
    createCartoonMaterial({
      color: 0xff6b00,
      emissive: 0xff3d00,
      emissiveIntensity: 1.05,
      roughness: 0.28,
      metalness: 0.1,
    }),
  );
  const waveCoreGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.56, 10.6, 12));
  waveCoreGeo.rotateZ(Math.PI / 2);
  const waveCore = new THREE.Mesh(waveCoreGeo, waveMat);
  waveCore.position.y = 1.42;
  waveGroup.add(waveCore);

  const crestGeo = trackGeo(new THREE.SphereGeometry(0.42, 10, 8));
  for (let i = -4; i <= 4; i++) {
    const crest = new THREE.Mesh(crestGeo, volcanoCapMat);
    crest.position.set(i * 1.15, 1.85 + Math.abs(i % 2) * 0.16, 0);
    waveGroup.add(crest);
  }
  waveGroup.visible = false;
  waveGroup.position.set(0, 0, -28);
  freezeStaticHierarchy(waveGroup, true);
  group.add(waveGroup);

  const wave: LavaWaveHazard = {
    mesh: waveGroup,
    active: false,
    z: -28,
    speed: 10.5,
    hitP1: false,
    hitP2: false,
  };

  // 5. Collectible Golden Jump Stars (hovering above each pillar)
  const starGeo = trackGeo(new THREE.OctahedronGeometry(0.44, 0));
  const starMat = trackMat(
    createCartoonMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 0.45,
      metalness: 0.78,
      roughness: 0.18,
    }),
  );
  const stars: LavaStarCollectible[] = ([0, 1, 2] as const).map((laneIdx) => {
    const m = new THREE.Mesh(starGeo, starMat);
    m.position.set(LAVA_LANE_X[laneIdx], 2.75, 0);
    m.castShadow = true;
    group.add(m);
    return {
      mesh: m,
      laneIdx,
      active: laneIdx === 1,
      respawnTimer: laneIdx === 1 ? 0 : 1.5 + laneIdx * 1.2,
      baseY: 2.75,
    };
  });
  stars.forEach((s) => {
    s.mesh.visible = s.active;
  });

  // 6. Rising & Popping Lava Bubbles across the magma bay
  const bubbleGeo = trackGeo(new THREE.SphereGeometry(0.28, 8, 6));
  const bubbles: LavaBubble[] = [];
  const bubbleCount = isLowPerf ? 10 : 18;
  for (let i = 0; i < bubbleCount; i++) {
    const m = new THREE.Mesh(bubbleGeo, volcanoCapMat);
    const bx = (Math.sin(i * 4.7) * 0.5) * 22;
    const bz = -2 - (i % 6) * 3.8 + (i % 2) * 1.4;
    m.position.set(bx, -0.3, bz);
    group.add(m);
    bubbles.push({
      mesh: m,
      baseX: bx,
      baseZ: bz,
      phase: i * 0.9,
      speed: 1.4 + (i % 4) * 0.35,
      maxScale: 0.55 + (i % 3) * 0.38,
    });
  }

  return {
    group,
    lavaMesh,
    lavaBasePos,
    lavaMat,
    pillars,
    wave,
    stars,
    bubbles,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
