import * as THREE from 'three';
import { getSharedToonGradient, isToonInkQuality } from '../../utils/tvPerformance';

export interface CanTossHitEvent {
  ballIdx: number;
  pyramidIdx: number;
  impactX: number;
  impactY: number;
  impactZ: number;
}

export interface CanTossBoothRig {
  root: THREE.Group;
  boothGroup: THREE.Group;
  launcherGroup: THREE.Group;
  ballsFired: number;
  reset: () => void;
  setAimTarget: (normX: number, normY: number) => void;
  fireBall: (targetPyramidHint?: number) => boolean;
  update: (dt: number, timeSec: number) => CanTossHitEvent | null;
  dispose: () => void;
}

interface CanBody {
  mesh: THREE.Mesh;
  pyramidIdx: number;
  restPos: THREE.Vector3;
  active: boolean;
  knocked: boolean;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  floorY: number;
}

interface ThrownBallState {
  mesh: THREE.Mesh;
  ballIdx: number;
  active: boolean;
  impacted: boolean;
  t: number;
  duration: number;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetPyramid: number;
  vx: number;
  vy: number;
  vz: number;
}

const PYRAMID_X = [-1.42, 0.0, 1.42] as const;
const SHELF_Y = 1.18;
const SHELF_Z = -0.95;
const CAN_RADIUS = 0.078;
const CAN_HEIGHT = 0.175;

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  anisotropy = 4,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createMat(
  useToon: boolean,
  params: {
    color?: number;
    map?: THREE.Texture;
    roughness?: number;
    metalness?: number;
    side?: THREE.Side;
  },
): THREE.Material {
  if (useToon) {
    return new THREE.MeshToonMaterial({
      color: params.color ?? 0xffffff,
      map: params.map,
      gradientMap: getSharedToonGradient(),
      side: params.side ?? THREE.FrontSide,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: params.color ?? 0xffffff,
    map: params.map,
    roughness: params.roughness ?? 0.88,
    metalness: params.metalness ?? 0.04,
    envMapIntensity: 0.12,
    side: params.side ?? THREE.FrontSide,
  });
}

function drawPinwheel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  blades = 9,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#fef2f2';
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = Math.max(1.5, radius * 0.07);
  ctx.stroke();

  ctx.fillStyle = '#dc2626';
  for (let i = 0; i < blades; i++) {
    const a0 = (i / blades) * Math.PI * 2;
    const a1 = a0 + (Math.PI / blades) * 0.92;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(
      Math.cos(a0 + 0.35) * radius * 0.55,
      Math.sin(a0 + 0.35) * radius * 0.55,
      Math.cos(a0) * radius * 0.95,
      Math.sin(a0) * radius * 0.95,
    );
    ctx.arc(0, 0, radius * 0.95, a0, a1);
    ctx.quadraticCurveTo(
      Math.cos(a1 + 0.32) * radius * 0.52,
      Math.sin(a1 + 0.32) * radius * 0.52,
      0,
      0,
    );
    ctx.fill();
  }
  ctx.restore();
}

