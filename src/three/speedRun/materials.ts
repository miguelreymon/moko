import * as THREE from 'three';

export interface SpeedRunMaterials {
  blueBody: THREE.MeshStandardMaterial;
  blueShoes: THREE.MeshStandardMaterial;
  redBody: THREE.MeshStandardMaterial;
  redShoes: THREE.MeshStandardMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  eyePupil: THREE.MeshStandardMaterial;
  tongueRed: THREE.MeshStandardMaterial;
  mouthDark: THREE.MeshStandardMaterial;
  grassTop: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  boostPad: THREE.MeshStandardMaterial;
  boostArrow: THREE.MeshStandardMaterial;
  springMetal: THREE.MeshStandardMaterial;
  springRedCap: THREE.MeshStandardMaterial;
  obstacleBeam: THREE.MeshStandardMaterial;
  obstacleTrim: THREE.MeshStandardMaterial;
  jumpHurdle: THREE.MeshStandardMaterial;
  duckGate: THREE.MeshStandardMaterial;
  laneHazard: THREE.MeshStandardMaterial;
  checkpointPole: THREE.MeshStandardMaterial;
  laneLine: THREE.MeshStandardMaterial;
  goldCoin: THREE.MeshStandardMaterial;
  cloudWhite: THREE.MeshStandardMaterial;
  castleWall: THREE.MeshStandardMaterial;
  castleRoof: THREE.MeshStandardMaterial;
  treeFoliage: THREE.MeshStandardMaterial;
  treeTrunk: THREE.MeshStandardMaterial;
  finishChecker: THREE.MeshStandardMaterial;
  finishPole: THREE.MeshStandardMaterial;
  shadowDisc: THREE.MeshBasicMaterial;
  smokePuff: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function makeCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const size = 32;
    for (let y = 0; y < canvas.height; y += size) {
      for (let x = 0; x < canvas.width; x += size) {
        const dark = ((x / size) + (y / size)) % 2 === 0;
        ctx.fillStyle = dark ? '#0f172a' : '#ffffff';
        ctx.fillRect(x, y, size, size);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function makeShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.52)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpeedRunMaterials(): SpeedRunMaterials {
  const checkerTex = makeCheckerTexture();
  const shadowTex = makeShadowTexture();

  const blueBody = new THREE.MeshStandardMaterial({
    color: 0x0055ff,
    roughness: 0.42,
    metalness: 0.05,
  });
  const blueShoes = new THREE.MeshStandardMaterial({
    color: 0x0033aa,
    roughness: 0.7,
    metalness: 0.05,
  });
  const redBody = new THREE.MeshStandardMaterial({
    color: 0xf03a17,
    roughness: 0.42,
    metalness: 0.05,
  });
  const redShoes = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.7,
    metalness: 0.05,
  });
  const eyeWhite = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0,
    emissive: 0x1e293b,
    emissiveIntensity: 0.12,
  });
  const eyePupil = new THREE.MeshStandardMaterial({
    color: 0x0b132b,
    roughness: 0.25,
    metalness: 0.1,
  });
  const tongueRed = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    roughness: 0.5,
  });
  const mouthDark = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.8,
  });

  const grassTop = new THREE.MeshStandardMaterial({
    color: 0x84cc16,
    roughness: 0.75,
    metalness: 0.02,
  });
  const terracotta = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    roughness: 0.9,
    metalness: 0,
  });
  const boostPad = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.3,
    metalness: 0.15,
  });
  const boostArrow = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x60a5fa,
    emissiveIntensity: 0.55,
    roughness: 0.25,
  });
  const springMetal = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.22,
  });
  const springRedCap = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.35,
    metalness: 0.05,
  });
  const obstacleBeam = new THREE.MeshStandardMaterial({
    color: 0xec4899,
    roughness: 0.38,
    metalness: 0.05,
  });
  const obstacleTrim = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.32,
    metalness: 0.15,
  });
  const jumpHurdle = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.36,
    metalness: 0.08,
  });
  const duckGate = new THREE.MeshStandardMaterial({
    color: 0x9333ea,
    roughness: 0.36,
    metalness: 0.08,
  });
  const laneHazard = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.38,
    metalness: 0.08,
  });
  const checkpointPole = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    roughness: 0.38,
    metalness: 0.1,
  });
  const laneLine = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    roughness: 0.72,
    metalness: 0,
  });
  const goldCoin = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xd97706,
    emissiveIntensity: 0.34,
    metalness: 0.65,
    roughness: 0.24,
  });
  const cloudWhite = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0,
  });
  const castleWall = new THREE.MeshStandardMaterial({
    color: 0xfff1d6,
    roughness: 0.85,
  });
  const castleRoof = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.6,
  });
  const treeFoliage = new THREE.MeshStandardMaterial({
    color: 0x65a30d,
    roughness: 0.8,
  });
  const treeTrunk = new THREE.MeshStandardMaterial({
    color: 0x92400e,
    roughness: 0.92,
  });
  const finishChecker = new THREE.MeshStandardMaterial({
    map: checkerTex,
    roughness: 0.5,
  });
  const finishPole = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    roughness: 0.4,
  });
  const shadowDisc = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const smokePuff = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    transparent: true,
    opacity: 0.88,
  });

  const allMaterials: THREE.Material[] = [
    blueBody,
    blueShoes,
    redBody,
    redShoes,
    eyeWhite,
    eyePupil,
    tongueRed,
    mouthDark,
    grassTop,
    terracotta,
    boostPad,
    boostArrow,
    springMetal,
    springRedCap,
    obstacleBeam,
    obstacleTrim,
    jumpHurdle,
    duckGate,
    laneHazard,
    checkpointPole,
    laneLine,
    goldCoin,
    cloudWhite,
    castleWall,
    castleRoof,
    treeFoliage,
    treeTrunk,
    finishChecker,
    finishPole,
    shadowDisc,
    smokePuff,
  ];

  return {
    blueBody,
    blueShoes,
    redBody,
    redShoes,
    eyeWhite,
    eyePupil,
    tongueRed,
    mouthDark,
    grassTop,
    terracotta,
    boostPad,
    boostArrow,
    springMetal,
    springRedCap,
    obstacleBeam,
    obstacleTrim,
    jumpHurdle,
    duckGate,
    laneHazard,
    checkpointPole,
    laneLine,
    goldCoin,
    cloudWhite,
    castleWall,
    castleRoof,
    treeFoliage,
    treeTrunk,
    finishChecker,
    finishPole,
    shadowDisc,
    smokePuff,
    dispose: () => {
      checkerTex.dispose();
      shadowTex.dispose();
      allMaterials.forEach((m) => m.dispose());
    },
  };
}
