import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AdaptiveResolutionScaler,
  type CartoonMaterial,
  computeCappedRenderSize,
  createCartoonMaterial,
  createSafeWebGLRenderer,
  getMaxTextureAnisotropy,
  getPerformanceTier,
  getSharedToonGradient,
  getThreeRenderConfig,
  isToonInkQuality,
} from '../../utils/tvPerformance';
import {
  type BombAndExplosionSpriteBundle,
  createBombAndExplosionSpriteBundle,
} from './lottieSpriteAtlas';

export type FruitTargetKind =
  | 'watermelon'
  | 'apple'
  | 'orange'
  | 'pineapple'
  | 'star'
  | 'bomb';

export type SlashDirection = 'left' | 'right' | 'up' | 'down' | 'any';

export interface SaberTargetVisual {
  id: number;
  active: boolean;
  kind: FruitTargetKind;
  direction: SlashDirection;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  highlight: number;
}

export interface SaberInputState {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  slashFlash: number;
}

interface TargetSlot {
  root: THREE.Group;
  modelGroups: Record<FruitTargetKind, THREE.Group>;
  bombSprite: THREE.Sprite;
  bombMat: THREE.SpriteMaterial;
  arrowGroup: THREE.Group;
  arrowMesh: THREE.Mesh;
  arrowMat: THREE.MeshBasicMaterial;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  bombWarnMesh: THREE.Mesh;
}

interface ExplosionSlot {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  elapsed: number;
  duration: number;
  baseScale: number;
}

interface SlicedHalfSlot {
  active: boolean;
  root: THREE.Group;
  outerMesh: THREE.Mesh;
  outerMat: CartoonMaterial;
  innerMesh: THREE.Mesh;
  innerMat: CartoonMaterial;
  vx: number;
  vy: number;
  vz: number;
  vrx: number;
  vry: number;
  vrz: number;
  life: number;
}