export function buildCanTossBoothRig(options?: {
  lowMemoryMode?: boolean;
  anisotropy?: number;
}): CanTossBoothRig {
  const lowMem = Boolean(options?.lowMemoryMode);
  const aniso = Math.max(lowMem ? 2 : 4, options?.anisotropy ?? 8);
  const useToon = isToonInkQuality();

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  // --- Crisp Procedural Fairground Textures matching the "CHAMBOULE TOUT" reference ---
  const redPlankTex = trackTex(
    makeCanvasTexture(
      512,
      512,
      (ctx, w, h) => {
        ctx.fillStyle = '#c83e3b';
        ctx.fillRect(0, 0, w, h);
        const plankW = w / 16;
        for (let i = 0; i < 16; i++) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,235,235,0.06)' : 'rgba(40,0,0,0.09)';
          ctx.fillRect(i * plankW, 0, plankW - 2, h);
          ctx.fillStyle = 'rgba(35,8,8,0.34)';
          ctx.fillRect((i + 1) * plankW - 2, 0, 2, h);
        }
      },
      aniso,
    ),
  );
  redPlankTex.wrapS = THREE.RepeatWrapping;
  redPlankTex.wrapT = THREE.RepeatWrapping;

  const frontStripesTex = trackTex(
    makeCanvasTexture(
      1024,
      256,
      (ctx, w, h) => {
        const stripes = 22;
        const sw = w / stripes;
        for (let i = 0; i < stripes; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#cb3c37' : '#e5e7eb';
          ctx.fillRect(i * sw, 0, sw + 1, h);
          ctx.fillStyle = 'rgba(0,0,0,0.12)';
          ctx.fillRect(i * sw, 0, 2, h);
        }
        // Subtle weathering vignette at bottom
        const grad = ctx.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, 'rgba(0,0,0,0.08)');
        grad.addColorStop(0.65, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(25,10,5,0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Candy swirl pinwheels left & right wings (matching reference image!)
        drawPinwheel(ctx, w * 0.082, h * 0.34, 48);
        drawPinwheel(ctx, w * 0.165, h * 0.72, 22);
        drawPinwheel(ctx, w * 0.855, h * 0.28, 42);
        drawPinwheel(ctx, w * 0.77, h * 0.72, 22);
        drawPinwheel(ctx, w * 0.915, h * 0.70, 48);
      },
      aniso,
    ),
  );

  const marqueeBannerTex = trackTex(
    makeCanvasTexture(
      1024,
      256,
      (ctx, w, h) => {
        // Scalloped yellow marquee banner: "MOKO CIRCUS"
        ctx.fillStyle = '#7f1d1d';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(14, 14, w - 28, h - 28);
        ctx.strokeStyle = '#b91c1c';
        ctx.lineWidth = 8;
        ctx.strokeRect(18, 18, w - 36, h - 36);

        // Red ornamental corner scrolls left & right
        for (const sx of [62, w - 62]) {
          ctx.fillStyle = '#b91c1c';
          ctx.beginPath();
          ctx.arc(sx, h * 0.5, 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(sx, h * 0.5, 11, 0, Math.PI * 2);
          ctx.fill();
        }

        // Bold carnival typography
        ctx.fillStyle = '#dc2626';
        ctx.strokeStyle = '#7f1d1d';
        ctx.lineWidth = 7;
        ctx.font = '900 104px Georgia, "Times New Roman", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeText('MOKO CIRCUS', w * 0.5, h * 0.53);
        ctx.fillText('MOKO CIRCUS', w * 0.5, h * 0.53);

        // Decorative border dots
        ctx.fillStyle = '#fffbeb';
        for (let x = 28; x <= w - 28; x += 36) {
          ctx.beginPath();
          ctx.arc(x, 12, 5.5, 0, Math.PI * 2);
          ctx.arc(x, h - 12, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
      },
      aniso,
    ),
  );

  const headerMotifTex = trackTex(
    makeCanvasTexture(
      1024,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = '#c83c37';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#991b1b';
        ctx.lineWidth = 6;
        ctx.strokeRect(3, 3, w - 6, h - 6);

        const cells = 9;
        const step = w / cells;
        for (let i = 0; i < cells; i++) {
          const cx = (i + 0.5) * step;
          const cy = h * 0.5;
          ctx.strokeStyle = '#f8fafc';
          ctx.lineWidth = 9;
          ctx.lineCap = 'round';
          if (i % 2 === 0) {
            // Bold X motif
            ctx.beginPath();
            ctx.moveTo(cx - 22, cy - 22);
            ctx.lineTo(cx + 22, cy + 22);
            ctx.moveTo(cx + 22, cy - 22);
            ctx.lineTo(cx - 22, cy + 22);
            ctx.stroke();
          } else {
            // Quatrefoil 4-petal ornament
            ctx.beginPath();
            ctx.arc(cx, cy - 13, 12, 0, Math.PI * 2);
            ctx.arc(cx, cy + 13, 12, 0, Math.PI * 2);
            ctx.arc(cx - 13, cy, 12, 0, Math.PI * 2);
            ctx.arc(cx + 13, cy, 12, 0, Math.PI * 2);
            ctx.stroke();
          }
          if (i < cells - 1) {
            ctx.fillStyle = 'rgba(248,250,252,0.55)';
            ctx.fillRect(cx + step * 0.34, cy - 2, step * 0.32, 4);
          }
        }
      },
      aniso,
    ),
  );

  const priceSignTex = trackTex(
    makeCanvasTexture(
      512,
      384,
      (ctx, w, h) => {
        // Vibrant YouTube Red gradient background
        const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
        bgGrad.addColorStop(0, '#ff1a1a');
        bgGrad.addColorStop(0.55, '#dc0000');
        bgGrad.addColorStop(1, '#a30000');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // Subtle radial highlight behind text
        const radGrad = ctx.createRadialGradient(w * 0.5, h * 0.42, 20, w * 0.5, h * 0.42, w * 0.58);
        radGrad.addColorStop(0, 'rgba(255, 110, 110, 0.35)');
        radGrad.addColorStop(1, 'rgba(120, 0, 0, 0)');
        ctx.fillStyle = radGrad;
        ctx.fillRect(0, 0, w, h);

        // Crisp white rounded border frame
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 14;
        ctx.strokeRect(14, 14, w - 28, h - 28);
        ctx.strokeStyle = 'rgba(254, 240, 138, 0.75)';
        ctx.lineWidth = 3;
        ctx.strokeRect(26, 26, w - 52, h - 52);

        // Top YouTube Play Badge (white rounded rectangle with red play triangle)
        const bx = w * 0.5 - 52;
        const by = 40;
        const bw = 104;
        const bh = 68;
        const br = 18;
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(bx + br, by);
        ctx.arcTo(bx + bw, by, bx + bw, by + bh, br);
        ctx.arcTo(bx + bw, by + bh, bx, by + bh, br);
        ctx.arcTo(bx, by + bh, bx, by, br);
        ctx.arcTo(bx, by, bx + bw, by, br);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Red Play Triangle inside white badge
        ctx.fillStyle = '#e50000';
        ctx.beginPath();
        ctx.moveTo(w * 0.5 - 15, by + 16);
        ctx.lineTo(w * 0.5 + 24, by + bh * 0.5);
        ctx.lineTo(w * 0.5 - 15, by + bh - 16);
        ctx.closePath();
        ctx.fill();

        // Bold white "SUSCRÍBETE" headline
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 62px "Outfit", "Arial Black", sans-serif';
        ctx.fillStyle = 'rgba(80, 0, 0, 0.85)';
        ctx.fillText('¡SUSCRÍBETE!', w * 0.5, h * 0.48 + 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillText('¡SUSCRÍBETE!', w * 0.5, h * 0.48);

        // High-contrast bottom CTA pill: "Y DALE A LIKE"
        const px = 52;
        const py = h * 0.65;
        const pw = w - 104;
        const ph = 78;
        const pr = 22;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(px + pr, py);
        ctx.arcTo(px + pw, py, px + pw, py + ph, pr);
        ctx.arcTo(px + pw, py + ph, px, py + ph, pr);
        ctx.arcTo(px, py + ph, px, py, pr);
        ctx.arcTo(px, py, px + pw, py, pr);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#dc0000';
        ctx.font = '900 42px "Outfit", "Arial Black", sans-serif';
        ctx.fillText('Y DALE A LIKE', w * 0.5 + 22, py + ph * 0.53);

        // Crisp red thumbs-up icon inside left side of pill
        ctx.save();
        ctx.translate(px + 42, py + ph * 0.52);
        ctx.fillStyle = '#dc0000';
        // Wrist cuff
        ctx.fillRect(-18, -6, 11, 22);
        // Thumb & palm silhouette
        ctx.beginPath();
        ctx.moveTo(-4, -6);
        ctx.lineTo(2, -22);
        ctx.quadraticCurveTo(9, -24, 9, -15);
        ctx.lineTo(7, -6);
        ctx.lineTo(18, -6);
        ctx.quadraticCurveTo(23, -6, 22, 0);
        ctx.lineTo(19, 13);
        ctx.quadraticCurveTo(18, 17, 12, 17);
        ctx.lineTo(-4, 17);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        ctx.restore();
      },
      aniso,
    ),
  );

  const cupStripeTex = trackTex(
    makeCanvasTexture(
      128,
      128,
      (ctx, w, h) => {
        const n = 10;
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#facc15' : '#f8fafc';
          ctx.fillRect((i * w) / n, 0, w / n + 1, h);
        }
      },
      aniso,
    ),
  );

  const canRibTex = trackTex(
    makeCanvasTexture(
      128,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(0, 0, w, h);
        for (let y = 16; y < h - 16; y += 22) {
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(0, y, w, 5);
          ctx.fillStyle = 'rgba(30,41,59,0.28)';
          ctx.fillRect(0, y + 6, w, 5);
        }
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(0, 0, w, 12);
        ctx.fillRect(0, h - 12, w, 12);
      },
      aniso,
    ),
  );

  // Materials (matte PBR in 4K so only marquee bulbs bloom)
  const redPlankMat = trackMat(createMat(useToon, { map: redPlankTex, roughness: 0.88 }));
  const darkRedTrimMat = trackMat(createMat(useToon, { color: 0x8f2222, roughness: 0.9 }));
  const frontStripedMat = trackMat(createMat(useToon, { map: frontStripesTex, roughness: 0.86 }));
  const signMat = trackMat(createMat(useToon, { map: marqueeBannerTex, roughness: 0.82 }));
  const headerMat = trackMat(createMat(useToon, { map: headerMotifTex, roughness: 0.85 }));
  const priceSignMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: priceSignTex,
    }),
  );
  const cupMat = trackMat(createMat(useToon, { map: cupStripeTex, roughness: 0.84 }));
  const canMat = trackMat(
    createMat(useToon, { map: canRibTex, roughness: 0.72, metalness: 0.14 }),
  );
  const crateMat = trackMat(createMat(useToon, { color: 0xb08968, roughness: 0.9 }));
  const backCurtainMat = trackMat(
    createMat(useToon, { color: 0x7f1d1d, roughness: 0.94, side: THREE.DoubleSide }),
  );
  const innerWallMat = trackMat(
    createMat(useToon, { color: 0x475569, roughness: 0.92, side: THREE.DoubleSide }),
  );
  const buntingRedMat = trackMat(
    createMat(useToon, { color: 0xdc2626, roughness: 0.88, side: THREE.DoubleSide }),
  );
  const buntingWhiteMat = trackMat(
    createMat(useToon, { color: 0xf8fafc, roughness: 0.88, side: THREE.DoubleSide }),
  );
  const goldMat = trackMat(createMat(useToon, { color: 0xfacc15, roughness: 0.72, metalness: 0.15 }));
  const launcherBodyMat = trackMat(createMat(useToon, { color: 0xdc2626, roughness: 0.82 }));
  const chromeMat = trackMat(createMat(useToon, { color: 0xcbd5e1, roughness: 0.65, metalness: 0.25 }));

  // Glowing bulbs (kept cleanly above Bloom threshold 1.08 in 4K)
  const warmBulbMat = trackMat(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 1.15, 0.55), toneMapped: false }),
  );
  const pinkBulbMat = trackMat(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.32, 0.68, 0.92), toneMapped: false }),
  );
  const reticleMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 }),
  );

  // =========================================================================
  // 1. CHAMBOULE TOUT BOOTH GROUP
  // =========================================================================
  const root = new THREE.Group();
  root.visible = false;

  const boothGroup = new THREE.Group();
  root.add(boothGroup);

  // Base front panel (5.4m x 1.12m x 2.1m deep)
  const frontBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.36, 1.12, 0.18)), frontStripedMat);
  frontBase.position.set(0, 0.56, 0.45);
  boothGroup.add(frontBase);

  // Yellow "CHAMBOULE TOUT" front marquee plaque
  const signBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 0.64, 0.08)), signMat);
  signBoard.position.set(0, 0.56, 0.56);
  boothGroup.add(signBoard);

  // Side walls & back interior walls
  const leftWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 3.15, 2.05)), innerWallMat);
  leftWall.position.set(-2.58, 1.57, -0.5);
  boothGroup.add(leftWall);

  const rightWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 3.15, 2.05)), innerWallMat);
  rightWall.position.set(2.58, 1.57, -0.5);
  boothGroup.add(rightWall);

  const backWall = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.32, 3.15, 0.16)), innerWallMat);
  backWall.position.set(0, 1.57, -1.5);
  boothGroup.add(backWall);

  // Drape back red curtain
  const curtain = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(4.55, 2.25)), backCurtainMat);
  curtain.position.set(0, 2.18, -1.38);
  boothGroup.add(curtain);

  // Front counter plank + 4 corbels
  const counterLedge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.85, 0.12, 0.72)), redPlankMat);
  counterLedge.position.set(0, 1.12, 0.45);
  boothGroup.add(counterLedge);

  for (const cx of [-2.15, -0.95, 0.95, 2.15]) {
    const corbel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.24, 0.24)), darkRedTrimMat);
    corbel.position.set(cx, 0.96, 0.62);
    boothGroup.add(corbel);
  }

  // Back shelf (for 3x10 cans!) + floor inside booth
  const backShelf = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.95, 0.12, 0.72)), crateMat);
  backShelf.position.set(0, SHELF_Y - 0.06, SHELF_Z);
  boothGroup.add(backShelf);

  const boothFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.2, 0.08, 1.95)), darkRedTrimMat);
  boothFloor.position.set(0, 0.04, -0.5);
  boothGroup.add(boothFloor);

  // Left & Right front structural corner pillars
  for (const px of [-2.46, 2.46]) {
    const pillar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.22, 1.98, 0.22)), redPlankMat);
    pillar.position.set(px, 2.12, 0.38);
    boothGroup.add(pillar);
  }

  // Side counter props matching photo: striped popcorn cups, "3 BALLS" easel sign, ball crate + loose balls
  const cupGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.065, 0.22, 12));
  for (const [cx, cz] of [
    [-1.56, 0.52],
    [-1.30, 0.54],
    [-2.22, 0.18],
  ]) {
    const cup = new THREE.Mesh(cupGeo, cupMat);
    cup.position.set(cx, 1.29, cz);
    boothGroup.add(cup);
  }

  const priceEasel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.56, 0.06)), priceSignMat);
  priceEasel.position.set(0.32, 1.44, 0.48);
  priceEasel.rotation.x = -0.18;
  boothGroup.add(priceEasel);

  const crateBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.28, 0.46)), crateMat);
  crateBox.position.set(1.88, 1.31, 0.44);
  boothGroup.add(crateBox);

  const smallBallGeo = trackGeo(new THREE.SphereGeometry(0.068, 12, 10));
  const decoBallMats = [
    trackMat(createMat(useToon, { color: 0x2563eb, roughness: 0.72 })),
    trackMat(createMat(useToon, { color: 0x16a34a, roughness: 0.72 })),
    trackMat(createMat(useToon, { color: 0xdc2626, roughness: 0.72 })),
  ];
  decoBallMats.forEach((bm, i) => {
    const b = new THREE.Mesh(smallBallGeo, bm);
    b.position.set(1.12 + i * 0.16, 1.24, 0.48);
    boothGroup.add(b);
  });

  // Upper Marquee Fascia + Arched Wooden Pediment + Roof
  const marqueeHeader = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.68, 0.46, 0.85)), headerMat);
  marqueeHeader.position.set(0, 3.16, 0.16);
  boothGroup.add(marqueeHeader);

  const marqueeCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.82, 0.09, 0.96)), darkRedTrimMat);
  marqueeCap.position.set(0, 3.42, 0.16);
  boothGroup.add(marqueeCap);

  // Semicircular Arched Top Plank Crest (upright XY semicircle matching reference silhouette!)
  const archShape = new THREE.Shape();
  archShape.moveTo(2.18, 0);
  archShape.absarc(0, 0, 2.18, 0, Math.PI, false);
  archShape.closePath();
  const archGeo = trackGeo(
    new THREE.ExtrudeGeometry(archShape, {
      depth: 0.16,
      bevelEnabled: false,
      curveSegments: 28,
    }),
  );
  // Normalize UVs cleanly into [0..1] for plank pattern across 4.36m width
  const archUv = archGeo.getAttribute('uv');
  if (archUv) {
    for (let i = 0; i < archUv.count; i++) {
      archUv.setXY(i, archUv.getX(i) * 0.23 + 0.5, archUv.getY(i) * 0.45);
    }
    archUv.needsUpdate = true;
  }
  const archDisc = new THREE.Mesh(archGeo, redPlankMat);
  archDisc.position.set(0, 3.24, -0.34);
  boothGroup.add(archDisc);

  // Riveted arched rim torus around pediment
  const archRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(2.19, 0.065, 8, 28, Math.PI)),
    darkRedTrimMat,
  );
  archRim.position.set(0, 3.24, -0.26);
  boothGroup.add(archRim);

  // Marquee glowing bulbs along header & both vertical posts!
  const bulbGeo = trackGeo(new THREE.SphereGeometry(0.048, 8, 8));
  const animatedBulbs: Array<{ mesh: THREE.Mesh; idx: number }> = [];

  for (let i = 0; i < 24; i++) {
    const bx = THREE.MathUtils.lerp(-2.55, 2.55, i / 23);
    const bulb = new THREE.Mesh(bulbGeo, i % 2 === 0 ? warmBulbMat : pinkBulbMat);
    bulb.position.set(bx, 2.88, 0.55);
    boothGroup.add(bulb);
    animatedBulbs.push({ mesh: bulb, idx: i });
  }
  for (const px of [-2.56, 2.56]) {
    for (let j = 0; j < 11; j++) {
      const by = THREE.MathUtils.lerp(1.26, 2.82, j / 10);
      const bulb = new THREE.Mesh(bulbGeo, j % 2 === 0 ? pinkBulbMat : warmBulbMat);
      bulb.position.set(px, by, 0.48);
      boothGroup.add(bulb);
      animatedBulbs.push({ mesh: bulb, idx: j });
    }
  }

  // Red & White Triangular Bunting Pennants across top opening
  const flagGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.30, 3));
  for (let i = 0; i < 10; i++) {
    const fx = THREE.MathUtils.lerp(-2.12, 2.12, i / 9);
    const sagY = Math.sin((i / 9) * Math.PI) * 0.14;
    const flag = new THREE.Mesh(flagGeo, i % 2 === 0 ? buntingRedMat : buntingWhiteMat);
    flag.position.set(fx, 2.66 - sagY, 0.34);
    flag.rotation.x = Math.PI;
    boothGroup.add(flag);
  }

  // =========================================================================
  // 2. THREE CUP/CAN PYRAMIDS (3 x 10 = 30 DYNAMIC CANS!)
  // =========================================================================
  const canGeo = trackGeo(new THREE.CylinderGeometry(CAN_RADIUS, CAN_RADIUS * 0.96, CAN_HEIGHT, 14));
  const cans: CanBody[] = [];

  for (let p = 0; p < PYRAMID_X.length; p++) {
    const px = PYRAMID_X[p];
    // 4 rows: 4 bottom, 3, 2, 1 top
    for (let row = 0; row < 4; row++) {
      const cols = 4 - row;
      for (let col = 0; col < cols; col++) {
        const cx = px + (col - (cols - 1) * 0.5) * (CAN_RADIUS * 2.08);
        const cy = SHELF_Y + CAN_HEIGHT * 0.5 + row * (CAN_HEIGHT * 1.01);
        const cz = SHELF_Z + 0.08;
        const canMesh = new THREE.Mesh(canGeo, canMat);
        canMesh.position.set(cx, cy, cz);
        boothGroup.add(canMesh);
        cans.push({
          mesh: canMesh,
          pyramidIdx: p,
          restPos: new THREE.Vector3(cx, cy, cz),
          active: true,
          knocked: false,
          vx: 0,
          vy: 0,
          vz: 0,
          rx: 0,
          ry: 0,
          rz: 0,
          floorY: SHELF_Y + CAN_RADIUS,
        });
      }
    }
  }

  // =========================================================================
  // 3. FOREGROUND BALL-LAUNCHER MACHINE + 3 CARNIVAL BALLS + AIM RETICLE
  // =========================================================================
  const launcherGroup = new THREE.Group();
  root.add(launcherGroup);

  const turretBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 0.16, 16)),
    darkRedTrimMat,
  );
  turretBase.position.y = -0.18;
  launcherGroup.add(turretBase);

  const cannonPivot = new THREE.Group();
  launcherGroup.add(cannonPivot);

  const barrel = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.115, 0.145, 0.62, 16)),
    launcherBodyMat,
  );
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0, -0.2);
  cannonPivot.add(barrel);

  const muzzleRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.125, 0.025, 8, 20)),
    goldMat,
  );
  muzzleRing.position.set(0, 0, -0.5);
  cannonPivot.add(muzzleRing);

  const springCoil = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.135, 0.018, 6, 18)),
    chromeMat,
  );
  springCoil.position.set(0, 0, -0.04);
  cannonPivot.add(springCoil);

  // Ready ball peeking out of muzzle when loaded
  const readyBallMat = trackMat(createMat(useToon, { color: 0xef4444, roughness: 0.72 }));
  const readyBallMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.105, 14, 12)), readyBallMat);
  readyBallMesh.position.set(0, 0, -0.52);
  cannonPivot.add(readyBallMesh);

  // Aim Reticle Ring near the booth shelf so player clearly sees where the next ball goes
  const aimReticle = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.26, 0.024, 8, 24)), reticleMat);
  aimReticle.position.set(0, 1.56, SHELF_Z + 0.35);
  boothGroup.add(aimReticle);

  // 3 Thrown Carnival Balls pool
  const ballColors = [0xef4444, 0x2563eb, 0xfacc15];
  const ballGeo = trackGeo(new THREE.SphereGeometry(0.14, 14, 12));
  const thrownBalls: ThrownBallState[] = ballColors.map((col, idx) => {
    const m = new THREE.Mesh(ballGeo, trackMat(createMat(useToon, { color: col, roughness: 0.72 })));
    m.visible = false;
    boothGroup.add(m);
    return {
      mesh: m,
      ballIdx: idx,
      active: false,
      impacted: false,
      t: 0,
      duration: 0.38,
      startPos: new THREE.Vector3(),
      targetPos: new THREE.Vector3(),
      targetPyramid: idx,
      vx: 0,
      vy: 0,
      vz: 0,
    };
  });

  // Runtime state
  let aimTargetX = 0; // in [-1.8, 1.8] booth space
  let aimTargetY = 1.55;
  let currentAimX = 0;
  let currentAimY = 1.55;
  let recoilVal = 0;
  let ballsFired = 0;
  const knockedPyramids = [false, false, false];

  const reset = () => {
    ballsFired = 0;
    aimTargetX = PYRAMID_X[0];
    aimTargetY = 1.52;
    currentAimX = PYRAMID_X[0];
    currentAimY = 1.52;
    recoilVal = 0;
    readyBallMesh.visible = true;
    aimReticle.visible = true;
    knockedPyramids.fill(false);

    for (const c of cans) {
      c.active = true;
      c.knocked = false;
      c.vx = 0;
      c.vy = 0;
      c.vz = 0;
      c.rx = 0;
      c.ry = 0;
      c.rz = 0;
      c.mesh.visible = true;
      c.mesh.position.copy(c.restPos);
      c.mesh.rotation.set(0, 0, 0);
    }

    for (const b of thrownBalls) {
      b.active = false;
      b.impacted = false;
      b.mesh.visible = false;
    }

    rig.ballsFired = 0;
  };

  const setAimTarget = (normX: number, normY: number) => {
    aimTargetX = THREE.MathUtils.clamp(normX * 1.9, -1.85, 1.85);
    aimTargetY = THREE.MathUtils.clamp(1.25 + (1 - normY) * 0.65, 1.25, 1.95);
  };

  const pickBestTargetPyramid = (hint?: number): number => {
    if (typeof hint === 'number' && hint >= 0 && hint <= 2) return hint;
    // Choose closest standing pyramid to current cursor/aim X, else closest overall
    let bestP = 0;
    let bestScore = Infinity;
    for (let p = 0; p < 3; p++) {
      const dist = Math.abs(currentAimX - PYRAMID_X[p]) + (knockedPyramids[p] ? 4.5 : 0);
      if (dist < bestScore) {
        bestScore = dist;
        bestP = p;
      }
    }
    return bestP;
  };

  const fireBall = (targetPyramidHint?: number): boolean => {
    if (ballsFired >= 3) return false;
    const b = thrownBalls[ballsFired];
    if (!b) return false;

    const pIdx = pickBestTargetPyramid(targetPyramidHint);
    const px = PYRAMID_X[pIdx];
    const tx = THREE.MathUtils.lerp(px, currentAimX, Math.abs(currentAimX - px) < 0.7 ? 0.15 : 0);
    const ty = 1.48;
    const tz = SHELF_Z + 0.12;

    // Convert launcher muzzle world-ish offset into booth local coordinates
    const launcherLocal = launcherGroup.position.clone().sub(boothGroup.position);
    b.active = true;
    b.impacted = false;
    b.t = 0;
    b.duration = 0.36;
    b.targetPyramid = pIdx;
    b.startPos.set(launcherLocal.x, launcherLocal.y + 0.08, launcherLocal.z - 0.55);
    b.targetPos.set(tx, ty, tz);
    b.mesh.position.copy(b.startPos);
    b.mesh.visible = true;

    ballsFired += 1;
    rig.ballsFired = ballsFired;
    recoilVal = 1.0;
    readyBallMesh.visible = ballsFired < 3;
    if (ballsFired >= 3) {
      aimReticle.visible = false;
    } else {
      // Shift default aim smoothly toward next standing pyramid
      const nextStanding = knockedPyramids.findIndex((k, idx) => !k && idx !== pIdx);
      if (nextStanding >= 0) {
        aimTargetX = PYRAMID_X[nextStanding];
      }
    }
    return true;
  };

  const scatterPyramidCans = (pIdx: number, ballHitPos: THREE.Vector3) => {
    knockedPyramids[pIdx] = true;
    for (const c of cans) {
      if (c.pyramidIdx !== pIdx || c.knocked) continue;
      c.knocked = true;
      const dx = c.mesh.position.x - ballHitPos.x;
      const dy = c.mesh.position.y - ballHitPos.y;
      c.vx = dx * 7.2 + (Math.random() - 0.5) * 3.8;
      c.vy = 2.6 + Math.max(0, dy) * 3.4 + Math.random() * 2.4;
      c.vz = -1.6 - Math.random() * 2.2 + (Math.random() > 0.65 ? 3.5 : 0);
      c.rx = (Math.random() - 0.5) * 18;
      c.ry = (Math.random() - 0.5) * 16;
      c.rz = (Math.random() - 0.5) * 18;
    }
  };

  const update = (dt: number, timeSec: number): CanTossHitEvent | null => {
    let hitEvent: CanTossHitEvent | null = null;

    // Gentle bulb twinkle
    for (let i = 0; i < animatedBulbs.length; i++) {
      const b = animatedBulbs[i];
      const pulse = 0.85 + Math.sin(timeSec * 6.5 + b.idx * 0.85) * 0.22;
      b.mesh.scale.setScalar(pulse);
    }

    // Smooth launcher turret aiming & recoil recovery
    currentAimX = THREE.MathUtils.damp(currentAimX, aimTargetX, 12, dt);
    currentAimY = THREE.MathUtils.damp(currentAimY, aimTargetY, 12, dt);
    recoilVal = THREE.MathUtils.damp(recoilVal, 0, 14, dt);

    const dxBooth = currentAimX - (launcherGroup.position.x - boothGroup.position.x);
    const dzBooth = SHELF_Z - (launcherGroup.position.z - boothGroup.position.z);
    cannonPivot.rotation.y = Math.atan2(-dxBooth, -dzBooth);
    cannonPivot.rotation.x = 0.14 + (currentAimY - 1.5) * 0.25 + recoilVal * 0.22;
    barrel.position.z = -0.2 + recoilVal * 0.14;
    readyBallMesh.position.z = -0.52 + recoilVal * 0.14;

    if (aimReticle.visible) {
      aimReticle.position.set(currentAimX, currentAimY, SHELF_Z + 0.38);
      aimReticle.rotation.z += dt * 2.4;
      const pulseScale = 1 + Math.sin(timeSec * 8) * 0.08;
      aimReticle.scale.setScalar(pulseScale);
    }

    // Update flying balls
    for (const b of thrownBalls) {
      if (!b.active) continue;
      b.t += dt;
      if (!b.impacted) {
        const u = Math.min(1, b.t / b.duration);
        const arc = Math.sin(u * Math.PI) * 0.42;
        b.mesh.position.lerpVectors(b.startPos, b.targetPos, u);
        b.mesh.position.y += arc;
        b.mesh.rotation.x += dt * 18;
        b.mesh.rotation.z += dt * 10;

        if (u >= 0.92) {
          b.impacted = true;
          b.vx = (Math.random() - 0.5) * 3.5;
          b.vy = 2.4;
          b.vz = 3.2;
          scatterPyramidCans(b.targetPyramid, b.targetPos);
          const worldHit = b.targetPos.clone().add(boothGroup.position);
          hitEvent = {
            ballIdx: b.ballIdx,
            pyramidIdx: b.targetPyramid,
            impactX: worldHit.x,
            impactY: worldHit.y,
            impactZ: worldHit.z,
          };
        }
      } else {
        b.vy -= 14.5 * dt;
        b.mesh.position.x += b.vx * dt;
        b.mesh.position.y += b.vy * dt;
        b.mesh.position.z += b.vz * dt;
        if (b.mesh.position.y <= 0.14) {
          b.mesh.position.y = 0.14;
          b.vy = Math.abs(b.vy) * 0.42;
          b.vx *= 0.85;
          b.vz *= 0.85;
        }
        if (b.t > b.duration + 1.8) {
          b.active = false;
          b.mesh.visible = false;
        }
      }
    }

    // Update knocked tumbling tin cans
    for (const c of cans) {
      if (!c.knocked || !c.active) continue;
      c.vy -= 15.0 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += c.rx * dt;
      c.mesh.rotation.y += c.ry * dt;
      c.mesh.rotation.z += c.rz * dt;

      // Determine floor (back shelf vs behind/front drop to booth floor)
      const onShelf =
        Math.abs(c.mesh.position.x) < 2.4 &&
        c.mesh.position.z > SHELF_Z - 0.36 &&
        c.mesh.position.z < SHELF_Z + 0.36;
      const groundY = onShelf ? SHELF_Y + CAN_RADIUS : 0.16;

      if (c.mesh.position.y <= groundY) {
        c.mesh.position.y = groundY;
        if (Math.abs(c.vy) > 0.65) {
          c.vy = Math.abs(c.vy) * 0.36;
          c.vx *= 0.72;
          c.vz *= 0.72;
          c.rx *= 0.6;
          c.rz *= 0.6;
        } else {
          c.vy = 0;
          c.vx *= Math.max(0, 1 - dt * 6);
          c.vz *= Math.max(0, 1 - dt * 6);
          c.rx *= 0.5;
          c.ry *= 0.5;
          c.rz *= 0.5;
        }
      }
      // Keep cans inside booth back wall
      if (c.mesh.position.z < -1.32) {
        c.mesh.position.z = -1.32;
        c.vz = Math.abs(c.vz) * 0.45;
      }
    }

    return hitEvent;
  };

  // Mark no outline so 4K outline pass never dark-halos tiny cans or marquee bulbs
  root.traverse((o) => {
    o.userData.__noOutline = true;
  });

  const rig: CanTossBoothRig = {
    root,
    boothGroup,
    launcherGroup,
    ballsFired: 0,
    reset,
    setAimTarget,
    fireBall,
    update,
    dispose: () => {
      texs.forEach((t) => t.dispose());
      mats.forEach((m) => m.dispose());
      geos.forEach((g) => g.dispose());
    },
  };

  return rig;
}
