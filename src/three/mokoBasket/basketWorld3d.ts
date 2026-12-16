import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  AdaptiveResolutionScaler,
  type CartoonMaterial,
  computeCappedRenderSize,
  createCartoonMaterial,
  createSafeWebGLRenderer,
  freezeStaticHierarchy,
  getMaxTextureAnisotropy,
  getThreeRenderConfig,
  isToonInkQuality,
  type ThreeRenderConfig,
} from '../../utils/tvPerformance';

const _tmpDir = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _crowdDummy = new THREE.Object3D();
const _handsDummy = new THREE.Object3D();
const _burstColor = new THREE.Color();

export const BASKET_RIM_Y = 2.88;
export const BASKET_RIM_Z = -7.85;
export const BASKET_RIM_RADIUS = 0.62;
export const BASKET_BACKBOARD_Z = -8.62;
export const BASKET_BACKBOARD_CENTER_Y = 3.38;
export const BASKET_GLOVE_PLANE_Z = 2.6;

export interface BasketGloveState {
  x: number;
  y: number;
  flash: number;
  recoil: number;
  tiltZ: number;
  holding: boolean;
}

export interface BasketBallVisual {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  isGolden: boolean;
  heldBy: string | null;
  spinX: number;
  spinY: number;
}

export interface AimArcVisual {
  visible: boolean;
  startX: number;
  startY: number;
  startZ: number;
  vx: number;
  vy: number;
  vz: number;
  colorHex: number;
}

interface BallRig {
  group: THREE.Group;
  sphere: THREE.Mesh;
  trailMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  isGolden: boolean;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  rotSpeed: number;
  life: number;
  maxLife: number;
}

function makeCourtWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm golden hardwood planks
    ctx.fillStyle = '#E69F4E';
    ctx.fillRect(0, 0, 1024, 1024);

    const plankCols = 16;
    const plankW = 1024 / plankCols;
    for (let c = 0; c < plankCols; c++) {
      let y = -((c * 73) % 160);
      let row = 0;
      while (y < 1024) {
        const h = 150 + ((c * 31 + row * 59) % 90);
        const shade = ((c * 17 + row * 23) % 7) - 3;
        const r = Math.min(255, Math.max(180, 228 + shade * 4));
        const g = Math.min(255, Math.max(130, 156 + shade * 4));
        const b = Math.min(255, Math.max(60, 78 + shade * 3));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(c * plankW + 1, y + 1, plankW - 2, h - 2);

        ctx.fillStyle = 'rgba(120, 62, 14, 0.08)';
        ctx.fillRect(c * plankW + 6 + ((row * 13) % 18), y + 4, 2, h - 8);
        ctx.fillStyle = 'rgba(255, 232, 185, 0.14)';
        ctx.fillRect(c * plankW + 24, y + 8, 2, h - 16);

        y += h;
        row++;
      }
    }

    // Court painted key + crisp white & blue markings
    ctx.fillStyle = 'rgba(0, 85, 255, 0.88)';
    ctx.fillRect(312, 80, 400, 480);

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 14;
    ctx.strokeRect(312, 80, 400, 480);

    // Three-point arc around basket
    ctx.beginPath();
    ctx.arc(512, 160, 420, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#FACC15';
    ctx.stroke();

    // Free-throw circle
    ctx.beginPath();
    ctx.arc(512, 560, 140, 0, Math.PI * 2);
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // Center court Moko badge stripe at bottom
    ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
    ctx.beginPath();
    ctx.arc(512, 990, 180, Math.PI, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBasketballTexture(isGolden: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    if (isGolden) {
      grad.addColorStop(0, '#FEF08A');
      grad.addColorStop(0.5, '#FACC15');
      grad.addColorStop(1, '#D97706');
    } else {
      grad.addColorStop(0, '#FB923C');
      grad.addColorStop(0.5, '#EA580C');
      grad.addColorStop(1, '#C2410C');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle leather pebble grain
    ctx.fillStyle = isGolden ? 'rgba(146, 64, 14, 0.14)' : 'rgba(67, 20, 7, 0.18)';
    for (let i = 0; i < 1600; i++) {
      const px = (i * 197 + (i % 13) * 29) % 512;
      const py = (i * 131 + (i % 17) * 19) % 256;
      ctx.fillRect(px, py, 2, 2);
    }

    // Classic basketball ribs & seams
    ctx.strokeStyle = isGolden ? '#78350F' : '#1E1B18';
    ctx.lineWidth = 8;

    // Equator horizontal & vertical cross seams
    ctx.beginPath();
    ctx.moveTo(0, 128);
    ctx.lineTo(512, 128);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.moveTo(384, 0);
    ctx.lineTo(384, 256);
    ctx.stroke();

    // Side curved basketball channels
    ctx.beginPath();
    ctx.ellipse(256, 128, 92, 114, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 128, 84, 110, 0, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(512, 128, 84, 110, 0, Math.PI / 2, (3 * Math.PI) / 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMokoAdBoardTexture(variant: 'moko' | 'basket'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    if (variant === 'moko') {
      grad.addColorStop(0, '#FF4B33');
      grad.addColorStop(1, '#DC2626');
    } else {
      grad.addColorStop(0, '#1D6BFF');
      grad.addColorStop(1, '#0044CC');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);

    ctx.fillStyle = '#FACC15';
    ctx.fillRect(0, 0, 512, 12);
    ctx.fillRect(0, 116, 512, 12);

    ctx.font = '900 62px Outfit, Fredoka, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(variant === 'moko' ? 'MOKO ARENA' : 'MOKO BASKET', 256, 66);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.48)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHoopNetTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 6;
    const cols = 8;
    const rows = 6;
    for (let r = 0; r < rows; r++) {
      const y0 = (r / rows) * 256;
      const y1 = ((r + 1) / rows) * 256;
      for (let c = 0; c < cols; c++) {
        const x0 = (c / cols) * 256;
        const xMid = ((c + 0.5) / cols) * 256;
        const x1 = ((c + 1) / cols) * 256;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(xMid, (y0 + y1) * 0.5);
        ctx.lineTo(x1, y0);
        ctx.moveTo(xMid, (y0 + y1) * 0.5);
        ctx.lineTo(x0, y1);
        ctx.moveTo(xMid, (y0 + y1) * 0.5);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function createBasketGloveModel(
  side: 'left' | 'right',
  primaryColorHex: number,
): {
  group: THREE.Group;
  fingersPivot: THREE.Group;
  materials: CartoonMaterial[];
  shellMat: CartoonMaterial;
  trimMat: CartoonMaterial;
} {
  const group = new THREE.Group();
  const materials: CartoonMaterial[] = [];

  const shellMat = createCartoonMaterial({
    color: primaryColorHex,
    roughness: 0.25,
    metalness: 0.08,
    transparent: true,
    opacity: 0.74,
    depthWrite: false,
  });
  const whitePalmMat = createCartoonMaterial({
    color: 0xffffff,
    roughness: 0.35,
    metalness: 0.04,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
  });
  const trimMat = createCartoonMaterial({
    color: 0xfacc15,
    roughness: 0.22,
    metalness: 0.18,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  const darkGripMat = createCartoonMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.05,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  materials.push(shellMat, whitePalmMat, trimMat, darkGripMat);

  // Palm / mitt body
  const palmGeo = new THREE.BoxGeometry(0.56, 0.56, 0.15);
  const palm = new THREE.Mesh(palmGeo, whitePalmMat);
  palm.renderOrder = 10;
  group.add(palm);

  // Colored backhand plate
  const armorGeo = new THREE.BoxGeometry(0.49, 0.45, 0.09);
  const armor = new THREE.Mesh(armorGeo, shellMat);
  armor.position.set(0, 0.02, -0.055);
  armor.renderOrder = 11;
  group.add(armor);

  // Gold accent stripe
  const stripeGeo = new THREE.BoxGeometry(0.52, 0.065, 0.17);
  const stripe = new THREE.Mesh(stripeGeo, trimMat);
  stripe.position.set(0, -0.2, 0);
  stripe.renderOrder = 12;
  group.add(stripe);

  // Wrist cuff + dark strap
  const cuffGeo = new THREE.CylinderGeometry(0.22, 0.25, 0.24, 14);
  const cuff = new THREE.Mesh(cuffGeo, whitePalmMat);
  cuff.position.set(0, -0.4, 0);
  cuff.renderOrder = 10;
  group.add(cuff);

  const strapGeo = new THREE.BoxGeometry(0.48, 0.09, 0.24);
  const strap = new THREE.Mesh(strapGeo, darkGripMat);
  strap.position.set(0, -0.39, 0);
  strap.renderOrder = 11;
  group.add(strap);

  // Fingers pivot (curls gently when holding a basketball)
  const fingersPivot = new THREE.Group();
  fingersPivot.position.set(0, 0.25, 0);
  group.add(fingersPivot);

  const fingerX = [-0.20, -0.068, 0.068, 0.20];
  const fingerH = [0.32, 0.40, 0.38, 0.30];
  const fingerGeo = new THREE.CapsuleGeometry(0.062, 0.20, 6, 10);
  fingerX.forEach((fx, i) => {
    const f = new THREE.Mesh(fingerGeo, i % 2 === 0 ? whitePalmMat : shellMat);
    f.scale.set(1, fingerH[i] / 0.34, 0.82);
    f.position.set(fx, 0.16 + (fingerH[i] - 0.30) * 0.35, 0.01);
    f.rotation.z = -fx * 0.28;
    f.renderOrder = 11;
    fingersPivot.add(f);
  });

  // Opposable Thumb
  const thumbSign = side === 'left' ? 1 : -1;
  const thumbGeo = new THREE.CapsuleGeometry(0.068, 0.20, 6, 10);
  const thumb = new THREE.Mesh(thumbGeo, shellMat);
  thumb.position.set(thumbSign * 0.35, 0.02, 0.04);
  thumb.rotation.z = -thumbSign * 0.65;
  thumb.renderOrder = 11;
  group.add(thumb);

  return { group, fingersPivot, materials, shellMat, trimMat };
}

function buildMokoSpectatorBodyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.SphereGeometry(0.46, 12, 10);
  core.scale(1.04, 1.0, 0.88);
  parts.push(core);

  const spikeAngles: Array<[number, number, number, number]> = [
    [0, 0.56, 0, 0],
    [-0.36, 0.46, 0, 0.58],
    [0.36, 0.46, 0, -0.58],
    [-0.50, 0.14, 0, 1.25],
    [0.50, 0.14, 0, -1.25],
    [-0.42, -0.22, 0, 1.85],
    [0.42, -0.22, 0, -1.85],
  ];
  for (const [sx, sy, sz, rotZ] of spikeAngles) {
    const spike = new THREE.ConeGeometry(0.16, 0.34, 7);
    spike.rotateZ(rotZ);
    spike.translate(sx, sy, sz);
    parts.push(spike);
  }

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.SphereGeometry(0.48, 10, 8);
}

function buildMokoSpectatorEyesGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.13, 10, 8);
    eye.scale(0.88, 1.12, 0.55);
    eye.translate(side * 0.15, 0.07, 0.39);
    parts.push(eye);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.SphereGeometry(0.12, 8, 6);
}

function buildMokoSpectatorFaceDarkGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const pupil = new THREE.SphereGeometry(0.076, 8, 8);
    pupil.scale(0.95, 1.05, 0.55);
    pupil.translate(side * 0.14, 0.07, 0.445);
    parts.push(pupil);
  }
  const mouth = new THREE.SphereGeometry(0.105, 8, 8);
  mouth.scale(1.15, 0.85, 0.45);
  mouth.translate(0, -0.14, 0.41);
  parts.push(mouth);

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.SphereGeometry(0.08, 6, 6);
}

function buildMokoSpectatorHandsGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const hand = new THREE.SphereGeometry(0.13, 8, 8);
    hand.scale(0.95, 1.15, 0.8);
    hand.translate(side * 0.55, 0.24, 0.16);
    parts.push(hand);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged ?? new THREE.SphereGeometry(0.12, 6, 6);
}

export class BasketWorld3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private renderCfg: ThreeRenderConfig;
  private scaler: AdaptiveResolutionScaler;
  private shadowsEnabled: boolean;

  private courtTex: THREE.CanvasTexture;
  private adMokoTex: THREE.CanvasTexture;
  private adBasketTex: THREE.CanvasTexture;
  private ballTex: THREE.CanvasTexture;
  private goldBallTex: THREE.CanvasTexture;
  private shadowTex: THREE.CanvasTexture;
  private netTex: THREE.CanvasTexture;

  private ballGeo = new THREE.SphereGeometry(0.36, 24, 18);
  private trailGeo = new THREE.ConeGeometry(0.30, 2.4, 12, 1, true);
  private readyRingGeo = new THREE.TorusGeometry(0.46, 0.04, 8, 24);
  private shadowGeo = new THREE.PlaneGeometry(1.05, 1.05);
  private particleGeo = new THREE.OctahedronGeometry(0.13, 0);
  private aimDotGeo = new THREE.SphereGeometry(0.085, 10, 8);

  private ballMat: CartoonMaterial;
  private goldBallMat: CartoonMaterial;
  private shadowMat: THREE.MeshBasicMaterial;
  private trailNormalMat: THREE.MeshBasicMaterial;
  private trailGoldMat: THREE.MeshBasicMaterial;
  private readyRingMat: THREE.MeshBasicMaterial;
  private readyRingGoldMat: THREE.MeshBasicMaterial;

  private ballRigs = new Map<number, BallRig>();
  private freeBallRigs: BallRig[] = [];
  private particles: BurstParticle[] = [];
  private p1AimDots: THREE.Mesh[] = [];
  private p2AimDots: THREE.Mesh[] = [];
  private p1AimMat: THREE.MeshBasicMaterial;
  private p2AimMat: THREE.MeshBasicMaterial;

  private hoopGroup = new THREE.Group();
  private netMesh!: THREE.Mesh;
  private hoopFlashMat!: CartoonMaterial;
  private backboardFlashMat!: CartoonMaterial;
  private netSwish = 0;
  private hoopFlash = 0;

  private leftGlove: ReturnType<typeof createBasketGloveModel>;
  private rightGlove: ReturnType<typeof createBasketGloveModel>;
  private p2LeftGlove: ReturnType<typeof createBasketGloveModel>;
  private p2RightGlove: ReturnType<typeof createBasketGloveModel>;
  private isTwoPlayers: boolean;

  private crowdBodyInst: THREE.InstancedMesh | null = null;
  private crowdEyesInst: THREE.InstancedMesh | null = null;
  private crowdDarkInst: THREE.InstancedMesh | null = null;
  private crowdHandsInst: THREE.InstancedMesh | null = null;
  private crowdBasePositions: Array<{
    x: number;
    y: number;
    z: number;
    rotY: number;
    scale: number;
    phase: number;
    waveOffset: number;
  }> = [];
  private crowdCheer = 0;
  private lastCrowdUpdateMs = -1;
  private cameraShake = 0;

  private trackedGeos: THREE.BufferGeometry[] = [];
  private trackedMats: THREE.Material[] = [];
  private disposed = false;
  private onContextLost?: (ev: Event) => void;

  constructor(
    container: HTMLElement,
    playerCount: 1 | 2,
    onWebglLost?: () => void,
  ) {
    this.container = container;
    this.renderCfg = getThreeRenderConfig();
    this.shadowsEnabled = this.renderCfg.shadows;
    this.isTwoPlayers = playerCount === 2;

    const renderer = createSafeWebGLRenderer({
      antialias: this.renderCfg.antialias,
      alpha: false,
      powerPreference: this.renderCfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = this.renderCfg.useACES
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = this.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(this.renderCfg.pixelRatio);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.onContextLost = (ev: Event) => {
      ev.preventDefault();
      onWebglLost?.();
    };
    renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2563eb);
    this.scene.fog = new THREE.Fog(0x38bdf8, 22, 58);

    this.camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 120);
    this.camera.position.set(0, 1.95, 6.2);
    this.camera.lookAt(0, 2.35, -8.0);

    if (this.renderCfg.useEnvMap) {
      try {
        this.pmremGen = new THREE.PMREMGenerator(renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGen.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
      } catch {
        // Continue safely without env map
      }
    }

    this.scaler = new AdaptiveResolutionScaler(
      renderer,
      this.renderCfg.pixelRatio,
      this.renderCfg.isSoftwareGl || this.renderCfg.isTv ? 0.6 : 0.75,
    );

    const maxAniso = getMaxTextureAnisotropy(renderer);
    this.courtTex = makeCourtWoodTexture();
    this.courtTex.anisotropy = maxAniso;
    this.adMokoTex = makeMokoAdBoardTexture('moko');
    this.adMokoTex.anisotropy = maxAniso;
    this.adBasketTex = makeMokoAdBoardTexture('basket');
    this.adBasketTex.anisotropy = maxAniso;
    this.ballTex = makeBasketballTexture(false);
    this.ballTex.anisotropy = maxAniso;
    this.goldBallTex = makeBasketballTexture(true);
    this.goldBallTex.anisotropy = maxAniso;
    this.shadowTex = makeSoftShadowTexture();
    this.netTex = makeHoopNetTexture();

    this.ballMat = createCartoonMaterial({
      map: this.ballTex,
      roughness: 0.42,
      metalness: 0.04,
    });
    this.goldBallMat = createCartoonMaterial({
      map: this.goldBallTex,
      roughness: 0.25,
      metalness: 0.35,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.22,
    });
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    });
    this.trailNormalMat = new THREE.MeshBasicMaterial({
      color: 0xfb923c,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.trailGoldMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.readyRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.readyRingGoldMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.trailGeo.rotateX(Math.PI / 2);
    this.readyRingGeo.rotateX(Math.PI / 2);
    this.shadowGeo.rotateX(-Math.PI / 2);

    // Pre-allocate burst particles
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rotSpeed: 0,
        life: 0,
        maxLife: 0.6,
      });
    }

    // Pre-allocate parabolic aim dots (P1 Blue, P2 Red)
    this.p1AimMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.p2AimMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    for (let i = 0; i < 10; i++) {
      const d1 = new THREE.Mesh(this.aimDotGeo, this.p1AimMat);
      d1.visible = false;
      this.scene.add(d1);
      this.p1AimDots.push(d1);

      const d2 = new THREE.Mesh(this.aimDotGeo, this.p2AimMat);
      d2.visible = false;
      this.scene.add(d2);
      this.p2AimDots.push(d2);
    }

    this.setupLighting();
    this.buildCourtArena();
    this.buildBasketballHoop();

    // Foreground semi-transparent Moko Gloves
    this.leftGlove = createBasketGloveModel('left', 0x1166ff);
    this.rightGlove = createBasketGloveModel('right', 0x1166ff);
    this.p2LeftGlove = createBasketGloveModel('left', 0xf03a17);
    this.p2RightGlove = createBasketGloveModel('right', 0xf03a17);

    if (this.isTwoPlayers) {
      this.leftGlove.group.position.set(-2.15, 1.35, BASKET_GLOVE_PLANE_Z);
      this.rightGlove.group.position.set(-0.75, 1.35, BASKET_GLOVE_PLANE_Z);
    } else {
      this.leftGlove.group.position.set(-1.1, 1.35, BASKET_GLOVE_PLANE_Z);
      this.rightGlove.group.position.set(1.1, 1.35, BASKET_GLOVE_PLANE_Z);
    }
    this.p2LeftGlove.group.position.set(0.75, 1.35, BASKET_GLOVE_PLANE_Z - 0.05);
    this.p2RightGlove.group.position.set(2.15, 1.35, BASKET_GLOVE_PLANE_Z - 0.05);
    this.p2LeftGlove.group.visible = this.isTwoPlayers;
    this.p2RightGlove.group.visible = this.isTwoPlayers;

    this.scene.add(
      this.leftGlove.group,
      this.rightGlove.group,
      this.p2LeftGlove.group,
      this.p2RightGlove.group,
    );

    this.resize();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.trackedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.trackedMats.push(m);
    return m;
  }

  private setupLighting(): void {
    const isTvLow = this.renderCfg.tier === 'tv-low';
    const hemi = new THREE.HemisphereLight(
      0xe0f2fe,
      0x9a3412,
      (this.renderCfg.useEnvMap ? 1.25 : 1.55) + (isTvLow ? 0.16 : 0),
    );
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, this.renderCfg.useEnvMap ? 1.85 : 2.15);
    sun.position.set(9, 20, 12);
    if (this.shadowsEnabled) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -12;
      sun.shadow.camera.right = 12;
      sun.shadow.camera.top = 12;
      sun.shadow.camera.bottom = -12;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.02;
    }
    this.scene.add(sun);

    if (!isTvLow) {
      const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.72);
      rimLight.position.set(-12, 8, -14);
      this.scene.add(rimLight);
    }
  }

  private buildCourtArena(): void {
    // Surrounding arena apron
    const apronGeo = this.trackGeo(new THREE.PlaneGeometry(54, 48));
    apronGeo.rotateX(-Math.PI / 2);
    const apronMat = this.trackMat(
      createCartoonMaterial({ color: 0x0f2d6b, roughness: 0.78 }),
    );
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.set(0, -0.02, -6);
    apron.receiveShadow = this.shadowsEnabled;
    freezeStaticHierarchy(apron);
    this.scene.add(apron);

    // Hardwood Basketball Court
    const courtGeo = this.trackGeo(new THREE.PlaneGeometry(16.5, 19.5));
    courtGeo.rotateX(-Math.PI / 2);
    const courtMat = this.trackMat(
      createCartoonMaterial({
        map: this.courtTex,
        roughness: 0.34,
        metalness: 0.06,
      }),
    );
    const court = new THREE.Mesh(courtGeo, courtMat);
    court.position.set(0, 0.0, -2.5);
    court.receiveShadow = this.shadowsEnabled;
    freezeStaticHierarchy(court);
    this.scene.add(court);

    // Court side border frame (bright yellow-gold)
    const borderMat = this.trackMat(
      createCartoonMaterial({ color: 0xfacc15, roughness: 0.35 }),
    );
    const sideBorderGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.08, 19.8));
    [-8.35, 8.35].forEach((bx) => {
      const sb = new THREE.Mesh(sideBorderGeo, borderMat);
      sb.position.set(bx, 0.04, -2.5);
      freezeStaticHierarchy(sb);
      this.scene.add(sb);
    });
    const endBorderGeo = this.trackGeo(new THREE.BoxGeometry(16.9, 0.08, 0.24));
    const endBorder = new THREE.Mesh(endBorderGeo, borderMat);
    endBorder.position.set(0, 0.04, -12.3);
    freezeStaticHierarchy(endBorder);
    this.scene.add(endBorder);

    // Perimeter LED Moko Ad Boards
    const mokoAdMat = this.trackMat(
      createCartoonMaterial({ map: this.adMokoTex, roughness: 0.4 }),
    );
    const basketAdMat = this.trackMat(
      createCartoonMaterial({ map: this.adBasketTex, roughness: 0.4 }),
    );
    const boardGeo = this.trackGeo(new THREE.BoxGeometry(5.6, 1.15, 0.25));
    for (let i = -1; i <= 1; i++) {
      const b = new THREE.Mesh(boardGeo, i % 2 === 0 ? basketAdMat : mokoAdMat);
      b.position.set(i * 5.8, 0.58, -13.2);
      freezeStaticHierarchy(b);
      this.scene.add(b);
    }

    // Tiered bleachers behind the baseline & on sides
    const tierMat1 = this.trackMat(createCartoonMaterial({ color: 0x0055ff, roughness: 0.6 }));
    const tierMat2 = this.trackMat(createCartoonMaterial({ color: 0xfacc15, roughness: 0.6 }));
    const tierMat3 = this.trackMat(createCartoonMaterial({ color: 0xef4444, roughness: 0.6 }));
    const backTierGeo = this.trackGeo(new THREE.BoxGeometry(24, 0.9, 2.2));
    [
      { y: 0.45, z: -15.4, mat: tierMat1 },
      { y: 1.35, z: -17.4, mat: tierMat2 },
      { y: 2.25, z: -19.4, mat: tierMat3 },
    ].forEach((t) => {
      const step = new THREE.Mesh(backTierGeo, t.mat);
      step.position.set(0, t.y, t.z);
      freezeStaticHierarchy(step);
      this.scene.add(step);
    });

    // Side arena walls with bright blue/yellow bands
    const sideTierGeo = this.trackGeo(new THREE.BoxGeometry(2.2, 1.4, 22));
    [-11.8, 11.8].forEach((sx) => {
      const st = new THREE.Mesh(sideTierGeo, sx < 0 ? tierMat1 : tierMat3);
      st.position.set(sx, 0.7, -5.5);
      freezeStaticHierarchy(st);
      this.scene.add(st);
    });

    // Arena overhead stadium light trusses
    const poleMat = this.trackMat(
      createCartoonMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.4 }),
    );
    const lampMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfef9c3 }),
    );
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 11, 10));
    const lampGeo = this.trackGeo(new THREE.BoxGeometry(2.4, 0.75, 0.45));
    [-11.5, 11.5].forEach((px) => {
      const p = new THREE.Mesh(poleGeo, poleMat);
      p.position.set(px, 5.5, -14.5);
      const head = new THREE.Mesh(lampGeo, lampMat);
      head.position.set(px * 0.92, 10.6, -13.8);
      head.lookAt(0, 1.5, -3);
      freezeStaticHierarchy(p);
      freezeStaticHierarchy(head);
      this.scene.add(p, head);
    });

    // Instanced animated Moko spectators in back bleachers
    const crowdColors = [
      0x1166ff,
      0xf03a17,
      0xfacc15,
      0xec4899,
      0x22c55e,
      0xf97316,
      0x38bdf8,
      0xffffff,
    ];
    const MAX_CROWD = 96;
    const crowdBodyGeo = this.trackGeo(buildMokoSpectatorBodyGeo());
    const crowdEyesGeo = this.trackGeo(buildMokoSpectatorEyesGeo());
    const crowdDarkGeo = this.trackGeo(buildMokoSpectatorFaceDarkGeo());
    const crowdHandsGeo = this.trackGeo(buildMokoSpectatorHandsGeo());

    const crowdBodyMat = this.trackMat(
      createCartoonMaterial({ roughness: 0.42, metalness: 0.04 }),
    );
    const crowdEyeWhiteMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.25 }),
    );
    const crowdFaceDarkMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x0f172a }),
    );
    const crowdHandsMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.35 }),
    );

    this.crowdBodyInst = new THREE.InstancedMesh(crowdBodyGeo, crowdBodyMat, MAX_CROWD);
    this.crowdEyesInst = new THREE.InstancedMesh(crowdEyesGeo, crowdEyeWhiteMat, MAX_CROWD);
    this.crowdDarkInst = new THREE.InstancedMesh(crowdDarkGeo, crowdFaceDarkMat, MAX_CROWD);
    this.crowdHandsInst = new THREE.InstancedMesh(crowdHandsGeo, crowdHandsMat, MAX_CROWD);

    const colorObj = new THREE.Color();
    const rows = [
      { y: 1.48, z: -15.3, count: 24, span: 20.5, scale: 1.05 },
      { y: 2.38, z: -17.3, count: 26, span: 21.5, scale: 1.12 },
      { y: 3.28, z: -19.3, count: 28, span: 22.5, scale: 1.18 },
    ];
    let idx = 0;
    for (const r of rows) {
      for (let j = 0; j < r.count && idx < MAX_CROWD; j++) {
        const u = r.count === 1 ? 0.5 : j / (r.count - 1);
        const x = (u - 0.5) * r.span + (((idx * 17) % 5) - 2) * 0.08;
        const rotY = Math.atan2(-x, 6.2 - r.z);
        const phase = ((idx * 53) % 628) / 100;

        this.crowdBasePositions.push({
          x,
          y: r.y,
          z: r.z,
          rotY,
          scale: r.scale,
          phase,
          waveOffset: u * Math.PI * 2.4,
        });

        _crowdDummy.position.set(x, r.y, r.z);
        _crowdDummy.rotation.set(0, rotY, 0);
        _crowdDummy.scale.setScalar(r.scale);
        _crowdDummy.updateMatrix();
        this.crowdBodyInst.setMatrixAt(idx, _crowdDummy.matrix);
        this.crowdEyesInst.setMatrixAt(idx, _crowdDummy.matrix);
        this.crowdDarkInst.setMatrixAt(idx, _crowdDummy.matrix);
        this.crowdHandsInst.setMatrixAt(idx, _crowdDummy.matrix);

        colorObj.setHex(crowdColors[idx % crowdColors.length]);
        this.crowdBodyInst.setColorAt(idx, colorObj);
        idx++;
      }
    }
    this.crowdBodyInst.count = idx;
    this.crowdEyesInst.count = idx;
    this.crowdDarkInst.count = idx;
    this.crowdHandsInst.count = idx;
    this.crowdBodyInst.instanceMatrix.needsUpdate = true;
    this.crowdEyesInst.instanceMatrix.needsUpdate = true;
    this.crowdDarkInst.instanceMatrix.needsUpdate = true;
    this.crowdHandsInst.instanceMatrix.needsUpdate = true;
    if (this.crowdBodyInst.instanceColor) this.crowdBodyInst.instanceColor.needsUpdate = true;

    this.scene.add(
      this.crowdBodyInst,
      this.crowdEyesInst,
      this.crowdDarkInst,
      this.crowdHandsInst,
    );
  }

  private buildBasketballHoop(): void {
    const stanchionMat = this.trackMat(
      createCartoonMaterial({ color: 0x0044cc, roughness: 0.35, metalness: 0.25 }),
    );
    const padMat = this.trackMat(
      createCartoonMaterial({ color: 0x1166ff, roughness: 0.6 }),
    );
    const whiteFrameMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.1 }),
    );
    this.hoopFlashMat = this.trackMat(
      createCartoonMaterial({
        color: 0xff5a1f,
        roughness: 0.28,
        metalness: 0.35,
        emissive: 0xfacc15,
        emissiveIntensity: 0,
      }),
    ) as CartoonMaterial;
    this.backboardFlashMat = this.trackMat(
      createCartoonMaterial({
        color: 0xffffff,
        roughness: 0.2,
        emissive: 0x22c55e,
        emissiveIntensity: 0,
      }),
    ) as CartoonMaterial;

    // Base & vertical stanchion behind backboard
    const basePad = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.4, 0.95, 1.8)),
      padMat,
    );
    basePad.position.set(0, 0.475, -10.5);
    basePad.castShadow = this.shadowsEnabled;

    const mainPole = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.16, 0.20, 4.15, 14)),
      stanchionMat,
    );
    mainPole.position.set(0, 2.08, -10.35);
    mainPole.castShadow = this.shadowsEnabled;

    // Boom arm reaching forward to backboard
    const boomArm = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.28, 0.26, 1.85)),
      stanchionMat,
    );
    boomArm.position.set(0, 3.65, -9.5);
    boomArm.rotation.x = 0.18;

    // Tempered Glass Backboard
    const glassMat = this.trackMat(
      isToonInkQuality()
        ? new THREE.MeshLambertMaterial({
            color: 0xe0f2fe,
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0xe0f2fe,
            transparent: true,
            opacity: 0.42,
            roughness: 0.08,
            metalness: 0.05,
            reflectivity: 0.85,
            depthWrite: false,
          }),
    );
    const glass = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.4, 2.25, 0.08)),
      glassMat,
    );
    glass.position.set(0, BASKET_BACKBOARD_CENTER_Y, BASKET_BACKBOARD_Z);
    glass.renderOrder = 2;

    // White backboard outer frame (4 strips)
    const hBarGeo = this.trackGeo(new THREE.BoxGeometry(3.52, 0.12, 0.12));
    const vBarGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 2.36, 0.12));
    const topBar = new THREE.Mesh(hBarGeo, this.backboardFlashMat);
    topBar.position.set(0, BASKET_BACKBOARD_CENTER_Y + 1.12, BASKET_BACKBOARD_Z);
    const botBar = new THREE.Mesh(hBarGeo, padMat);
    botBar.position.set(0, BASKET_BACKBOARD_CENTER_Y - 1.12, BASKET_BACKBOARD_Z);
    const leftBar = new THREE.Mesh(vBarGeo, this.backboardFlashMat);
    leftBar.position.set(-1.70, BASKET_BACKBOARD_CENTER_Y, BASKET_BACKBOARD_Z);
    const rightBar = new THREE.Mesh(vBarGeo, this.backboardFlashMat);
    rightBar.position.set(1.70, BASKET_BACKBOARD_CENTER_Y, BASKET_BACKBOARD_Z);

    // Inner shooter's square (bright orange-white target box)
    const sqHGeo = this.trackGeo(new THREE.BoxGeometry(1.18, 0.07, 0.09));
    const sqVGeo = this.trackGeo(new THREE.BoxGeometry(0.07, 0.92, 0.09));
    const sqTop = new THREE.Mesh(sqHGeo, this.hoopFlashMat);
    sqTop.position.set(0, BASKET_RIM_Y + 0.96, BASKET_BACKBOARD_Z + 0.03);
    const sqBot = new THREE.Mesh(sqHGeo, this.hoopFlashMat);
    sqBot.position.set(0, BASKET_RIM_Y + 0.08, BASKET_BACKBOARD_Z + 0.03);
    const sqL = new THREE.Mesh(sqVGeo, this.hoopFlashMat);
    sqL.position.set(-0.56, BASKET_RIM_Y + 0.52, BASKET_BACKBOARD_Z + 0.03);
    const sqR = new THREE.Mesh(sqVGeo, this.hoopFlashMat);
    sqR.position.set(0.56, BASKET_RIM_Y + 0.52, BASKET_BACKBOARD_Z + 0.03);

    // Rim Neck Bracket connecting backboard to rim
    const bracket = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.28, 0.14, 0.24)),
      this.hoopFlashMat,
    );
    bracket.position.set(0, BASKET_RIM_Y - 0.02, BASKET_BACKBOARD_Z + 0.14);

    // Pro Orange Rim Torus
    const rimGeo = this.trackGeo(new THREE.TorusGeometry(BASKET_RIM_RADIUS, 0.052, 12, 30));
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, this.hoopFlashMat);
    rim.position.set(0, BASKET_RIM_Y, BASKET_RIM_Z);
    rim.castShadow = this.shadowsEnabled;

    // Tapered 3D Net below the rim
    const netGeo = this.trackGeo(
      new THREE.CylinderGeometry(BASKET_RIM_RADIUS * 0.94, BASKET_RIM_RADIUS * 0.58, 0.88, 16, 4, true),
    );
    const netMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.netTex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.netMesh = new THREE.Mesh(netGeo, netMat);
    this.netMesh.position.set(0, BASKET_RIM_Y - 0.45, BASKET_RIM_Z);
    this.netMesh.renderOrder = 4;

    // Top shot-clock LED crown badge
    const crownBox = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.95, 0.32, 0.2)),
      whiteFrameMat,
    );
    crownBox.position.set(0, BASKET_BACKBOARD_CENTER_Y + 1.38, BASKET_BACKBOARD_Z);

    this.hoopGroup.add(
      basePad,
      mainPole,
      boomArm,
      glass,
      topBar,
      botBar,
      leftBar,
      rightBar,
      sqTop,
      sqBot,
      sqL,
      sqR,
      bracket,
      rim,
      this.netMesh,
      crownBox,
    );
    this.scene.add(this.hoopGroup);
  }

  public setPlayerColors(playerCount: 1 | 2): void {
    if (this.disposed) return;
    this.isTwoPlayers = playerCount === 2;
    this.p2LeftGlove.group.visible = this.isTwoPlayers;
    this.p2RightGlove.group.visible = this.isTwoPlayers;
  }

  public spawnSwishBurst(x: number, y: number, z: number, colorHex: string): void {
    if (this.disposed) return;
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < 18; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.62 + Math.random() * 0.25;
      _burstColor.set(spawned % 2 === 0 ? colorHex : '#FACC15');
      p.mat.color.copy(_burstColor);
      p.mat.opacity = 1;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      const angle = (Math.PI * 2 * spawned) / 18 + Math.random() * 0.3;
      const spd = 2.1 + Math.random() * 2.8;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd + 2.1;
      p.vz = (Math.random() - 0.5) * 2.4;
      p.rotSpeed = (Math.random() - 0.5) * 10;
      spawned++;
    }
    this.netSwish = 1.0;
    this.hoopFlash = 1.0;
    this.crowdCheer = 1.0;
    this.cameraShake = 0.06;
  }

  public triggerRimClank(): void {
    if (this.disposed) return;
    this.netSwish = 0.25;
    this.cameraShake = 0.03;
  }

  private getOrCreateBallRig(ball: BasketBallVisual): BallRig {
    const existing = this.ballRigs.get(ball.id);
    if (existing) {
      if (existing.isGolden !== ball.isGolden) {
        existing.isGolden = ball.isGolden;
        existing.sphere.material = ball.isGolden ? this.goldBallMat : this.ballMat;
        existing.trailMesh.material = ball.isGolden ? this.trailGoldMat : this.trailNormalMat;
        existing.ringMesh.material = ball.isGolden ? this.readyRingGoldMat : this.readyRingMat;
      }
      return existing;
    }

    const recycled = this.freeBallRigs.pop();
    if (recycled) {
      recycled.isGolden = ball.isGolden;
      recycled.sphere.material = ball.isGolden ? this.goldBallMat : this.ballMat;
      recycled.trailMesh.material = ball.isGolden ? this.trailGoldMat : this.trailNormalMat;
      recycled.ringMesh.material = ball.isGolden ? this.readyRingGoldMat : this.readyRingMat;
      recycled.group.visible = true;
      recycled.shadowMesh.visible = true;
      this.ballRigs.set(ball.id, recycled);
      return recycled;
    }

    const group = new THREE.Group();
    const sphere = new THREE.Mesh(
      this.ballGeo,
      ball.isGolden ? this.goldBallMat : this.ballMat,
    );
    sphere.castShadow = this.shadowsEnabled;
    group.add(sphere);

    const trailMesh = new THREE.Mesh(
      this.trailGeo,
      ball.isGolden ? this.trailGoldMat : this.trailNormalMat,
    );
    trailMesh.position.set(0, 0, -1.2);
    group.add(trailMesh);

    const ringMesh = new THREE.Mesh(
      this.readyRingGeo,
      ball.isGolden ? this.readyRingGoldMat : this.readyRingMat,
    );
    ringMesh.position.set(0, -0.34, 0);
    group.add(ringMesh);

    const shadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.scene.add(group, shadowMesh);

    const rig: BallRig = {
      group,
      sphere,
      trailMesh,
      ringMesh,
      shadowMesh,
      isGolden: ball.isGolden,
    };
    this.ballRigs.set(ball.id, rig);
    return rig;
  }

  public resize(): void {
    if (this.disposed) return;
    const rawW = Math.max(1, this.container.clientWidth);
    const rawH = Math.max(1, this.container.clientHeight);
    const { width, height } = computeCappedRenderSize(
      rawW,
      rawH,
      this.renderCfg.maxInternalWidth,
      this.renderCfg.maxInternalHeight,
    );
    this.camera.aspect = rawW / rawH;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  public render(params: {
    balls: BasketBallVisual[];
    leftGlove: BasketGloveState;
    rightGlove: BasketGloveState;
    p2LeftGlove?: BasketGloveState;
    p2RightGlove?: BasketGloveState;
    p1Aim?: AimArcVisual | null;
    p2Aim?: AimArcVisual | null;
    hoopX: number;
    gravity: number;
    nowMs: number;
    dtSec: number;
  }): void {
    if (this.disposed) return;
    const {
      balls,
      leftGlove,
      rightGlove,
      p2LeftGlove,
      p2RightGlove,
      p1Aim,
      p2Aim,
      hoopX,
      gravity,
      nowMs,
      dtSec,
    } = params;
    this.scaler.recordFrame(dtSec * 1000);

    // 1. Update Hoop Position & Swish Net Physics
    this.hoopGroup.position.x = hoopX;

    if (this.netSwish > 0) {
      this.netSwish = Math.max(0, this.netSwish - dtSec * 1.45);
      const sw = this.netSwish;
      const wobble = Math.sin(nowMs * 0.024) * 0.22 * sw;
      this.netMesh.scale.set(1 + sw * 0.16, 1 + sw * 0.12, 1 + sw * 0.16);
      this.netMesh.rotation.z = wobble;
      this.netMesh.rotation.x = Math.cos(nowMs * 0.02) * 0.14 * sw;
    } else {
      this.netMesh.scale.set(1, 1, 1);
      this.netMesh.rotation.z = THREE.MathUtils.damp(this.netMesh.rotation.z, 0, 12, dtSec);
      this.netMesh.rotation.x = THREE.MathUtils.damp(this.netMesh.rotation.x, 0, 12, dtSec);
    }

    if (this.hoopFlash > 0) {
      this.hoopFlash = Math.max(0, this.hoopFlash - dtSec * 2.1);
      this.hoopFlashMat.emissiveIntensity = this.hoopFlash * 0.9;
      this.backboardFlashMat.emissiveIntensity = this.hoopFlash * 0.85;
    } else {
      this.hoopFlashMat.emissiveIntensity = 0;
      this.backboardFlashMat.emissiveIntensity = 0;
    }

    // 2. Crowd cheer wave
    if (this.crowdCheer > 0) {
      this.crowdCheer = Math.max(0, this.crowdCheer - dtSec * 0.72);
    }
    const crowdStepMs =
      this.renderCfg.tier === 'tv-low' ? (this.crowdCheer > 0.05 ? 33 : 45) : 0;
    if (
      this.crowdBodyInst &&
      this.crowdEyesInst &&
      this.crowdDarkInst &&
      this.crowdHandsInst &&
      (crowdStepMs === 0 || this.lastCrowdUpdateMs < 0 || nowMs - this.lastCrowdUpdateMs >= crowdStepMs)
    ) {
      this.lastCrowdUpdateMs = nowMs;
      const cheerBoost = this.crowdCheer;
      for (let i = 0; i < this.crowdBasePositions.length; i++) {
        const bp = this.crowdBasePositions[i];
        const waveHop =
          cheerBoost > 0.01
            ? Math.max(0, Math.sin(nowMs * 0.011 - bp.waveOffset)) * 0.36 * cheerBoost
            : 0;
        const hop = Math.abs(Math.sin(nowMs * 0.0046 + bp.phase)) * (0.18 + cheerBoost * 0.16) + waveHop;
        const swayZ = Math.sin(nowMs * 0.0032 + bp.phase) * (0.07 + cheerBoost * 0.06);
        _crowdDummy.position.set(bp.x, bp.y + hop, bp.z);
        _crowdDummy.rotation.set(0, bp.rotY, swayZ);
        _crowdDummy.scale.setScalar(bp.scale);
        _crowdDummy.updateMatrix();
        this.crowdBodyInst.setMatrixAt(i, _crowdDummy.matrix);
        this.crowdEyesInst.setMatrixAt(i, _crowdDummy.matrix);
        this.crowdDarkInst.setMatrixAt(i, _crowdDummy.matrix);

        const handWave = Math.sin(nowMs * (0.009 + cheerBoost * 0.007) + bp.phase * 1.4) * (0.11 + cheerBoost * 0.12);
        _handsDummy.position.set(bp.x, bp.y + hop + handWave, bp.z);
        _handsDummy.rotation.set(0, bp.rotY, swayZ * 1.4);
        _handsDummy.scale.setScalar(bp.scale);
        _handsDummy.updateMatrix();
        this.crowdHandsInst.setMatrixAt(i, _handsDummy.matrix);
      }
      this.crowdBodyInst.instanceMatrix.needsUpdate = true;
      this.crowdEyesInst.instanceMatrix.needsUpdate = true;
      this.crowdDarkInst.instanceMatrix.needsUpdate = true;
      this.crowdHandsInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Smoothly update Gloves
    const updateGloveRig = (
      rig: ReturnType<typeof createBasketGloveModel>,
      target: BasketGloveState,
      baseZ: number,
    ) => {
      rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, target.x, 18, dtSec);
      rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, target.y, 18, dtSec);
      rig.group.position.z = THREE.MathUtils.damp(
        rig.group.position.z,
        baseZ - target.recoil * 0.35 + (target.holding ? 0.12 : 0),
        18,
        dtSec,
      );
      rig.group.rotation.z = THREE.MathUtils.damp(rig.group.rotation.z, target.tiltZ, 14, dtSec);
      rig.group.rotation.x = THREE.MathUtils.damp(
        rig.group.rotation.x,
        (target.holding ? -0.22 : 0.14) - target.recoil * 0.42,
        14,
        dtSec,
      );
      rig.fingersPivot.rotation.x = THREE.MathUtils.damp(
        rig.fingersPivot.rotation.x,
        target.holding ? -0.58 : 0.04,
        16,
        dtSec,
      );
      const scale = (target.holding ? 1.07 : 1.0) + target.flash * 0.14;
      rig.group.scale.setScalar(scale);
      rig.shellMat.emissive.setHex(target.flash > 0.05 || target.holding ? 0xfacc15 : 0x000000);
      rig.shellMat.emissiveIntensity = Math.max(target.flash * 0.7, target.holding ? 0.25 : 0);
    };

    updateGloveRig(this.leftGlove, leftGlove, BASKET_GLOVE_PLANE_Z);
    updateGloveRig(this.rightGlove, rightGlove, BASKET_GLOVE_PLANE_Z);
    if (this.isTwoPlayers && p2LeftGlove && p2RightGlove) {
      this.p2LeftGlove.group.visible = true;
      this.p2RightGlove.group.visible = true;
      updateGloveRig(this.p2LeftGlove, p2LeftGlove, BASKET_GLOVE_PLANE_Z - 0.05);
      updateGloveRig(this.p2RightGlove, p2RightGlove, BASKET_GLOVE_PLANE_Z - 0.05);
    } else {
      this.p2LeftGlove.group.visible = false;
      this.p2RightGlove.group.visible = false;
    }

    // 4. Update Basketballs & Aim Arc Dots
    for (const [id, rig] of this.ballRigs.entries()) {
      let alive = false;
      for (let i = 0; i < balls.length; i++) {
        if (balls[i].id === id) {
          alive = true;
          break;
        }
      }
      if (!alive) {
        rig.group.visible = false;
        rig.shadowMesh.visible = false;
        this.ballRigs.delete(id);
        this.freeBallRigs.push(rig);
      }
    }

    for (const b of balls) {
      const rig = this.getOrCreateBallRig(b);
      rig.group.position.set(b.x, b.y, b.z);
      rig.sphere.rotation.x += b.spinX * dtSec;
      rig.sphere.rotation.y += b.spinY * dtSec;

      const isReadyWaiting = b.heldBy === null && Math.hypot(b.vx, b.vy, b.vz) < 0.25 && b.z > 0;
      if (isReadyWaiting) {
        rig.ringMesh.visible = true;
        const pulse = 1 + Math.sin(nowMs * 0.008 + b.id) * 0.12;
        rig.ringMesh.scale.setScalar(pulse);
        rig.trailMesh.visible = false;
      } else {
        rig.ringMesh.visible = false;
        const velLen = Math.hypot(b.vx, b.vy, b.vz);
        if (velLen > 1.2 && b.heldBy === null) {
          _tmpDir.set(-b.vx, -b.vy, -b.vz).normalize();
          rig.trailMesh.position.copy(_tmpDir).multiplyScalar(1.05);
          _tmpTarget.copy(rig.group.position).add(_tmpDir);
          rig.trailMesh.lookAt(_tmpTarget);
          rig.trailMesh.visible = true;
        } else {
          rig.trailMesh.visible = false;
        }
      }

      rig.shadowMesh.position.set(b.x, 0.025, b.z);
      const shadowScale = Math.max(0.28, 1.1 - b.y * 0.16);
      rig.shadowMesh.scale.setScalar(shadowScale);
    }

    const updateAimDots = (dots: THREE.Mesh[], aim: AimArcVisual | null | undefined) => {
      if (!aim || !aim.visible) {
        for (let i = 0; i < dots.length; i++) dots[i].visible = false;
        return;
      }
      for (let i = 0; i < dots.length; i++) {
        const t = (i + 1) * 0.085;
        const px = aim.startX + aim.vx * t;
        const py = aim.startY + aim.vy * t + 0.5 * gravity * t * t;
        const pz = aim.startZ + aim.vz * t;
        if (py < 0.2 || pz < BASKET_BACKBOARD_Z - 0.5) {
          dots[i].visible = false;
          continue;
        }
        dots[i].position.set(px, py, pz);
        dots[i].scale.setScalar(1.15 - i * 0.065);
        dots[i].visible = true;
      }
    };
    updateAimDots(this.p1AimDots, p1Aim);
    updateAimDots(this.p2AimDots, p2Aim);

    // 5. Update Burst Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const t = p.life / p.maxLife;
      p.vy -= 8.0 * dtSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y += p.vy * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      p.mesh.rotation.x += p.rotSpeed * dtSec;
      p.mesh.rotation.y += p.rotSpeed * dtSec;
      p.mesh.scale.setScalar(1 - t * 0.65);
      p.mat.opacity = 1 - t;
    }

    // 6. Subtle camera shake on swish/clank
    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dtSec * 0.35);
      this.camera.position.x = (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y = 1.95 + (Math.random() - 0.5) * this.cameraShake;
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0, 12, dtSec);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 1.95, 12, dtSec);
    }

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.onContextLost) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    }

    for (const rig of this.ballRigs.values()) {
      this.scene.remove(rig.group, rig.shadowMesh);
    }
    this.ballRigs.clear();
    for (const rig of this.freeBallRigs) {
      this.scene.remove(rig.group, rig.shadowMesh);
    }
    this.freeBallRigs = [];

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles = [];

    for (const d of this.p1AimDots) this.scene.remove(d);
    for (const d of this.p2AimDots) this.scene.remove(d);
    this.p1AimDots = [];
    this.p2AimDots = [];

    this.courtTex.dispose();
    this.adMokoTex.dispose();
    this.adBasketTex.dispose();
    this.ballTex.dispose();
    this.goldBallTex.dispose();
    this.shadowTex.dispose();
    this.netTex.dispose();
    this.ballGeo.dispose();
    this.trailGeo.dispose();
    this.readyRingGeo.dispose();
    this.shadowGeo.dispose();
    this.particleGeo.dispose();
    this.aimDotGeo.dispose();
    this.ballMat.dispose();
    this.goldBallMat.dispose();
    this.shadowMat.dispose();
    this.trailNormalMat.dispose();
    this.trailGoldMat.dispose();
    this.readyRingMat.dispose();
    this.readyRingGoldMat.dispose();
    this.p1AimMat.dispose();
    this.p2AimMat.dispose();

    this.trackedGeos.forEach((g) => g.dispose());
    this.trackedMats.forEach((m) => m.dispose());
    this.trackedGeos = [];
    this.trackedMats = [];

    this.leftGlove.materials.forEach((m) => m.dispose());
    this.rightGlove.materials.forEach((m) => m.dispose());
    this.p2LeftGlove.materials.forEach((m) => m.dispose());
    this.p2RightGlove.materials.forEach((m) => m.dispose());

    this.envRT?.dispose();
    this.pmremGen?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