interface SplashDropSlot {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface SaberRig {
  root: THREE.Group;
  bladeGlowMat: THREE.MeshBasicMaterial;
  trailMeshes: THREE.Mesh[];
  trailMats: THREE.MeshBasicMaterial[];
  history: { x: number; y: number; z: number }[];
}

interface FruitTextureBundle {
  watermelonSkin: THREE.CanvasTexture;
  watermelonSkinBump: THREE.CanvasTexture;
  watermelonCut: THREE.CanvasTexture;
  appleSkin: THREE.CanvasTexture;
  appleSkinBump: THREE.CanvasTexture;
  appleCut: THREE.CanvasTexture;
  orangeSkin: THREE.CanvasTexture;
  orangeSkinBump: THREE.CanvasTexture;
  orangeCut: THREE.CanvasTexture;
  pineappleSkin: THREE.CanvasTexture;
  pineappleSkinBump: THREE.CanvasTexture;
  pineappleCut: THREE.CanvasTexture;
  leafTex: THREE.CanvasTexture;
}

const TARGET_POOL_SIZE = 10;
const HALF_POOL_SIZE = 14;
const SPLASH_POOL_SIZE = 36;
const EXPLOSION_POOL_SIZE = 5;
const TRAIL_SEGMENTS = 5;

const JUICE_COLORS: Record<FruitTargetKind, number> = {
  watermelon: 0xe11d48,
  apple: 0xfef3c7,
  orange: 0xf97316,
  pineapple: 0xfacc15,
  star: 0xfde047,
  bomb: 0xf97316,
};

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvasTex(
  size: number,
  isColor: boolean,
  anisotropy: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildRealisticFruitTextures(anisotropy: number, compact: boolean): FruitTextureBundle {
  const rng = seededRand(4219);
  const skinSize = compact ? 256 : 512;
  const bumpSize = compact ? 128 : 256;
  const cutSize = compact ? 256 : 512;

  // 1. Watermelon Skin (rich mottled greens + wavy dark jaguar stripes)
  const watermelonSkin = makeCanvasTex(skinSize, true, anisotropy, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#1e5b27');
    grad.addColorStop(0.5, '#3b8c36');
    grad.addColorStop(1, '#266828');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Subtle light mottling
    for (let i = 0; i < 420; i++) {
      const x = rng() * s;
      const y = rng() * s;
      const r = 4 + rng() * 16;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(134, 219, 98, 0.14)' : 'rgba(18, 65, 24, 0.14)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 10 Organic jagged dark green stripes wrapping around longitude
    const stripes = 10;
    for (let st = 0; st < stripes; st++) {
      const baseX = (st + 0.5) * (s / stripes);
      ctx.fillStyle = '#0f3816';
      ctx.beginPath();
      const steps = 40;
      for (let i = 0; i <= steps; i++) {
        const y = (i / steps) * s;
        const pinch = Math.sin((i / steps) * Math.PI);
        const wobble = Math.sin(i * 0.9 + st * 2.1) * 7 + (rng() - 0.5) * 4;
        const halfW = (9 + Math.sin(i * 1.4 + st) * 4) * (0.35 + pinch * 0.85);
        const x = baseX + wobble + halfW;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = steps; i >= 0; i--) {
        const y = (i / steps) * s;
        const pinch = Math.sin((i / steps) * Math.PI);
        const wobble = Math.sin(i * 0.9 + st * 2.1) * 7 + (rng() - 0.5) * 4;
        const halfW = (9 + Math.sin(i * 1.4 + st) * 4) * (0.35 + pinch * 0.85);
        ctx.lineTo(baseX + wobble - halfW, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  });

  const watermelonSkinBump = makeCanvasTex(bumpSize, false, anisotropy, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 650; i++) {
      const v = Math.floor(110 + rng() * 36);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.beginPath();
      ctx.arc(rng() * s, rng() * s, 2 + rng() * 6, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  // Watermelon Sliced Cross-Section
  const watermelonCut = makeCanvasTex(cutSize, true, anisotropy, (ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#1d5e24';
    ctx.fillRect(0, 0, s, s);

    // Outer rind -> white pith -> juicy ruby flesh
    const rOuter = c * 0.97;
    ctx.fillStyle = '#2d7a31';
    ctx.beginPath();
    ctx.arc(c, c, rOuter, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#dcfce7';
    ctx.beginPath();
    ctx.arc(c, c, c * 0.89, 0, Math.PI * 2);
    ctx.fill();

    const fleshGrad = ctx.createRadialGradient(c, c, 10, c, c, c * 0.84);
    fleshGrad.addColorStop(0, '#e11d48');
    fleshGrad.addColorStop(0.55, '#ef4444');
    fleshGrad.addColorStop(0.92, '#f87171');
    fleshGrad.addColorStop(1, '#fecaca');
    ctx.fillStyle = fleshGrad;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.83, 0, Math.PI * 2);
    ctx.fill();

    // Subtle fibrous marbling in pulp
    ctx.strokeStyle = 'rgba(255, 228, 230, 0.22)';
    ctx.lineWidth = 4;
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.quadraticCurveTo(
        c + Math.cos(ang + 0.3) * 85,
        c + Math.sin(ang + 0.3) * 85,
        c + Math.cos(ang) * 165,
        c + Math.sin(ang) * 165,
      );
      ctx.stroke();
    }

    // Realistic black teardrop seeds arranged in a natural ring
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const dist = c * (0.42 + (i % 2) * 0.14);
      const sx = c + Math.cos(ang) * dist;
      const sy = c + Math.sin(ang) * dist;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(ang + Math.PI / 2);
      ctx.fillStyle = '#1c1917';
      ctx.beginPath();
      ctx.ellipse(0, 0, 7, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.ellipse(-2, -3, 1.8, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // 2. Apple Skin (natural crimson-to-golden mottled blush + lenticel speckles)
  const appleSkin = makeCanvasTex(skinSize, true, anisotropy, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#991b1b');
    grad.addColorStop(0.25, '#dc2626');
    grad.addColorStop(0.75, '#b91c1c');
    grad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Golden-honey blush patch on one side (makes apple look super natural)
    const blush = ctx.createRadialGradient(s * 0.35, s * 0.45, 16, s * 0.35, s * 0.45, s * 0.32);
    blush.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
    blush.addColorStop(0.55, 'rgba(249, 115, 22, 0.36)');
    blush.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = blush;
    ctx.fillRect(0, 0, s, s);

    // Subtle vertical skin striations
    for (let i = 0; i < 140; i++) {
      ctx.strokeStyle = rng() > 0.5 ? 'rgba(127, 29, 29, 0.22)' : 'rgba(254, 202, 202, 0.16)';
      ctx.lineWidth = 2 + rng() * 3;
      const x = rng() * s;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + (rng() - 0.5) * 12, s);
      ctx.stroke();
    }

    // Fine pale lenticel dots
    for (let i = 0; i < 360; i++) {
      ctx.fillStyle = 'rgba(254, 243, 199, 0.42)';
      ctx.beginPath();
      ctx.arc(rng() * s, rng() * s, 1 + rng() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const appleSkinBump = makeCanvasTex(bumpSize, false, anisotropy, (ctx, s) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 400; i++) {
      const v = Math.floor(118 + rng() * 22);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rng() * s, rng() * s, 3, 6);
    }
  });

  const appleCut = makeCanvasTex(cutSize, true, anisotropy, (ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(c, c, c * 0.97, 0, Math.PI * 2);
    ctx.fill();

    const flesh = ctx.createRadialGradient(c, c, 12, c, c, c * 0.92);
    flesh.addColorStop(0, '#fef9c3');
    flesh.addColorStop(0.6, '#fef3c7');
    flesh.addColorStop(0.95, '#fde68a');
    flesh.addColorStop(1, '#fca5a5');
    ctx.fillStyle = flesh;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.91, 0, Math.PI * 2);
    ctx.fill();

    // Faint core outline + 2 brown seeds
    ctx.strokeStyle = 'rgba(217, 119, 6, 0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(c, c, 46, 62, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (const dx of [-18, 18]) {
      ctx.save();
      ctx.translate(c + dx, c + 4);
      ctx.rotate(dx > 0 ? 0.25 : -0.25);
      ctx.fillStyle = '#451a03';
      ctx.beginPath();
      ctx.ellipse(0, 0, 8, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  // 3. Orange Skin & Dimpled Citrus Bump + Juicy Cross-Section
  const orangeSkin = makeCanvasTex(skinSize, true, anisotropy, (ctx, s) => {
    const grad = ctx.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#ea580c');
    grad.addColorStop(0.5, '#f97316');
    grad.addColorStop(1, '#c2410c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    for (let i = 0; i < 1600; i++) {
      const x = rng() * s;
      const y = rng() * s;
      ctx.fillStyle = rng() > 0.45 ? 'rgba(253, 186, 116, 0.24)' : 'rgba(154, 52, 18, 0.22)';
      ctx.beginPath();
      ctx.arc(x, y, 1.5 + rng() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const orangeSkinBump = makeCanvasTex(bumpSize, false, anisotropy, (ctx, s) => {
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 2400; i++) {
      const x = rng() * s;
      const y = rng() * s;
      ctx.fillStyle = '#454545';
      ctx.beginPath();
      ctx.arc(x, y, 1.4 + rng() * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const orangeCut = makeCanvasTex(cutSize, true, anisotropy, (ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(c, c, c * 0.96, 0, Math.PI * 2);
    ctx.fill();

    // Spongy white pith
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(c, c, c * 0.87, 0, Math.PI * 2);
    ctx.fill();

    // 10 Juicy citrus segments
    const segs = 10;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2 + 0.035;
      const a1 = ((i + 1) / segs) * Math.PI * 2 - 0.035;
      const sg = ctx.createRadialGradient(c, c, 12, c, c, c * 0.8);
      sg.addColorStop(0, '#fed7aa');
      sg.addColorStop(0.28, '#fb923c');
      sg.addColorStop(1, '#ea580c');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos((a0 + a1) * 0.5) * 18, c + Math.sin((a0 + a1) * 0.5) * 18);
      ctx.arc(c, c, c * 0.79, a0, a1);
      ctx.closePath();
      ctx.fill();
    }

    // Center white pith hub
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(c, c, 19, 0, Math.PI * 2);
    ctx.fill();
  });

  // 4. Pineapple Diamond Scales Skin & Bump + Golden Fibrous Flesh
  const pineappleSkin = makeCanvasTex(skinSize, true, anisotropy, (ctx, s) => {
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(0, 0, s, s);

    const cols = 10;
    const rows = 9;
    const cw = s / cols;
    const rh = s / rows;

    for (let r = -1; r <= rows + 1; r++) {
      for (let col = -1; col <= cols + 1; col++) {
        const cx = (col + (r % 2) * 0.5) * cw;
        const cy = r * rh;

        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, cw * 0.65);
        g.addColorStop(0, '#fef08a');
        g.addColorStop(0.35, '#eab308');
        g.addColorStop(0.8, '#b45309');
        g.addColorStop(1, '#713f12');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx, cy - rh * 0.56);
        ctx.lineTo(cx + cw * 0.54, cy);
        ctx.lineTo(cx, cy + rh * 0.56);
        ctx.lineTo(cx - cw * 0.54, cy);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Dark bract eye in center of each pineapple scale
        ctx.fillStyle = '#713f12';
        ctx.beginPath();
        ctx.arc(cx, cy + 3, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });

  const pineappleSkinBump = makeCanvasTex(bumpSize, false, anisotropy, (ctx, s) => {
    ctx.fillStyle = '#252525';
    ctx.fillRect(0, 0, s, s);
    const cols = 10;
    const rows = 9;
    const cw = s / cols;
    const rh = s / rows;

    for (let r = -1; r <= rows + 1; r++) {
      for (let col = -1; col <= cols + 1; col++) {
        const cx = (col + (r % 2) * 0.5) * cw;
        const cy = r * rh;
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, cw * 0.6);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.65, '#a3a3a3');
        g.addColorStop(1, '#202020');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx, cy - rh * 0.54);
        ctx.lineTo(cx + cw * 0.52, cy);
        ctx.lineTo(cx, cy + rh * 0.54);
        ctx.lineTo(cx - cw * 0.52, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
  });

  const pineappleCut = makeCanvasTex(cutSize, true, anisotropy, (ctx, s) => {
    const c = s / 2;
    ctx.fillStyle = '#a16207';
    ctx.fillRect(0, 0, s, s);

    const flesh = ctx.createRadialGradient(c, c, 24, c, c, c * 0.9);
    flesh.addColorStop(0, '#fef9c3');
    flesh.addColorStop(0.24, '#fde047');
    flesh.addColorStop(0.86, '#facc15');
    flesh.addColorStop(1, '#ca8a04');
    ctx.fillStyle = flesh;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.89, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(202, 138, 4, 0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, c * 0.23, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Natural veined leaf texture
  const leafTex = makeCanvasTex(128, true, anisotropy, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, s, s);
    g.addColorStop(0, '#15803d');
    g.addColorStop(0.5, '#22c55e');
    g.addColorStop(1, '#166534');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(187, 247, 208, 0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, 0);
    ctx.lineTo(s * 0.5, s);
    ctx.stroke();
  });

  return {
    watermelonSkin,
    watermelonSkinBump,
    watermelonCut,
    appleSkin,
    appleSkinBump,
    appleCut,
    orangeSkin,
    orangeSkinBump,
    orangeCut,
    pineappleSkin,
    pineappleSkinBump,
    pineappleCut,
    leafTex,
  };
}

function createFruitSurfaceMaterial(params: {
  map: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  roughness: number;
  shininess?: number;
}): CartoonMaterial {
  if (isToonInkQuality()) {
    return new THREE.MeshToonMaterial({
      map: params.map,
      gradientMap: getSharedToonGradient(),
    });
  }
  if (getPerformanceTier() === 'high') {
    return new THREE.MeshStandardMaterial({
      map: params.map,
      bumpMap: params.bumpMap,
      bumpScale: params.bumpScale ?? 0.02,
      roughness: params.roughness,
      metalness: 0.02,
    });
  }
  return new THREE.MeshPhongMaterial({
    map: params.map,
    bumpMap: params.bumpMap,
    bumpScale: params.bumpScale ?? 0.02,
    shininess: params.shininess ?? Math.round((1 - params.roughness) * 95 + 18),
    specular: 0x484848,
  });
}

function createWatermelonLathe(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * Math.PI;
    const r = Math.sin(ang) * 0.48;
    const y = -Math.cos(ang) * 0.62;
    pts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2); // Horizontal classic watermelon posture
  geo.computeVertexNormals();
  return geo;
}

function createAppleLathe(): THREE.LatheGeometry {
  // Authentic apple silhouette with top & bottom dimples + wide upper shoulders
  const pts: THREE.Vector2[] = [];
  const profile: Array<[number, number]> = [
    [0.001, -0.34],
    [0.12, -0.4],
    [0.26, -0.37],
    [0.37, -0.24],
    [0.44, -0.05],
    [0.47, 0.14],
    [0.44, 0.3],
    [0.34, 0.41],
    [0.19, 0.43],
    [0.08, 0.36],
    [0.001, 0.31],
  ];
  for (const [r, y] of profile) {
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

function createOrangeLathe(): THREE.LatheGeometry {
  // Slightly oblate citrus shape with delicate top/bottom dimples
  const pts: THREE.Vector2[] = [];
  const steps = 20;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * Math.PI;
    const r = Math.sin(ang) * 0.46;
    const flatten = 0.91 - (t < 0.12 || t > 0.88 ? 0.04 : 0);
    const y = -Math.cos(ang) * 0.46 * flatten;
    pts.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

function createPineappleLathe(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const profile: Array<[number, number]> = [
    [0.001, -0.46],
    [0.18, -0.45],
    [0.34, -0.34],
    [0.41, -0.14],
    [0.42, 0.06],
    [0.39, 0.25],
    [0.31, 0.39],
    [0.18, 0.45],
    [0.001, 0.46],
  ];
  for (const [r, y] of profile) {
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, 26);
  geo.computeVertexNormals();
  return geo;
}

function createCurvedLeafGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.14, 0.14, 0.06, 0.38);
  shape.quadraticCurveTo(0, 0.42, -0.02, 0.4);
  shape.quadraticCurveTo(-0.14, 0.18, 0, 0);
  const geo = new THREE.ShapeGeometry(shape, 8);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setZ(i, -y * y * 0.45);
  }
  geo.computeVertexNormals();
  return geo;
}

function createStarExtrudeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.56 : 0.26;
    const ang = (i * Math.PI) / 5 - Math.PI / 2;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function directionToAngleZ(dir: SlashDirection): number {
  switch (dir) {
    case 'right':
      return 0;
    case 'up':
      return Math.PI / 2;
    case 'left':
      return Math.PI;
    case 'down':
      return -Math.PI / 2;
    case 'any':
    default:
      return 0;
  }
}

function createBoldArrowGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.34, -0.11);
  s.lineTo(0.06, -0.11);
  s.lineTo(0.06, -0.25);
  s.lineTo(0.36, 0);
  s.lineTo(0.06, 0.25);
  s.lineTo(0.06, 0.11);
  s.lineTo(-0.34, 0.11);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

function createCrossXGeometry(): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  const a = 0.24;
  const t = 0.08;
  s.moveTo(0, a);
  s.lineTo(a, 0);
  s.lineTo(0, -a);
  s.lineTo(-a, 0);
  s.closePath();
  const hole = new THREE.Path();
  hole.moveTo(0, a - t * 1.4);
  hole.lineTo(-(a - t * 1.4), 0);
  hole.lineTo(0, -(a - t * 1.4));
  hole.lineTo(a - t * 1.4, 0);
  hole.closePath();
  s.holes.push(hole);
  return new THREE.ShapeGeometry(s);
}

export class FruitSaberWorld3D {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly container: HTMLElement;
  private readonly scaler: AdaptiveResolutionScaler;
  private readonly cfg = getThreeRenderConfig();
  private readonly isSoftwareGl: boolean;
  private readonly pmremGenerator: THREE.PMREMGenerator | null = null;
  private readonly envTarget: THREE.WebGLRenderTarget | null = null;

  private readonly trackedGeos: THREE.BufferGeometry[] = [];
  private readonly trackedMats: THREE.Material[] = [];
  private readonly trackedTex: THREE.Texture[] = [];
  private readonly textures: FruitTextureBundle;

  private readonly targetSlots: TargetSlot[] = [];
  private readonly halfSlots: SlicedHalfSlot[] = [];
  private readonly splashSlots: SplashDropSlot[] = [];
  private readonly explosionSlots: ExplosionSlot[] = [];
  private readonly sabers: SaberRig[] = [];
  private readonly petals: {
    mesh: THREE.Mesh;
    baseX: number;
    phase: number;
    speed: number;
    fallRate: number;
  }[] = [];

  private readonly spriteBundle: BombAndExplosionSpriteBundle;
  private bombFrames: THREE.CanvasTexture[] = [];
  private bombFps = 25;
  private explosionFrames: THREE.CanvasTexture[] = [];
  private explosionFps = 30;
  private showDirectionalHints = true;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.isSoftwareGl = this.cfg.isSoftwareGl;

    this.renderer = createSafeWebGLRenderer({
      antialias: this.cfg.antialias,
      powerPreference: 'high-performance',
      alpha: true,
      stencil: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(this.cfg.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = this.cfg.useACES
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    if (this.cfg.useACES) {
      this.renderer.toneMappingExposure = 1.06;
    }
    this.renderer.shadowMap.enabled = false;

    this.scaler = new AdaptiveResolutionScaler(
      this.renderer,
      this.cfg.pixelRatio,
      this.cfg.isSoftwareGl || this.cfg.isTv ? 0.65 : 0.8,
    );

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    if (this.cfg.useEnvMap) {
      this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
      this.envTarget = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envTarget.texture;
    }

    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 60);
    this.camera.position.set(0, 1.75, 5.65);
    this.camera.lookAt(0, 1.5, -2.5);

    const hemi = new THREE.HemisphereLight(
      0xfffbeb,
      0x92400e,
      this.cfg.useEnvMap ? 0.95 : 1.25,
    );
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, this.cfg.useEnvMap ? 2.1 : 2.2);
    sun.position.set(5.5, 10.5, 8.5);
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xe0f2fe, 0.85);
    rim.position.set(-6, 4, -5);
    this.scene.add(rim);

    const isLowPower =
      this.cfg.isTv || this.cfg.isSoftwareGl || getPerformanceTier() === 'tv-low';
    this.textures = buildRealisticFruitTextures(
      getMaxTextureAnisotropy(this.renderer),
      isLowPower,
    );
    this.trackedTex.push(
      this.textures.watermelonSkin,
      this.textures.watermelonSkinBump,
      this.textures.watermelonCut,
      this.textures.appleSkin,
      this.textures.appleSkinBump,
      this.textures.appleCut,
      this.textures.orangeSkin,
      this.textures.orangeSkinBump,
      this.textures.orangeCut,
      this.textures.pineappleSkin,
      this.textures.pineappleSkinBump,
      this.textures.pineappleCut,
      this.textures.leafTex,
    );

    this.spriteBundle = createBombAndExplosionSpriteBundle(
      isLowPower ? 96 : 144,
      isLowPower ? 128 : 192,
    );
    this.bombFrames = [this.spriteBundle.bombFallback];
    this.explosionFrames = this.spriteBundle.explosionFallback;
    this.trackedTex.push(this.spriteBundle.bombFallback, ...this.spriteBundle.explosionFallback);

    this.buildTargetPool();
    this.buildHalfPool();
    this.buildSplashPool();
    this.buildExplosionPool();
    this.buildSabers();
    this.buildPetals();
    this.resize();

    void this.spriteBundle
      .loadLottieSequences(
        isLowPower ? 96 : 176,
        isLowPower ? 128 : 240,
        () => this.disposed,
      )
      .then(({ bomb, explosion }) => {
        if (this.disposed) return;
        if (bomb && bomb.frames.length > 0) {
          this.bombFrames = bomb.frames;
          this.bombFps = bomb.fps;
          this.trackedTex.push(...bomb.frames);
          for (const slot of this.targetSlots) {
            slot.bombMat.map = bomb.frames[0];
            slot.bombMat.needsUpdate = true;
          }
        }
        if (explosion && explosion.frames.length > 0) {
          this.explosionFrames = explosion.frames;
          this.explosionFps = explosion.fps;
          this.trackedTex.push(...explosion.frames);
          for (const ex of this.explosionSlots) {
            if (!ex.active) {
              ex.mat.map = explosion.frames[0];
              ex.mat.needsUpdate = true;
            }
          }
        }
      });
  }

  public setShowDirectionalHints(show: boolean): void {
    this.showDirectionalHints = show;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.trackedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.trackedMats.push(m);
    return m;
  }

  private buildTargetPool(): void {
    const melonGeo = this.trackGeo(createWatermelonLathe());
    const appleGeo = this.trackGeo(createAppleLathe());
    const orangeGeo = this.trackGeo(createOrangeLathe());
    const pineappleGeo = this.trackGeo(createPineappleLathe());
    const starGeo = this.trackGeo(createStarExtrudeGeometry());
    const curvedLeafGeo = this.trackGeo(createCurvedLeafGeometry());
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, 0.1, 0.01),
      new THREE.Vector3(0.09, 0.19, 0.03),
    ]);
    const stemGeo = this.trackGeo(new THREE.TubeGeometry(stemCurve, 8, 0.028, 7, false));
    const calyxGeo = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.03, 0.035, 5));
    const pineLeafGeo = this.trackGeo(new THREE.ConeGeometry(0.09, 0.48, 5));
    pineLeafGeo.translate(0, 0.22, 0);

    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.58, 0.71, 30));
    const arrowGeo = this.trackGeo(createBoldArrowGeometry());
    const bombWarnGeo = this.trackGeo(createCrossXGeometry());

    const melonMat = this.trackMat(
      createFruitSurfaceMaterial({
        map: this.textures.watermelonSkin,
        bumpMap: this.textures.watermelonSkinBump,
        bumpScale: 0.015,
        roughness: 0.24,
        shininess: 72,
      }),
    );
    const appleMat = this.trackMat(
      createFruitSurfaceMaterial({
        map: this.textures.appleSkin,
        bumpMap: this.textures.appleSkinBump,
        bumpScale: 0.008,
        roughness: 0.18,
        shininess: 92,
      }),
    );
    const orangeMat = this.trackMat(
      createFruitSurfaceMaterial({
        map: this.textures.orangeSkin,
        bumpMap: this.textures.orangeSkinBump,
        bumpScale: 0.03,
        roughness: 0.44,
        shininess: 46,
      }),
    );
    const pineappleMat = this.trackMat(
      createFruitSurfaceMaterial({
        map: this.textures.pineappleSkin,
        bumpMap: this.textures.pineappleSkinBump,
        bumpScale: 0.045,
        roughness: 0.48,
        shininess: 34,
      }),
    );
    const leafMat = this.trackMat(
      createFruitSurfaceMaterial({
        map: this.textures.leafTex,
        roughness: 0.42,
        shininess: 35,
      }),
    );
    leafMat.side = THREE.DoubleSide;
    const pineCrownMat = this.trackMat(
      createCartoonMaterial({ color: 0x15803d, roughness: 0.46 }),
    );
    const stemMat = this.trackMat(
      createCartoonMaterial({ color: 0x5c3a21, roughness: 0.78 }),
    );
    const starMat = this.trackMat(
      createCartoonMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.55,
        roughness: 0.18,
        metalness: 0.35,
      }),
    );

    for (let i = 0; i < TARGET_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;

      // 1. Watermelon
      const watermelon = new THREE.Group();
      watermelon.add(new THREE.Mesh(melonGeo, melonMat));
      const mStem = new THREE.Mesh(stemGeo, stemMat);
      mStem.position.set(0.6, 0.02, 0);
      mStem.rotation.z = -Math.PI / 2.2;
      watermelon.add(mStem);
      root.add(watermelon);

      // 2. Apple
      const apple = new THREE.Group();
      apple.add(new THREE.Mesh(appleGeo, appleMat));
      const aStem = new THREE.Mesh(stemGeo, stemMat);
      aStem.position.set(0, 0.32, 0);
      apple.add(aStem);
      const aLeaf = new THREE.Mesh(curvedLeafGeo, leafMat);
      aLeaf.position.set(0.03, 0.4, 0.02);
      aLeaf.rotation.set(0.5, 0.4, -0.55);
      apple.add(aLeaf);
      root.add(apple);

      // 3. Orange
      const orange = new THREE.Group();
      orange.add(new THREE.Mesh(orangeGeo, orangeMat));
      const oCalyx = new THREE.Mesh(calyxGeo, pineCrownMat);
      oCalyx.position.set(0, 0.41, 0);
      orange.add(oCalyx);
      const oLeaf = new THREE.Mesh(curvedLeafGeo, leafMat);
      oLeaf.position.set(0.03, 0.42, 0);
      oLeaf.rotation.set(0.55, 0.1, -0.7);
      orange.add(oLeaf);
      root.add(orange);

      // 4. Pineapple
      const pineapple = new THREE.Group();
      pineapple.add(new THREE.Mesh(pineappleGeo, pineappleMat));
      for (let tier = 0; tier < 2; tier++) {
        const count = tier === 0 ? 7 : 5;
        for (let k = 0; k < count; k++) {
          const ang = (k / count) * Math.PI * 2 + tier * 0.4;
          const lf = new THREE.Mesh(pineLeafGeo, pineCrownMat);
          lf.position.set(
            Math.cos(ang) * (tier === 0 ? 0.11 : 0.05),
            0.41 + tier * 0.04,
            Math.sin(ang) * (tier === 0 ? 0.11 : 0.05),
          );
          lf.rotation.z = -Math.cos(ang) * (tier === 0 ? 0.65 : 0.32);
          lf.rotation.x = Math.sin(ang) * (tier === 0 ? 0.65 : 0.32);
          pineapple.add(lf);
        }
      }
      root.add(pineapple);

      // 5. Golden Star
      const star = new THREE.Group();
      star.add(new THREE.Mesh(starGeo, starMat));
      root.add(star);

      // 6. Animated Lottie Bomb Sprite
      const bomb = new THREE.Group();
      const bombMat = this.trackMat(
        new THREE.SpriteMaterial({
          map: this.bombFrames[0],
          transparent: true,
          depthWrite: false,
        }),
      );
      const bombSprite = new THREE.Sprite(bombMat);
      bombSprite.scale.set(1.85, 1.85, 1);
      bomb.add(bombSprite);
      root.add(bomb);

      // Directional Cut Halo Ring + Arrow
      const arrowGroup = new THREE.Group();
      arrowGroup.position.set(0, 0, 0.68);

      const ringMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      arrowGroup.add(ringMesh);

      const arrowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.96,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
      arrowMesh.position.z = 0.02;
      arrowGroup.add(arrowMesh);

      const bombWarnMesh = new THREE.Mesh(bombWarnGeo, arrowMat);
      bombWarnMesh.position.z = 0.02;
      bombWarnMesh.visible = false;
      arrowGroup.add(bombWarnMesh);

      root.add(arrowGroup);
      this.scene.add(root);

      this.targetSlots.push({
        root,
        modelGroups: { watermelon, apple, orange, pineapple, star, bomb },
        bombSprite,
        bombMat,
        arrowGroup,
        arrowMesh,
        arrowMat,
        ringMesh,
        ringMat,
        bombWarnMesh,
      });
    }
  }

  private buildHalfPool(): void {
    const hemiGeo = this.trackGeo(
      new THREE.SphereGeometry(0.46, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2),
    );
    const discGeo = this.trackGeo(new THREE.CircleGeometry(0.455, 22));
    discGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < HALF_POOL_SIZE; i++) {
      const root = new THREE.Group();
      root.visible = false;

      const outerMat = this.trackMat(
        createFruitSurfaceMaterial({
          map: this.textures.watermelonSkin,
          roughness: 0.3,
          shininess: 65,
        }),
      );
      const innerMat = this.trackMat(
        createFruitSurfaceMaterial({
          map: this.textures.watermelonCut,
          roughness: 0.14,
          shininess: 95,
        }),
      );
      innerMat.side = THREE.DoubleSide;

      const outerMesh = new THREE.Mesh(hemiGeo, outerMat);
      const innerMesh = new THREE.Mesh(discGeo, innerMat);
      root.add(outerMesh, innerMesh);
      this.scene.add(root);

      this.halfSlots.push({
        active: false,
        root,
        outerMesh,
        outerMat,
        innerMesh,
        innerMat,
        vx: 0,
        vy: 0,
        vz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        life: 0,
      });
    }
  }

  private buildSplashPool(): void {
    const dropGeo = this.trackGeo(new THREE.SphereGeometry(0.085, 8, 6));
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe11d48,
          transparent: true,
          opacity: 0.92,
        }),
      );
      const mesh = new THREE.Mesh(dropGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.splashSlots.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.55,
      });
    }
  }

  private buildExplosionPool(): void {
    for (let i = 0; i < EXPLOSION_POOL_SIZE; i++) {
      const mat = this.trackMat(
        new THREE.SpriteMaterial({
          map: this.explosionFrames[0],
          transparent: true,
          opacity: 1,
          depthWrite: false,
        }),
      );
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.explosionSlots.push({
        active: false,
        sprite,
        mat,
        elapsed: 0,
        duration: 0.78,
        baseScale: 3.3,
      });
    }
  }

  private buildSabers(): void {
    const hiltGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.078, 0.42, 10));
    const guardGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.12, 0.08, 12));
    const coreGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.045, 1.38, 10));
    coreGeo.translate(0, 0.72, 0);
    const auraGeo = this.trackGeo(new THREE.CylinderGeometry(0.085, 0.105, 1.44, 10));
    auraGeo.translate(0, 0.72, 0);
    const trailGeo = this.trackGeo(new THREE.PlaneGeometry(0.24, 1.25));
    trailGeo.translate(0, 0.62, 0);

    const hiltMat = this.trackMat(
      createCartoonMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.6 }),
    );
    const guardMat = this.trackMat(
      createCartoonMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.5 }),
    );
    const coreMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    const saberColors = [0x0ea5e9, 0x2563eb, 0xef4444, 0xf97316];

    for (let i = 0; i < 4; i++) {
      const colorHex = saberColors[i];
      const root = new THREE.Group();
      root.visible = false;

      const hilt = new THREE.Mesh(hiltGeo, hiltMat);
      hilt.position.y = -0.18;
      const guard = new THREE.Mesh(guardGeo, guardMat);
      guard.position.y = 0.02;
      const core = new THREE.Mesh(coreGeo, coreMat);
      const bladeGlowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.78,
        }),
      );
      const aura = new THREE.Mesh(auraGeo, bladeGlowMat);

      root.add(hilt, guard, core, aura);
      this.scene.add(root);

      const trailMeshes: THREE.Mesh[] = [];
      const trailMats: THREE.MeshBasicMaterial[] = [];
      for (let t = 0; t < TRAIL_SEGMENTS; t++) {
        const tm = this.trackMat(
          new THREE.MeshBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        const mesh = new THREE.Mesh(trailGeo, tm);
        mesh.visible = false;
        this.scene.add(mesh);
        trailMeshes.push(mesh);
        trailMats.push(tm);
      }

      this.sabers.push({
        root,
        bladeGlowMat,
        trailMeshes,
        trailMats,
        history: [],
      });
    }
  }

  private buildPetals(): void {
    const petalGeo = this.trackGeo(new THREE.CircleGeometry(0.075, 5));
    const petalMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xf9a8d4, side: THREE.DoubleSide }),
    );
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(petalGeo, petalMat);
      const baseX = (Math.random() - 0.5) * 9.5;
      mesh.position.set(baseX, 0.5 + Math.random() * 4.2, -3.5 + Math.random() * 4.5);
      this.scene.add(mesh);
      this.petals.push({
        mesh,
        baseX,
        phase: Math.random() * Math.PI * 2,
        speed: 0.7 + Math.random() * 0.7,
        fallRate: 0.35 + Math.random() * 0.3,
      });
    }
  }

  private getHalfTextures(kind: FruitTargetKind): {
    skin: THREE.Texture;
    cut: THREE.Texture;
    scaleY: number;
  } {
    switch (kind) {
      case 'watermelon':
        return {
          skin: this.textures.watermelonSkin,
          cut: this.textures.watermelonCut,
          scaleY: 1.15,
        };
      case 'apple':
        return {
          skin: this.textures.appleSkin,
          cut: this.textures.appleCut,
          scaleY: 0.96,
        };
      case 'orange':
        return {
          skin: this.textures.orangeSkin,
          cut: this.textures.orangeCut,
          scaleY: 0.92,
        };
      case 'pineapple':
      case 'star':
      default:
        return {
          skin: this.textures.pineappleSkin,
          cut: this.textures.pineappleCut,
          scaleY: 1.05,
        };
    }
  }

  public spawnBombExplosion(x: number, y: number, z: number): void {
    let chosen: ExplosionSlot | null = null;
    for (const ex of this.explosionSlots) {
      if (!ex.active) {
        chosen = ex;
        break;
      }
    }
    if (!chosen) {
      chosen = this.explosionSlots[0];
    }
    if (!chosen) return;

    const frameDur =
      this.explosionFrames.length > 0 ? this.explosionFrames.length / Math.max(12, this.explosionFps) : 0.68;

    chosen.active = true;
    chosen.elapsed = 0;
    chosen.duration = frameDur + 0.14;
    chosen.baseScale = 3.25;
    chosen.mat.opacity = 1;
    chosen.mat.map = this.explosionFrames[0];
    chosen.mat.needsUpdate = true;
    chosen.sprite.position.set(x, y, Math.min(2.35, z + 0.35));
    chosen.sprite.scale.set(chosen.baseScale, chosen.baseScale, 1);
    chosen.sprite.visible = true;
  }

  public spawnSliceBurst(
    kind: FruitTargetKind,
    x: number,
    y: number,
    z: number,
    slashVx: number,
    slashVy: number,
  ): void {
    const juiceHex = JUICE_COLORS[kind];

    if (kind === 'bomb') {
      this.spawnBombExplosion(x, y, z);
    } else if (kind !== 'star') {
      const len = Math.hypot(slashVx, slashVy) || 1;
      const nx = -slashVy / len;
      const ny = slashVx / len;
      const texPair = this.getHalfTextures(kind);

      let spawned = 0;
      for (let i = 0; i < this.halfSlots.length && spawned < 2; i++) {
        const h = this.halfSlots[i];
        if (h.active) continue;
        const side = spawned === 0 ? 1 : -1;
        h.active = true;
        h.life = 0.9;

        h.outerMat.map = texPair.skin;
        h.outerMat.needsUpdate = true;
        h.innerMat.map = texPair.cut;
        h.innerMat.needsUpdate = true;

        h.root.position.set(x + nx * side * 0.14, y + ny * side * 0.14, z);
        h.root.rotation.set(
          side === 1 ? 0.35 : Math.PI - 0.35,
          Math.random() * Math.PI,
          Math.atan2(slashVy, slashVx),
        );
        const baseScale = kind === 'watermelon' ? 1.14 : 0.98;
        h.root.scale.set(baseScale, baseScale * texPair.scaleY, baseScale);
        h.root.visible = true;
        h.vx = nx * side * 2.6 + slashVx * 0.16;
        h.vy = ny * side * 2.1 + 2.2;
        h.vz = 1.4;
        h.vrx = side * 4.8;
        h.vry = 3.5;
        h.vrz = side * 4.2;
        spawned++;
      }
    }

    let dropsSpawned = 0;
    const needed = kind === 'bomb' ? 16 : kind === 'star' ? 12 : 9;
    for (let i = 0; i < this.splashSlots.length && dropsSpawned < needed; i++) {
      const s = this.splashSlots[i];
      if (s.active) continue;
      s.active = true;
      s.life = kind === 'bomb' ? 0.65 : 0.55;
      s.maxLife = s.life;
      s.mat.color.setHex(
        kind === 'bomb' ? (dropsSpawned % 2 === 0 ? 0xfacc15 : 0xf97316) : juiceHex,
      );
      s.mat.opacity = 0.95;
      s.mesh.position.set(x, y, z);
      s.mesh.scale.setScalar(kind === 'bomb' ? 1.35 + Math.random() * 0.65 : 0.8 + Math.random() * 0.65);
      s.mesh.visible = true;
      const ang = Math.random() * Math.PI * 2;
      const spd = (kind === 'bomb' ? 2.8 : 2.0) + Math.random() * 3.8;
      s.vx = Math.cos(ang) * spd + slashVx * 0.12;
      s.vy = Math.sin(ang) * spd + 1.8;
      s.vz = (Math.random() - 0.3) * 2.5;
      dropsSpawned++;
    }
  }

  public resize(): void {
    const w = Math.max(240, this.container.clientWidth);
    const h = Math.max(180, this.container.clientHeight);
    const sized = computeCappedRenderSize(
      w,
      h,
      this.cfg.maxInternalWidth,
      this.cfg.maxInternalHeight,
    );
    this.renderer.setSize(sized.width, sized.height, false);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? 64 : aspect < 1.35 ? 54 : 48;
    this.camera.updateProjectionMatrix();
  }

  public stepAndRender(
    dt: number,
    elapsedSec: number,
    frameMs: number,
    targets: SaberTargetVisual[],
    saberStates: [SaberInputState, SaberInputState, SaberInputState, SaberInputState],
  ): void {
    if (this.disposed) return;
    this.scaler.recordFrame(frameMs);

    for (let i = 0; i < this.targetSlots.length; i++) {
      const slot = this.targetSlots[i];
      const data = targets[i];
      if (!data || !data.active) {
        slot.root.visible = false;
        continue;
      }

      slot.root.visible = true;
      slot.root.position.set(data.x, data.y, data.z);
      slot.root.scale.setScalar(data.scale);

      const kinds: FruitTargetKind[] = [
        'watermelon',
        'apple',
        'orange',
        'pineapple',
        'star',
        'bomb',
      ];
      for (const k of kinds) {
        const g = slot.modelGroups[k];
        if (k === data.kind) {
          g.visible = true;
          if (k === 'bomb') {
            g.rotation.set(0, 0, 0);
          } else {
            g.rotation.set(data.rotX, data.rotY, data.rotZ);
          }
        } else {
          g.visible = false;
        }
      }

      if (data.kind === 'bomb' && this.bombFrames.length > 0) {
        const bombIdx =
          Math.floor(elapsedSec * this.bombFps + i * 3) % this.bombFrames.length;
        const nextTex = this.bombFrames[bombIdx];
        if (slot.bombMat.map !== nextTex) {
          slot.bombMat.map = nextTex;
        }
        slot.bombMat.rotation = Math.sin(elapsedSec * 5 + i) * 0.1;
      }

      if (!this.showDirectionalHints || data.kind === 'bomb') {
        slot.arrowGroup.visible = false;
      } else {
        slot.arrowGroup.visible = true;
        const pulse = 1 + data.highlight * 0.16 + Math.sin(elapsedSec * 7 + i) * 0.04;
        slot.arrowGroup.scale.setScalar(pulse);
        if (data.direction === 'any') {
          slot.ringMat.color.setHex(0xfacc15);
          slot.arrowMat.color.setHex(0xffffff);
          slot.arrowMesh.visible = false;
          slot.bombWarnMesh.visible = true;
          slot.bombWarnMesh.rotation.z = elapsedSec * 3.5;
        } else {
          const isHoriz = data.direction === 'left' || data.direction === 'right';
          slot.ringMat.color.setHex(isHoriz ? 0x38bdf8 : 0xfacc15);
          slot.arrowMat.color.setHex(0xffffff);
          slot.arrowMesh.visible = true;
          slot.bombWarnMesh.visible = false;
          slot.arrowMesh.rotation.z = directionToAngleZ(data.direction);
        }
      }
    }

    for (let i = 0; i < this.sabers.length; i++) {
      const rig = this.sabers[i];
      const st = saberStates[i];
      if (!st || !st.active) {
        rig.root.visible = false;
        rig.history.length = 0;
        for (const tm of rig.trailMeshes) tm.visible = false;
        continue;
      }

      rig.root.visible = true;
      rig.root.position.set(st.x, st.y, 1.88);

      const speed = Math.hypot(st.vx, st.vy);
      const leanZ = THREE.MathUtils.clamp(-st.vx * 0.16 + (i % 2 === 0 ? 0.25 : -0.25), -1.25, 1.25);
      const leanX = THREE.MathUtils.clamp(0.45 + st.vy * 0.08, -0.5, 1.15);
      rig.root.rotation.set(-leanX, 0, leanZ);
      rig.bladeGlowMat.opacity = THREE.MathUtils.clamp(0.72 + st.slashFlash * 0.28, 0.7, 1);

      const tipX = st.x - Math.sin(leanZ) * 1.15;
      const tipY = st.y + Math.cos(leanZ) * Math.cos(leanX) * 1.15;
      rig.history.unshift({ x: tipX, y: tipY, z: 1.5 });
      if (rig.history.length > TRAIL_SEGMENTS) {
        rig.history.length = TRAIL_SEGMENTS;
      }

      const showTrail = speed > 1.2 || st.slashFlash > 0.1;
      for (let t = 0; t < TRAIL_SEGMENTS; t++) {
        const mesh = rig.trailMeshes[t];
        const mat = rig.trailMats[t];
        const hPt = rig.history[t];
        if (!showTrail || !hPt) {
          mesh.visible = false;
          continue;
        }
        mesh.visible = true;
        mesh.position.set(hPt.x, hPt.y - 0.55, hPt.z - t * 0.06);
        mesh.rotation.set(-leanX * 0.7, 0, leanZ);
        const fade = (1 - t / TRAIL_SEGMENTS) * THREE.MathUtils.clamp(speed / 7 + st.slashFlash, 0.15, 0.7);
        mat.opacity = fade;
        mesh.scale.set(0.6 + (1 - t / TRAIL_SEGMENTS) * 0.9, 0.85, 1);
      }
    }

    for (const h of this.halfSlots) {
      if (!h.active) continue;
      h.life -= dt;
      if (h.life <= 0) {
        h.active = false;
        h.root.visible = false;
        continue;
      }
      h.vy -= 9.5 * dt;
      h.root.position.x += h.vx * dt;
      h.root.position.y += h.vy * dt;
      h.root.position.z += h.vz * dt;
      h.root.rotation.x += h.vrx * dt;
      h.root.rotation.y += h.vry * dt;
      h.root.rotation.z += h.vrz * dt;
      if (h.life < 0.25) {
        h.root.scale.setScalar(Math.max(0.05, h.life * 4));
      }
    }

    for (const s of this.splashSlots) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vy -= 8.5 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mat.opacity = (s.life / s.maxLife) * 0.95;
    }

    for (const ex of this.explosionSlots) {
      if (!ex.active) continue;
      ex.elapsed += dt;
      if (ex.elapsed >= ex.duration) {
        ex.active = false;
        ex.sprite.visible = false;
        continue;
      }
      const totalFrames = this.explosionFrames.length;
      if (totalFrames > 0) {
        const frameIdx = Math.min(
          totalFrames - 1,
          Math.floor(ex.elapsed * this.explosionFps),
        );
        const nextTex = this.explosionFrames[frameIdx];
        if (ex.mat.map !== nextTex) {
          ex.mat.map = nextTex;
        }
      }
      const tailRemain = ex.duration - ex.elapsed;
      if (tailRemain < 0.16) {
        const fade = Math.max(0, tailRemain / 0.16);
        ex.mat.opacity = fade;
        const sc = ex.baseScale * (0.9 + fade * 0.15);
        ex.sprite.scale.set(sc, sc, 1);
      } else {
        ex.mat.opacity = 1;
        const pop = ex.baseScale * Math.min(1.08, 0.85 + ex.elapsed * 0.65);
        ex.sprite.scale.set(pop, pop, 1);
      }
    }

    for (const p of this.petals) {
      p.mesh.position.y -= p.fallRate * dt;
      p.mesh.position.x = p.baseX + Math.sin(elapsedSec * p.speed + p.phase) * 0.55;
      p.mesh.rotation.x = elapsedSec * 1.6 + p.phase;
      p.mesh.rotation.z = elapsedSec * 1.2;
      if (p.mesh.position.y < 0.15) {
        p.mesh.position.y = 4.9;
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  public needsFenceSync(): boolean {
    return this.isSoftwareGl;
  }

  public waitFenceAndSchedule(cb: () => void): number {
    const glCtx = this.renderer.getContext();
    if (
      typeof WebGL2RenderingContext !== 'undefined' &&
      glCtx instanceof WebGL2RenderingContext
    ) {
      const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) {
        glCtx.flush();
        const poll = () => {
          if (this.disposed) {
            glCtx.deleteSync(sync);
            return;
          }
          const status = glCtx.clientWaitSync(sync, 0, 0);
          if (status === glCtx.TIMEOUT_EXPIRED) {
            window.setTimeout(poll, 16);
            return;
          }
          glCtx.deleteSync(sync);
          cb();
        };
        return window.setTimeout(poll, 16);
      }
    }
    return window.setTimeout(cb, 80);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of this.trackedGeos) g.dispose();
    for (const m of this.trackedMats) m.dispose();
    for (const t of this.trackedTex) t.dispose();
    this.envTarget?.dispose();
    this.pmremGenerator?.dispose();
    this.renderer.dispose();
    try {
      this.renderer.forceContextLoss();
    } catch {
      // Ignore if already lost
    }
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
