import * as THREE from 'three';
import {
  createCartoonMaterial,
  freezeStaticHierarchy,
  getMaxTextureAnisotropy,
} from '../../utils/tvPerformance';

export interface DojoWorld3D {
  root: THREE.Group;
  hologramAnchor: THREE.Group;
  hologramRing: THREE.Mesh;
  hologramOuterRing: THREE.Mesh;
  hologramPadMat: THREE.MeshBasicMaterial;
  p1RingGroup: THREE.Group;
  p1RingMat: THREE.MeshBasicMaterial;
  p2RingGroup: THREE.Group;
  p2RingMat: THREE.MeshBasicMaterial;
  lanternPivots: THREE.Group[];
  bannerPivots: THREE.Group[];
  cloudGroups: THREE.Group[];
  sakuraPetals: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    baseZ: number;
    phase: number;
    speed: number;
    fallRate: number;
  }>;
  dispose: () => void;
}

function makeWoodPlankTextures(maxAniso: number): {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 1024;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const ctx = cCanvas.getContext('2d');

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d');

  if (ctx && rCtx) {
    const plankRows = 8;
    const rowH = h / plankRows;
    const tones = ['#E89C4B', '#DC8633', '#F0AC5C', '#D27A2A', '#E49440'];

    for (let row = 0; row < plankRows; row++) {
      const y = row * rowH;
      const offset = (row % 2) * 260;
      const plankLen = 512;

      for (let col = -1; col <= 2; col++) {
        const x = col * plankLen + offset;
        const tone = tones[(row * 3 + Math.abs(col)) % tones.length];
        ctx.fillStyle = tone;
        ctx.fillRect(x, y, plankLen, rowH);

        // Subtle warm wood grain streaks
        ctx.strokeStyle = 'rgba(138, 62, 12, 0.16)';
        ctx.lineWidth = 2;
        for (let g = 0; g < 9; g++) {
          const gy = y + 12 + (g * (rowH - 24)) / 9;
          ctx.beginPath();
          ctx.moveTo(x + 6, gy);
          ctx.bezierCurveTo(
            x + plankLen * 0.3,
            gy + (g % 2 === 0 ? 4 : -4),
            x + plankLen * 0.7,
            gy + (g % 2 === 0 ? -3 : 3),
            x + plankLen - 6,
            gy,
          );
          ctx.stroke();
        }

        // Highlights
        ctx.strokeStyle = 'rgba(255, 232, 185, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x + 8, y + 6);
        ctx.lineTo(x + plankLen - 8, y + 6);
        ctx.stroke();

        // Dark plank seams
        ctx.strokeStyle = '#853D12';
        ctx.lineWidth = 5;
        ctx.strokeRect(x, y, plankLen, rowH);

        // Roughness map (polished planks, rougher seams)
        rCtx.fillStyle = row % 2 === 0 ? '#787878' : '#8A8A8A';
        rCtx.fillRect(x, y, plankLen, rowH);
        rCtx.strokeStyle = '#E5E5E5';
        rCtx.lineWidth = 6;
        rCtx.strokeRect(x, y, plankLen, rowH);
      }
    }
  }

  const colorMap = new THREE.CanvasTexture(cCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.repeat.set(3.2, 2.4);
  colorMap.anisotropy = Math.min(8, maxAniso);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3.2, 2.4);
  roughnessMap.anisotropy = Math.min(8, maxAniso);

  return { colorMap, roughnessMap };
}

function makeCrownBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Transparent outer canvas; draw swallow-tail royal blue banner
    ctx.clearRect(0, 0, 256, 512);

    ctx.fillStyle = '#1D4ED8';
    ctx.beginPath();
    ctx.moveTo(18, 12);
    ctx.lineTo(238, 12);
    ctx.lineTo(238, 492);
    ctx.lineTo(128, 428);
    ctx.lineTo(18, 492);
    ctx.closePath();
    ctx.fill();

    // Inner bright royal border
    ctx.strokeStyle = '#0F2B6B';
    ctx.lineWidth = 14;
    ctx.stroke();

    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(34, 28);
    ctx.lineTo(222, 28);
    ctx.lineTo(222, 464);
    ctx.lineTo(128, 408);
    ctx.lineTo(34, 464);
    ctx.closePath();
    ctx.stroke();

    // Bright Golden Crown in center
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#B45309';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(64, 265);
    ctx.lineTo(54, 175);
    ctx.lineTo(96, 212);
    ctx.lineTo(128, 145);
    ctx.lineTo(160, 212);
    ctx.lineTo(202, 175);
    ctx.lineTo(192, 265);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#EAB308';
    ctx.fillRect(64, 272, 128, 22);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLanternTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#EA580C');
    grad.addColorStop(0.5, '#FACC15');
    grad.addColorStop(1, '#EA580C');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(124, 45, 18, 0.52)';
    ctx.lineWidth = 5;
    for (let y = 24; y < 256; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowDiscTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.55, midRgba);
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildDojoWorld3D(renderer: THREE.WebGLRenderer): DojoWorld3D {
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

  const maxAniso = getMaxTextureAnisotropy(renderer);
  const { colorMap: woodColor, roughnessMap: woodRough } = makeWoodPlankTextures(maxAniso);
  trackTex(woodColor);
  trackTex(woodRough);

  const bannerTex = trackTex(makeCrownBannerTexture());
  const lanternTex = trackTex(makeLanternTexture());
  const holoPadTex = trackTex(
    makeGlowDiscTexture('rgba(224, 242, 254, 0.92)', 'rgba(56, 189, 248, 0.45)'),
  );

  const root = new THREE.Group();

  // 1) Sunny Golden Wooden Plank Dojo Deck
  const woodDeckMat = trackMat(
    createCartoonMaterial({
      map: woodColor,
      roughnessMap: woodRough,
      roughness: 0.45,
      metalness: 0.04,
    }),
  );
  const darkCedarMat = trackMat(
    createCartoonMaterial({ color: 0x9a4a16, roughness: 0.72, metalness: 0.03 }),
  );
  const warmBeamMat = trackMat(
    createCartoonMaterial({ color: 0xc26120, roughness: 0.65, metalness: 0.04 }),
  );
  const goldCapMat = trackMat(
    createCartoonMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.55 }),
  );

  const deckGeo = trackGeo(new THREE.BoxGeometry(26, 0.7, 13.5));
  const deck = new THREE.Mesh(deckGeo, woodDeckMat);
  deck.position.set(0, -0.35, 0.6);
  deck.receiveShadow = true;
  root.add(deck);
  freezeStaticHierarchy(deck);

  // Back Raised Step Trim
  const backStepGeo = trackGeo(new THREE.BoxGeometry(24, 0.24, 0.55));
  const backStep = new THREE.Mesh(backStepGeo, darkCedarMat);
  backStep.position.set(0, 0.12, -4.45);
  backStep.receiveShadow = true;
  root.add(backStep);
  freezeStaticHierarchy(backStep);

  // Back Wooden Railing Fence (exact match behind hologram)
  const railGeo = trackGeo(new THREE.BoxGeometry(15.5, 0.11, 0.14));
  const topRail = new THREE.Mesh(railGeo, warmBeamMat);
  topRail.position.set(0, 0.96, -4.48);
  topRail.castShadow = true;
  root.add(topRail);
  freezeStaticHierarchy(topRail);

  const midRail = new THREE.Mesh(railGeo, warmBeamMat);
  midRail.position.set(0, 0.54, -4.48);
  root.add(midRail);
  freezeStaticHierarchy(midRail);

  const fencePostGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.15, 0.18));
  const fenceCapGeo = trackGeo(new THREE.SphereGeometry(0.11, 12, 10));
  for (let px = -7.2; px <= 7.25; px += 1.8) {
    const post = new THREE.Mesh(fencePostGeo, darkCedarMat);
    post.position.set(px, 0.58, -4.48);
    post.castShadow = true;
    root.add(post);
    freezeStaticHierarchy(post);

    const cap = new THREE.Mesh(fenceCapGeo, goldCapMat);
    cap.position.set(px, 1.2, -4.48);
    root.add(cap);
    freezeStaticHierarchy(cap);
  }

  // 2) Floor Target Rings under P1 & P2
  const makeFloorRing = (primaryHex: number, secondaryHex: number, xPos: number) => {
    const grp = new THREE.Group();
    grp.position.set(xPos, 0.018, 1.55);

    const outerMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: primaryHex,
        transparent: true,
        opacity: 0.92,
      }),
    );
    const innerMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: secondaryHex,
        transparent: true,
        opacity: 0.85,
      }),
    );

    const outerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(1.12, 1.32, 42)),
      outerMat,
    );
    outerRing.rotation.x = -Math.PI / 2;
    grp.add(outerRing);

    const innerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.98, 1.08, 42)),
      innerMat,
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.004;
    grp.add(innerRing);

    root.add(grp);
    freezeStaticHierarchy(grp, true);
    return { grp, outerMat };
  };

  const p1Ring = makeFloorRing(0x2563eb, 0xfacc15, -2.95);
  const p2Ring = makeFloorRing(0xf03a17, 0xfb923c, 2.95);

  // 3) Center Holographic Pose Portal (pedestal disc + luminous cyan portal rings)
  const hologramAnchor = new THREE.Group();
  hologramAnchor.position.set(0, 0, -1.78);
  hologramAnchor.updateMatrix();
  hologramAnchor.matrixAutoUpdate = false;
  root.add(hologramAnchor);

  const hologramPadMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: holoPadTex,
      transparent: true,
      depthWrite: false,
    }),
  );
  const padDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(1.85, 42)), hologramPadMat);
  padDisc.rotation.x = -Math.PI / 2;
  padDisc.position.y = 0.025;
  hologramAnchor.add(padDisc);
  freezeStaticHierarchy(padDisc);

  const baseRingMat = trackMat(
    createCartoonMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.15,
    }),
  );
  const baseTorus = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.42, 0.045, 12, 48)), baseRingMat);
  baseTorus.rotation.x = Math.PI / 2;
  baseTorus.position.y = 0.05;
  hologramAnchor.add(baseTorus);
  freezeStaticHierarchy(baseTorus);

  // Vertical glowing circular portal frame
  const ringMat = trackMat(
    createCartoonMaterial({
      color: 0xffffff,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.85,
      roughness: 0.1,
    }),
  );
  const hologramRing = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(1.56, 0.055, 14, 60)), ringMat);
  hologramRing.position.y = 1.55;
  hologramAnchor.add(hologramRing);
  freezeStaticHierarchy(hologramRing);

  const outerAuraMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
    }),
  );
  const hologramOuterRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.68, 0.11, 12, 60)),
    outerAuraMat,
  );
  hologramOuterRing.position.y = 1.55;
  hologramAnchor.add(hologramOuterRing);

  // Subtle reticle ticks on the portal ring (left, right, top)
  const tickGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.03, 0.04));
  for (const [tx, ty, rz] of [
    [-1.56, 1.55, 0],
    [1.56, 1.55, 0],
    [0, 3.11, Math.PI / 2],
  ]) {
    const tick = new THREE.Mesh(tickGeo, baseRingMat);
    tick.position.set(tx, ty, 0.03);
    tick.rotation.z = rz;
    hologramAnchor.add(tick);
    freezeStaticHierarchy(tick);
  }

  // 4) Left & Right Dojo Timber Frames with Hanging Paper Lanterns & Blue Crown Banners
  const lanternMat = trackMat(
    createCartoonMaterial({
      map: lanternTex,
      emissive: 0xff7a00,
      emissiveMap: lanternTex,
      emissiveIntensity: 0.95,
      roughness: 0.35,
    }),
  );
  const bannerMat = trackMat(
    createCartoonMaterial({
      map: bannerTex,
      transparent: true,
      alphaTest: 0.25,
      side: THREE.DoubleSide,
      roughness: 0.65,
    }),
  );
  const redTasselMat = trackMat(
    createCartoonMaterial({ color: 0xdc2626, roughness: 0.6 }),
  );

  const lanternPivots: THREE.Group[] = [];
  const bannerPivots: THREE.Group[] = [];

  for (const side of [-1, 1] as const) {
    const frameX = side * 6.45;
    const frameZ = -0.35;
    const frameGroup = new THREE.Group();
    frameGroup.position.set(frameX, 0, frameZ);
    frameGroup.rotation.y = side * -0.22;
    root.add(frameGroup);

    // Main outer timber pillar & inner pillar
    const tallPostGeo = trackGeo(new THREE.BoxGeometry(0.32, 4.9, 0.32));
    const outerPost = new THREE.Mesh(tallPostGeo, darkCedarMat);
    outerPost.position.set(side * 0.95, 2.45, 0);
    outerPost.castShadow = true;
    frameGroup.add(outerPost);

    const innerPost = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 3.85, 0.24)), darkCedarMat);
    innerPost.position.set(-side * 0.95, 1.92, 0);
    innerPost.castShadow = true;
    frameGroup.add(innerPost);

    // Top crossbeam & lower banner bar
    const crossBeam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 0.28, 0.36)), warmBeamMat);
    crossBeam.position.set(0, 4.45, 0);
    crossBeam.castShadow = true;
    frameGroup.add(crossBeam);

    const bannerBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.05, 0.14, 0.18)), darkCedarMat);
    bannerBar.position.set(0, 3.65, 0);
    frameGroup.add(bannerBar);

    frameGroup.updateMatrix();
    frameGroup.matrixAutoUpdate = false;
    freezeStaticHierarchy(outerPost);
    freezeStaticHierarchy(innerPost);
    freezeStaticHierarchy(crossBeam);
    freezeStaticHierarchy(bannerBar);

    // Hanging glowing orange paper lantern (on outer arm)
    const lPivot = new THREE.Group();
    lPivot.position.set(-side * 0.25, 4.32, 0.42);
    frameGroup.add(lPivot);
    lanternPivots.push(lPivot);

    const cord = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.32, 8)), goldCapMat);
    cord.position.y = -0.16;
    lPivot.add(cord);

    const lBodyGeo = trackGeo(new THREE.SphereGeometry(0.42, 18, 16));
    lBodyGeo.scale(1, 0.92, 1);
    const lBody = new THREE.Mesh(lBodyGeo, lanternMat);
    lBody.position.y = -0.64;
    lPivot.add(lBody);

    const capTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.09, 14)), darkCedarMat);
    capTop.position.y = -0.29;
    lPivot.add(capTop);

    const capBot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.18, 0.09, 14)), darkCedarMat);
    capBot.position.y = -0.99;
    lPivot.add(capBot);

    const tassel = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.07, 0.32, 10)), redTasselMat);
    tassel.position.y = -1.16;
    tassel.rotation.x = Math.PI;
    lPivot.add(tassel);

    // Vertical Royal Blue Banner with Golden Crown
    const bPivot = new THREE.Group();
    bPivot.position.set(0, 3.58, 0.05);
    frameGroup.add(bPivot);
    bannerPivots.push(bPivot);

    const bannerMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.18, 2.38)), bannerMat);
    bannerMesh.position.y = -1.2;
    bannerMesh.castShadow = true;
    bPivot.add(bannerMesh);
  }

  // 5) Courtyard Boulders, Bushes & Sakura Cherry Blossom Trees
  const boulderMat = trackMat(
    createCartoonMaterial({ color: 0x94a3b8, roughness: 0.88, flatShading: true }),
  );
  const bushDarkMat = trackMat(
    createCartoonMaterial({ color: 0x4d7c0f, roughness: 0.82 }),
  );
  const bushBrightMat = trackMat(
    createCartoonMaterial({ color: 0x84cc16, roughness: 0.78 }),
  );
  const trunkMat = trackMat(
    createCartoonMaterial({ color: 0x7c4a26, roughness: 0.92 }),
  );
  const sakuraPink1 = trackMat(
    createCartoonMaterial({ color: 0xf472b6, roughness: 0.85 }),
  );
  const sakuraPink2 = trackMat(
    createCartoonMaterial({ color: 0xf9a8d4, roughness: 0.85 }),
  );
  const sakuraPinkLight = trackMat(
    createCartoonMaterial({ color: 0xfbcfe8, roughness: 0.88 }),
  );

  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(0.75, 0));
  const boulderSpecs: Array<[number, number, number, number]> = [
    [-5.6, 0.35, -2.5, 1.15],
    [5.6, 0.35, -2.5, 1.2],
    [-7.1, 0.4, 1.4, 1.35],
    [7.1, 0.4, 1.4, 1.3],
    [-4.9, 0.25, -3.5, 0.72],
    [4.9, 0.25, -3.5, 0.75],
  ];
  for (const [x, y, z, s] of boulderSpecs) {
    const rock = new THREE.Mesh(rockGeo, boulderMat);
    rock.position.set(x, y, z);
    rock.scale.set(s * 1.15, s * 0.85, s);
    rock.rotation.set(x * 0.4, z * 0.7, 0.2);
    rock.castShadow = true;
    rock.receiveShadow = true;
    root.add(rock);
    freezeStaticHierarchy(rock);
  }

  const bushSphereGeo = trackGeo(new THREE.SphereGeometry(0.62, 14, 12));
  const bushPositions: Array<[number, number, number, number]> = [
    [-6.6, 0.35, 3.6, 1.3],
    [-5.8, 0.28, 4.2, 0.95],
    [6.6, 0.35, 3.6, 1.3],
    [5.8, 0.28, 4.2, 0.95],
    [-6.2, 0.4, -3.9, 1.25],
    [6.2, 0.4, -3.9, 1.25],
    [-3.8, 0.3, -4.8, 0.95],
    [3.8, 0.3, -4.8, 0.95],
  ];
  for (let i = 0; i < bushPositions.length; i++) {
    const [bx, by, bz, bs] = bushPositions[i];
    const b = new THREE.Mesh(bushSphereGeo, i % 2 === 0 ? bushBrightMat : bushDarkMat);
    b.position.set(bx, by, bz);
    b.scale.set(bs * 1.15, bs * 0.85, bs);
    b.castShadow = true;
    root.add(b);
    freezeStaticHierarchy(b);
  }

  // Lush Sakura Trees on left & right backdrop
  const sakuraCrownGeo = trackGeo(new THREE.SphereGeometry(1.35, 16, 14));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.46, 3.8, 10));
  const sakuraMats = [sakuraPink1, sakuraPink2, sakuraPinkLight];

  const makeSakuraTree = (tx: number, tz: number, scale: number) => {
    const tg = new THREE.Group();
    tg.position.set(tx, 0, tz);
    tg.scale.setScalar(scale);

    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.9;
    trunk.rotation.z = tx < 0 ? -0.14 : 0.14;
    trunk.castShadow = true;
    tg.add(trunk);

    const puffs: Array<[number, number, number, number, number]> = [
      [0, 4.2, 0, 1.35, 0],
      [-1.1, 3.7, 0.4, 1.05, 1],
      [1.1, 3.8, 0.3, 1.1, 2],
      [-0.5, 4.7, -0.3, 0.95, 2],
      [0.7, 4.6, -0.2, 1.0, 1],
      [0, 3.5, 0.8, 0.88, 0],
    ];
    for (const [px, py, pz, ps, mi] of puffs) {
      const puff = new THREE.Mesh(sakuraCrownGeo, sakuraMats[mi]);
      puff.position.set(px, py, pz);
      puff.scale.set(ps * 1.15, ps * 0.82, ps);
      tg.add(puff);
    }

    root.add(tg);
    freezeStaticHierarchy(tg);
  };

  makeSakuraTree(-8.3, -4.6, 1.25);
  makeSakuraTree(-9.8, -1.6, 1.05);
  makeSakuraTree(8.5, -4.5, 1.2);
  makeSakuraTree(10.1, -1.5, 1.0);

  // Rolling Sunny Green Hills & Distant Multi-Tier Pagodas (exact background vibe!)
  const hillMat1 = trackMat(createCartoonMaterial({ color: 0x65a30d, roughness: 0.9 }));
  const hillMat2 = trackMat(createCartoonMaterial({ color: 0x4ade80, roughness: 0.9 }));
  const hillGeo = trackGeo(new THREE.SphereGeometry(9, 24, 16));

  for (const [hx, hy, hz, sx, sy, mat] of [
    [-12, -4.8, -19, 1.7, 0.85, hillMat1],
    [0, -5.8, -24, 2.5, 0.85, hillMat2],
    [13, -4.5, -19, 1.8, 0.9, hillMat1],
  ] as const) {
    const hill = new THREE.Mesh(hillGeo, mat);
    hill.position.set(hx, hy, hz);
    hill.scale.set(sx, sy, 0.9);
    root.add(hill);
    freezeStaticHierarchy(hill);
  }

  const pagodaWallMat = trackMat(createCartoonMaterial({ color: 0xfff7ed, roughness: 0.82 }));
  const pagodaRedMat = trackMat(createCartoonMaterial({ color: 0xef4444, roughness: 0.55 }));
  const pagodaRoofMat = trackMat(
    createCartoonMaterial({ color: 0x1e40af, roughness: 0.42, metalness: 0.1 }),
  );

  const makePagoda = (px: number, py: number, pz: number, scale: number) => {
    const pg = new THREE.Group();
    pg.position.set(px, py, pz);
    pg.scale.setScalar(scale);

    // Stone base
    const base = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.8, 4.4)), boulderMat);
    base.position.y = 0.4;
    pg.add(base);

    // Tier 1
    const wall1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 2.0, 3.6)), pagodaWallMat);
    wall1.position.y = 1.8;
    pg.add(wall1);

    const trim1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.45, 0.25, 3.85)), pagodaRedMat);
    trim1.position.y = 1.0;
    pg.add(trim1);

    const roof1 = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(3.8, 1.25, 4)), pagodaRoofMat);
    roof1.position.y = 3.35;
    roof1.rotation.y = Math.PI / 4;
    pg.add(roof1);

    // Tier 2
    const wall2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.8, 1.6, 2.5)), pagodaWallMat);
    wall2.position.y = 4.35;
    pg.add(wall2);

    const trim2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.0, 0.22, 2.7)), pagodaRedMat);
    trim2.position.y = 3.85;
    pg.add(trim2);

    const roof2 = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.9, 1.35, 4)), pagodaRoofMat);
    roof2.position.y = 5.65;
    roof2.rotation.y = Math.PI / 4;
    pg.add(roof2);

    const spire = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.18, 1.15, 8)), goldCapMat);
    spire.position.y = 6.75;
    pg.add(spire);

    root.add(pg);
    freezeStaticHierarchy(pg);
  };

  makePagoda(8.6, 0.2, -13.8, 0.92);
  makePagoda(-7.6, -0.3, -15.5, 0.56);
  makePagoda(-3.2, -0.2, -20.5, 0.44);

  // Drifting Fluffy Cartoon Sky Clouds
  const cloudMat = trackMat(createCartoonMaterial({ color: 0xffffff, roughness: 0.92 }));
  const cloudPuffGeo = trackGeo(new THREE.SphereGeometry(1.1, 14, 12));
  const cloudGroups: THREE.Group[] = [];

  for (const [cx, cy, cz, cs] of [
    [-11, 7.6, -16, 1.15],
    [-4.5, 8.8, -19, 0.95],
    [4.2, 8.4, -18, 1.0],
    [11.5, 7.8, -16, 1.2],
  ] as const) {
    const cg = new THREE.Group();
    cg.position.set(cx, cy, cz);
    cg.userData.baseX = cx;
    cg.scale.setScalar(cs);
    for (const [ox, oy, os] of [
      [-1.0, -0.1, 0.78],
      [0, 0.25, 1.05],
      [1.05, -0.08, 0.82],
    ]) {
      const m = new THREE.Mesh(cloudPuffGeo, cloudMat);
      m.position.set(ox, oy, 0);
      m.scale.set(os * 1.2, os * 0.78, os * 0.8);
      cg.add(m);
    }
    root.add(cg);
    freezeStaticHierarchy(cg, true);
    cloudGroups.push(cg);
  }

  // Drifting Pink Sakura Petals
  const petalMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xf9a8d4, side: THREE.DoubleSide }),
  );
  const petalGeo = trackGeo(new THREE.CircleGeometry(0.08, 6));
  const sakuraPetals: DojoWorld3D['sakuraPetals'] = [];

  for (let i = 0; i < 24; i++) {
    const mesh = new THREE.Mesh(petalGeo, petalMat);
    const baseX = (Math.random() - 0.5) * 16;
    const baseZ = (Math.random() - 0.5) * 7;
    mesh.position.set(baseX, 0.8 + Math.random() * 4.5, baseZ);
    root.add(mesh);
    sakuraPetals.push({
      mesh,
      baseX,
      baseZ,
      phase: Math.random() * Math.PI * 2,
      speed: 0.7 + Math.random() * 0.9,
      fallRate: 0.35 + Math.random() * 0.35,
    });
  }

  return {
    root,
    hologramAnchor,
    hologramRing,
    hologramOuterRing,
    hologramPadMat,
    p1RingGroup: p1Ring.grp,
    p1RingMat: p1Ring.outerMat,
    p2RingGroup: p2Ring.grp,
    p2RingMat: p2Ring.outerMat,
    lanternPivots,
    bannerPivots,
    cloudGroups,
    sakuraPetals,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
