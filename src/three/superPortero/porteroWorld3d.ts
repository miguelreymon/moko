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
  type ThreeRenderConfig,
} from '../../utils/tvPerformance';
import { MokoStrikersController } from './strikerCharacters';

const _tmpDir = new THREE.Vector3();
const _tmpTarget = new THREE.Vector3();
const _crowdDummy = new THREE.Object3D();
const _handsDummy = new THREE.Object3D();
const _burstColor = new THREE.Color();

export type PorteroWorldMode = 'full-3d' | 'image-backdrop';

const BASE_CAMERA_FOV = 58;
const STADIUM_IMAGE_ASPECT = 1672 / 941;

export interface GloveTargetState {
  x: number; // world X (-3.0 .. +3.0)
  y: number; // world Y (0.45 .. 3.0)
  flash: number; // 0..1
  recoil: number; // 0..1
  tiltZ: number;
}

export interface BallVisualState {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  isGolden: boolean;
  spinX: number;
  spinY: number;
}

interface BallRig {
  group: THREE.Group;
  sphere: THREE.Mesh;
  trailMesh: THREE.Mesh;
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

function makeGrassPitchTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Sunny Moko lime-emerald mowed stadium stripes matching reference image
    const stripes = 8;
    const sh = canvas.height / stripes;
    for (let i = 0; i < stripes; i++) {
      const grad = ctx.createLinearGradient(0, i * sh, 0, (i + 1) * sh);
      if (i % 2 === 0) {
        grad.addColorStop(0, '#8BE52B');
        grad.addColorStop(0.5, '#7AD922');
        grad.addColorStop(1, '#6ECB1C');
      } else {
        grad.addColorStop(0, '#5BBF16');
        grad.addColorStop(0.5, '#50B312');
        grad.addColorStop(1, '#47A610');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, i * sh, canvas.width, sh);
    }

    // Crisp sunny grass blade micro-details for lush turf richness
    for (let i = 0; i < 4200; i++) {
      const gx = (i * 173 + (i % 19) * 31) % canvas.width;
      const gy = (i * 257 + (i % 13) * 47) % canvas.height;
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(220, 255, 130, 0.16)'
          : i % 3 === 1
            ? 'rgba(20, 100, 12, 0.13)'
            : 'rgba(163, 230, 53, 0.14)';
      ctx.fillRect(gx, gy, 2, 7 + (i % 5));
    }

    // Soft mowed edge highlights between strips
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = 'rgba(255, 255, 210, 0.08)';
      ctx.fillRect(0, i * sh, canvas.width, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 5);
  return tex;
}

function makeMokoAdBoardTexture(variant: 'moko' | 'crown'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (variant === 'moko') {
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#FF4B33');
      grad.addColorStop(1, '#DC2626');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 128);

      // Top yellow stripe
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(0, 0, 512, 12);

      // Crown above O
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.moveTo(205, 32);
      ctx.lineTo(198, 12);
      ctx.lineTo(214, 22);
      ctx.lineTo(226, 8);
      ctx.lineTo(238, 22);
      ctx.lineTo(254, 12);
      ctx.lineTo(247, 32);
      ctx.closePath();
      ctx.fill();

      // MOKO text
      ctx.font = '900 72px Outfit, Fredoka, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText('MOKO', 256, 78);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#1D6BFF');
      grad.addColorStop(1, '#0044CC');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 128);

      ctx.fillStyle = '#FACC15';
      ctx.fillRect(0, 0, 512, 12);

      // Big Golden Moko Crown
      ctx.fillStyle = '#FACC15';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(196, 98);
      ctx.lineTo(182, 38);
      ctx.lineTo(222, 66);
      ctx.lineTo(256, 26);
      ctx.lineTo(290, 66);
      ctx.lineTo(330, 38);
      ctx.lineTo(316, 98);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoccerBallTexture(isGolden: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isGolden ? '#FDE047' : '#FFFFFF';
    ctx.fillRect(0, 0, 512, 256);

    const drawPentagon = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
        const px = cx + Math.cos(a) * r;
        const py = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    // Subtle seam lines
    ctx.strokeStyle = isGolden ? '#B45309' : '#CBD5E1';
    ctx.lineWidth = 3;
    for (let gx = 0; gx <= 512; gx += 64) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, 256);
      ctx.stroke();
    }
    for (let gy = 0; gy <= 256; gy += 64) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(512, gy);
      ctx.stroke();
    }

    ctx.fillStyle = isGolden ? '#92400E' : '#0F172A';
    const cols = 6;
    const rows = 3;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = ((c + (r % 2) * 0.5) / cols) * 512;
        const cy = ((r + 0.5) / rows) * 256;
        drawPentagon(cx, cy, 24);
      }
    }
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
    grad.addColorStop(0, 'rgba(6, 78, 59, 0.55)');
    grad.addColorStop(1, 'rgba(6, 78, 59, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGoalkeeperGloveModel(
  side: 'left' | 'right',
  primaryColorHex: number,
): {
  group: THREE.Group;
  materials: CartoonMaterial[];
  shellMat: CartoonMaterial;
  trimMat: CartoonMaterial;
} {
  const group = new THREE.Group();
  const materials: CartoonMaterial[] = [];

  // Semi-transparent glossy materials so incoming 3D balls remain visible through the glove!
  const shellMat = createCartoonMaterial({
    color: primaryColorHex,
    roughness: 0.25,
    metalness: 0.08,
    transparent: true,
    opacity: 0.72,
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

  // Palm / main mitt body
  const palmGeo = new THREE.BoxGeometry(0.62, 0.62, 0.16);
  const palm = new THREE.Mesh(palmGeo, whitePalmMat);
  palm.renderOrder = 10;
  group.add(palm);

  // Colored backhand armor plate
  const armorGeo = new THREE.BoxGeometry(0.54, 0.50, 0.10);
  const armor = new THREE.Mesh(armorGeo, shellMat);
  armor.position.set(0, 0.02, -0.06);
  armor.renderOrder = 11;
  group.add(armor);

  // Gold accent V-stripe on back/front rim
  const stripeGeo = new THREE.BoxGeometry(0.58, 0.07, 0.18);
  const stripe = new THREE.Mesh(stripeGeo, trimMat);
  stripe.position.set(0, -0.22, 0);
  stripe.renderOrder = 12;
  group.add(stripe);

  // Wrist cuff + strap
  const cuffGeo = new THREE.CylinderGeometry(0.24, 0.27, 0.26, 14);
  const cuff = new THREE.Mesh(cuffGeo, whitePalmMat);
  cuff.position.set(0, -0.44, 0);
  cuff.renderOrder = 10;
  group.add(cuff);

  const strapGeo = new THREE.BoxGeometry(0.52, 0.10, 0.26);
  const strap = new THREE.Mesh(strapGeo, darkGripMat);
  strap.position.set(0, -0.43, 0);
  strap.renderOrder = 11;
  group.add(strap);

  // 4 sculpted padded goalkeeper fingers
  const fingerX = [-0.22, -0.075, 0.075, 0.22];
  const fingerH = [0.34, 0.42, 0.40, 0.32];
  const fingerGeo = new THREE.CapsuleGeometry(0.068, 0.22, 6, 10);
  fingerX.forEach((fx, i) => {
    const f = new THREE.Mesh(fingerGeo, i % 2 === 0 ? whitePalmMat : shellMat);
    f.scale.set(1, fingerH[i] / 0.36, 0.82);
    f.position.set(fx, 0.42 + (fingerH[i] - 0.32) * 0.35, 0.01);
    f.rotation.z = -fx * 0.28;
    f.renderOrder = 11;
    group.add(f);
  });

  // Opposable Thumb (inner side depending on left/right glove)
  const thumbSign = side === 'left' ? 1 : -1;
  const thumbGeo = new THREE.CapsuleGeometry(0.075, 0.22, 6, 10);
  const thumb = new THREE.Mesh(thumbGeo, shellMat);
  thumb.position.set(thumbSign * 0.38, 0.02, 0.04);
  thumb.rotation.z = -thumbSign * 0.65;
  thumb.renderOrder = 11;
  group.add(thumb);

  return { group, materials, shellMat, trimMat };
}

function buildMokoSpectatorBodyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const core = new THREE.SphereGeometry(0.46, 12, 10);
  core.scale(1.04, 1.0, 0.88);
  parts.push(core);

  // Iconic Moko crown spikes around the head!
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

export class PorteroWorld3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private renderCfg: ThreeRenderConfig;
  private scaler: AdaptiveResolutionScaler;
  private shadowsEnabled: boolean;
  private worldMode: PorteroWorldMode;

  private grassTex: THREE.CanvasTexture | null = null;
  private adMokoTex: THREE.CanvasTexture | null = null;
  private adCrownTex: THREE.CanvasTexture | null = null;
  private ballTex: THREE.CanvasTexture;
  private goldBallTex: THREE.CanvasTexture;
  private shadowTex: THREE.CanvasTexture;

  private ballGeo = new THREE.SphereGeometry(0.42, 24, 18);
  private trailGeo = new THREE.ConeGeometry(0.36, 3.2, 12, 1, true);
  private shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
  private particleGeo = new THREE.OctahedronGeometry(0.14, 0);

  private ballMat: CartoonMaterial;
  private goldBallMat: CartoonMaterial;
  private shadowMat: THREE.MeshBasicMaterial;
  private trailNormalMat: THREE.MeshBasicMaterial;
  private trailGoldMat: THREE.MeshBasicMaterial;
  private ballRigs = new Map<number, BallRig>();
  private freeBallRigs: BallRig[] = [];
  private particles: BurstParticle[] = [];

  private leftGlove: ReturnType<typeof createGoalkeeperGloveModel>;
  private rightGlove: ReturnType<typeof createGoalkeeperGloveModel>;
  private p2LeftGlove: ReturnType<typeof createGoalkeeperGloveModel>;
  private p2RightGlove: ReturnType<typeof createGoalkeeperGloveModel>;
  private isTwoPlayers: boolean;
  private goalFrameGroup = new THREE.Group();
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
  private flagMeshes: Array<{ mesh: THREE.Mesh; baseRotY: number; phase: number }> = [];
  private trackedGeos: THREE.BufferGeometry[] = [];
  private trackedMats: THREE.Material[] = [];
  private goalFrameFlashMat: CartoonMaterial;

  private screenFlash = 0;
  private screenFlashColor = new THREE.Color('#22C55E');
  private cameraShake = 0;
  private crowdCheer = 0;
  private lastCrowdUpdateMs = -1;
  private strikers: MokoStrikersController | null = null;
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight | null = null;
  private floodSpotLights: THREE.SpotLight[] = [];
  private floodLampMats: CartoonMaterial[] = [];
  private floodBeamMats: THREE.MeshBasicMaterial[] = [];
  private nightBlend = 0;
  private dayBaseHemiIntensity = 1.3;
  private dayBaseSunIntensity = 1.9;
  private disposed = false;
  private onContextLost: ((ev: Event) => void) | null = null;

  constructor(
    container: HTMLElement,
    playerCount: 1 | 2,
    onLost?: () => void,
    worldMode: PorteroWorldMode = 'full-3d',
    enableStrikers = false,
  ) {
    this.container = container;
    this.worldMode = worldMode;
    const isBackdrop = worldMode === 'image-backdrop';
    const cfg = getThreeRenderConfig();
    this.renderCfg = cfg;
    this.shadowsEnabled = isBackdrop ? false : cfg.shadows;

    this.renderer = createSafeWebGLRenderer({
      alpha: isBackdrop,
      stencil: false,
      antialias: cfg.antialias,
      powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      this.renderer.toneMappingExposure = 1.08;
    }
    this.renderer.setPixelRatio(cfg.pixelRatio);
    this.renderer.shadowMap.enabled = this.shadowsEnabled;
    if (this.shadowsEnabled) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    if (isBackdrop) {
      this.renderer.setClearColor(0x000000, 0);
    }
    this.scaler = new AdaptiveResolutionScaler(
      this.renderer,
      cfg.pixelRatio,
      cfg.isSoftwareGl || cfg.isTv ? 0.6 : 0.75,
    );
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.container.appendChild(this.renderer.domElement);

    if (onLost) {
      this.onContextLost = (ev: Event) => {
        ev.preventDefault();
        onLost();
      };
      this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    }

    this.scene = new THREE.Scene();
    if (!isBackdrop) {
      this.scene.background = new THREE.Color('#38BDF8');
      this.scene.fog = new THREE.Fog('#7DD3FC', 30, 74);
    }

    // First-person camera inside the goal looking out toward the penalty spot & stadium
    this.camera = new THREE.PerspectiveCamera(BASE_CAMERA_FOV, STADIUM_IMAGE_ASPECT, 0.1, 100);
    this.camera.position.set(0, 1.65, 5.6);
    if (isBackdrop) {
      // Align ground plane (y = 0 at penalty area) with the stadium image's green pitch
      this.camera.lookAt(0, 2.75, -12);
    } else {
      this.camera.lookAt(0, 1.35, -12);
    }
    this.camera.updateMatrixWorld(true);

    if (cfg.useEnvMap) {
      try {
        this.pmremGen = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGen.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
      } catch {
        // Continue safely without env map
      }
    }

    // Procedural Textures
    const maxAniso = getMaxTextureAnisotropy(this.renderer);
    if (!isBackdrop) {
      this.grassTex = makeGrassPitchTexture();
      this.grassTex.anisotropy = maxAniso;
    }
    this.adMokoTex = makeMokoAdBoardTexture('moko');
    this.adMokoTex.anisotropy = maxAniso;
    this.adCrownTex = makeMokoAdBoardTexture('crown');
    this.adCrownTex.anisotropy = maxAniso;
    this.ballTex = makeSoccerBallTexture(false);
    this.ballTex.anisotropy = maxAniso;
    this.goldBallTex = makeSoccerBallTexture(true);
    this.goldBallTex.anisotropy = maxAniso;
    this.shadowTex = makeSoftShadowTexture();

    // Rotate trail cone so tip points along +Z (which lookAt aims behind the ball)
    this.trailGeo.rotateX(Math.PI / 2);

    this.ballMat = createCartoonMaterial({
      map: this.ballTex,
      roughness: 0.28,
      metalness: 0.05,
    });
    this.goldBallMat = createCartoonMaterial({
      map: this.goldBallTex,
      roughness: 0.22,
      metalness: 0.35,
      emissive: new THREE.Color('#F59E0B'),
      emissiveIntensity: 0.25,
    });
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    this.trailNormalMat = new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.trailGoldMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.goalFrameFlashMat = createCartoonMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.08,
    });

    // Pre-allocate burst particle pool so saves trigger zero GPU shader/material allocations
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 1,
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

    this.setupLighting();
    if (isBackdrop) {
      this.buildBackdropStadiumCrowd();
    } else {
      this.buildMokoStadium();
    }

    // Semi-transparent Goalkeeper Gloves in front of the camera (z ~ 2.6)
    // J1 always wears 2 Moko Blue gloves; in 2P mode J2 also wears 2 Moko Red gloves on the same goal!
    this.isTwoPlayers = playerCount === 2;
    this.leftGlove = createGoalkeeperGloveModel('left', 0x1166ff);
    this.rightGlove = createGoalkeeperGloveModel('right', 0x1166ff);
    this.p2LeftGlove = createGoalkeeperGloveModel('left', 0xf03a17);
    this.p2RightGlove = createGoalkeeperGloveModel('right', 0xf03a17);

    if (this.isTwoPlayers) {
      this.leftGlove.group.position.set(-2.15, 1.35, 2.6);
      this.rightGlove.group.position.set(-0.75, 1.35, 2.6);
    } else {
      this.leftGlove.group.position.set(-1.1, 1.35, 2.6);
      this.rightGlove.group.position.set(1.1, 1.35, 2.6);
    }
    this.p2LeftGlove.group.position.set(0.75, 1.35, 2.55);
    this.p2RightGlove.group.position.set(2.15, 1.35, 2.55);
    this.p2LeftGlove.group.visible = this.isTwoPlayers;
    this.p2RightGlove.group.visible = this.isTwoPlayers;
    this.scene.add(
      this.leftGlove.group,
      this.rightGlove.group,
      this.p2LeftGlove.group,
      this.p2RightGlove.group,
    );

    if (enableStrikers) {
      this.strikers = new MokoStrikersController(
        this.scene,
        this.ballTex,
        this.goldBallTex,
        this.shadowTex,
      );
    }

    this.resize();
  }

  public startStrikerWindup(params: {
    strikerIndex: 0 | 1 | 2;
    ballX: number;
    ballZ: number;
    goalTargetX: number;
    isGolden: boolean;
    windupSec: number;
  }): void {
    if (this.disposed) return;
    this.strikers?.startWindup(params);
  }

  public triggerStrikerKick(
    strikerIndex: 0 | 1 | 2,
    ballX: number,
    ballZ: number,
    isGolden: boolean,
  ): void {
    if (this.disposed) return;
    this.strikers?.triggerKick(strikerIndex, ballX, ballZ, isGolden);
  }

  public setThirdStrikerUnlocked(unlocked: boolean): void {
    if (this.disposed) return;
    this.strikers?.setThirdStrikerUnlocked(unlocked);
  }

  public notifyStrikerOutcome(outcome: 'saved' | 'goal'): void {
    if (this.disposed) return;
    this.strikers?.notifyOutcome(outcome);
  }

  public resetStrikers(): void {
    if (this.disposed) return;
    this.strikers?.reset();
  }

  public setPlayerColors(playerCount: 1 | 2): void {
    if (this.disposed) return;
    this.isTwoPlayers = playerCount === 2;
    this.leftGlove.shellMat.color.setHex(0x1166ff);
    this.rightGlove.shellMat.color.setHex(0x1166ff);
    this.p2LeftGlove.group.visible = this.isTwoPlayers;
    this.p2RightGlove.group.visible = this.isTwoPlayers;
  }

  private setupLighting(): void {
    const isTvLow = this.renderCfg.tier === 'tv-low';
    this.dayBaseHemiIntensity =
      (this.renderCfg.useEnvMap ? 1.2 : 1.5) + (isTvLow ? 0.18 : 0);
    this.hemiLight = new THREE.HemisphereLight(
      0xe0f2fe,
      0x4d7c0f,
      this.dayBaseHemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.dayBaseSunIntensity = this.renderCfg.useEnvMap ? 1.85 : 2.1;
    this.sunLight = new THREE.DirectionalLight(0xfffbeb, this.dayBaseSunIntensity);
    this.sunLight.position.set(10, 22, 12);
    if (this.shadowsEnabled) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.left = -14;
      this.sunLight.shadow.camera.right = 14;
      this.sunLight.shadow.camera.top = 14;
      this.sunLight.shadow.camera.bottom = -14;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.02;
    }
    this.scene.add(this.sunLight);

    if (!isTvLow) {
      this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.72);
      this.rimLight.position.set(-12, 8, -16);
      this.scene.add(this.rimLight);
    }
  }

  private buildFloodlightTowers(towers: Array<{ x: number; yBase: number; z: number; height: number }>): void {
    const poleMat = this.trackMat(
      createCartoonMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.4 }),
    );
    const lampMat = this.trackMat(
      createCartoonMaterial({
        color: 0xffffff,
        emissive: 0xfef08a,
        emissiveIntensity: 0.45,
      }),
    );
    this.floodLampMats.push(lampMat);

    const beamMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.floodBeamMats.push(beamMat);

    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.36, 1, 10));
    const headGeo = this.trackGeo(new THREE.BoxGeometry(3.4, 1.8, 0.5));
    const lampsGeo = this.trackGeo(new THREE.BoxGeometry(3.0, 1.4, 0.2));
    const beamGeo = this.trackGeo(new THREE.ConeGeometry(5.6, 26, 16, 1, true));
    // Shift cone so apex sits at tower head and opens toward target along +Z after lookAt
    beamGeo.translate(0, -13, 0);
    beamGeo.rotateX(-Math.PI / 2);

    const aimTarget = new THREE.Object3D();
    aimTarget.position.set(0, 0.8, -5.5);
    this.scene.add(aimTarget);

    for (const t of towers) {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.scale.set(1, t.height, 1);
      pole.position.set(t.x, t.yBase + t.height * 0.5, t.z);

      const topY = t.yBase + t.height;
      const head = new THREE.Mesh(headGeo, poleMat);
      head.position.set(t.x, topY, t.z);
      head.lookAt(0, 1, -4);

      const lamps = new THREE.Mesh(lampsGeo, lampMat);
      lamps.position.set(t.x, topY, t.z + 0.26);
      lamps.lookAt(0, 1, -4);

      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(t.x, topY, t.z + 0.35);
      beam.lookAt(0, 0.8, -5.5);
      beam.renderOrder = 6;

      freezeStaticHierarchy(pole);
      freezeStaticHierarchy(head);
      freezeStaticHierarchy(lamps);
      this.scene.add(pole, head, lamps, beam);

      const spot = new THREE.SpotLight(0xfffbeb, 0, 52, Math.PI * 0.26, 0.55, 1.0);
      spot.position.set(t.x, topY, t.z + 0.4);
      spot.target = aimTarget;
      this.scene.add(spot);
      this.floodSpotLights.push(spot);
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.trackedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.trackedMats.push(m);
    return m;
  }

  private buildGoalFrame(): void {
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 3.55, 14));
    const leftPost = new THREE.Mesh(postGeo, this.goalFrameFlashMat);
    leftPost.position.set(-3.85, 1.77, 3.65);
    const rightPost = new THREE.Mesh(postGeo, this.goalFrameFlashMat);
    rightPost.position.set(3.85, 1.77, 3.65);
    const crossbarGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 7.9, 14));
    crossbarGeo.rotateZ(Math.PI / 2);
    const crossbar = new THREE.Mesh(crossbarGeo, this.goalFrameFlashMat);
    crossbar.position.set(0, 3.52, 3.65);
    this.goalFrameGroup.add(leftPost, rightPost, crossbar);
    freezeStaticHierarchy(this.goalFrameGroup, true);
    this.scene.add(this.goalFrameGroup);
  }

  private projectPhotoToWorld(imgX: number, imgY: number, targetZ: number): THREE.Vector3 {
    const ndcX = imgX * 2 - 1;
    const ndcY = 1 - imgY * 2;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(BASE_CAMERA_FOV * 0.5));
    const ray = new THREE.Vector3(
      ndcX * STADIUM_IMAGE_ASPECT * tanHalf,
      ndcY * tanHalf,
      -1,
    )
      .normalize()
      .transformDirection(this.camera.matrixWorld);
    const t = (targetZ - this.camera.position.z) / Math.min(-0.05, ray.z);
    return new THREE.Vector3(
      this.camera.position.x + ray.x * t,
      this.camera.position.y + ray.y * t,
      targetZ,
    );
  }

  private buildDepthWallStrip(
    xMin: number,
    xMax: number,
    segments: number,
    topYAt: (imgX: number) => number,
    bottomYAt: (imgX: number) => number,
    zAt: (imgX: number) => number,
  ): void {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const imgX = xMin + (xMax - xMin) * u;
      const z = zAt(imgX);
      const topPt = this.projectPhotoToWorld(imgX, topYAt(imgX), z);
      const botPt = this.projectPhotoToWorld(imgX, bottomYAt(imgX), z);
      positions.push(topPt.x, topPt.y, topPt.z, botPt.x, botPt.y, botPt.z);
      if (i < segments) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    const mat = this.trackMat(
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
        side: THREE.DoubleSide,
      }),
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -10;
    freezeStaticHierarchy(mesh);
    this.scene.add(mesh);
  }

  private buildBackdropStadiumCrowd(): void {
    this.buildGoalFrame();

    const railTopY = (imgX: number) => {
      const dx = Math.abs(imgX - 0.5) * 2;
      return 0.526 - 0.072 * Math.pow(dx, 1.35);
    };
    const railZ = (imgX: number) => {
      const dx = Math.abs(imgX - 0.5) * 2;
      return -26 + 11 * Math.pow(dx, 1.6);
    };

    // Invisible curved depth occluders aligned with the stadium photo's bleachers so spectators stand inside the stands
    this.buildDepthWallStrip(
      -0.02,
      1.02,
      36,
      (x) => railTopY(x) + 0.008,
      () => 0.67,
      (x) => railZ(x) + 0.25,
    );
    this.buildDepthWallStrip(
      -0.02,
      0.30,
      14,
      (x) => 0.486 - 0.072 * Math.max(0, (0.28 - x) / 0.26) + 0.01,
      (x) => railTopY(x) + 0.02,
      (x) => railZ(x) - 1.9,
    );
    this.buildDepthWallStrip(
      0.70,
      1.02,
      14,
      (x) => 0.486 - 0.072 * Math.max(0, (x - 0.72) / 0.26) + 0.01,
      (x) => railTopY(x) + 0.02,
      (x) => railZ(x) - 1.9,
    );

    const crowdColors = [
      0x1166ff, // Moko Blue
      0xf03a17, // Moko Red
      0xfacc15, // Sunny Yellow
      0xec4899, // Pink
      0x22c55e, // Lime
      0xf97316, // Orange
      0x38bdf8, // Sky Blue
      0xffffff, // Cloud White
    ];
    const MAX_CROWD = 220;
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
    const pushPhotoSpectator = (
      imgX: number,
      imgY: number,
      targetZ: number,
      scale: number,
      idx: number,
    ) => {
      if (this.crowdBasePositions.length >= MAX_CROWD) return;
      const worldPos = this.projectPhotoToWorld(imgX, imgY, targetZ);
      const rotY = Math.atan2(-worldPos.x, 5.6 - worldPos.z);
      const phase = ((idx * 53) % 628) / 100;
      const i = this.crowdBasePositions.length;
      this.crowdBasePositions.push({
        x: worldPos.x,
        y: worldPos.y,
        z: worldPos.z,
        rotY,
        scale,
        phase,
        waveOffset: imgX * Math.PI * 2.2,
      });

      _crowdDummy.position.set(worldPos.x, worldPos.y, worldPos.z);
      _crowdDummy.rotation.set(0, rotY, 0);
      _crowdDummy.scale.setScalar(scale);
      _crowdDummy.updateMatrix();

      this.crowdBodyInst!.setMatrixAt(i, _crowdDummy.matrix);
      this.crowdEyesInst!.setMatrixAt(i, _crowdDummy.matrix);
      this.crowdDarkInst!.setMatrixAt(i, _crowdDummy.matrix);
      this.crowdHandsInst!.setMatrixAt(i, _crowdDummy.matrix);

      colorObj.setHex(crowdColors[idx % crowdColors.length]);
      this.crowdBodyInst!.setColorAt(i, colorObj);
    };

    let seedIdx = 0;

    // 1. Front curved stadium row directly behind the yellow top railing (waist-up cheering)
    for (let x = 0.04; x <= 0.96; x += 0.024) {
      const dx = Math.abs(x - 0.5) * 2;
      const jitterX = (((seedIdx * 19) % 7) - 3) * 0.0014;
      const imgY = railTopY(x) - 0.011;
      const scale = 1.48 - 0.34 * dx + ((seedIdx * 13) % 5) * 0.04;
      pushPhotoSpectator(x + jitterX, imgY, railZ(x), scale, seedIdx++);
    }

    // 2. Left & Right middle bleacher row (yellow & blue tiered seating)
    for (let x = 0.025; x <= 0.285; x += 0.026) {
      const t = Math.max(0, (0.285 - x) / 0.26);
      const yMid = 0.486 - 0.074 * t - 0.012;
      const scale = 1.18 + t * 0.14;
      pushPhotoSpectator(x, yMid, railZ(x) - 2.2, scale, seedIdx++);
      const rx = 1 - x;
      pushPhotoSpectator(rx, yMid, railZ(rx) - 2.2, scale, seedIdx++);
    }

    // 3. Left & Right upper bleacher row (top blue & pink seats under the stadium trees)
    for (let x = 0.03; x <= 0.21; x += 0.028) {
      const t = Math.max(0, (0.21 - x) / 0.18);
      const yTop = 0.436 - 0.076 * t - 0.011;
      const scale = 1.24 + t * 0.14;
      pushPhotoSpectator(x, yTop, railZ(x) - 4.4, scale, seedIdx++);
      const rx = 1 - x;
      pushPhotoSpectator(rx, yTop, railZ(rx) - 4.4, scale, seedIdx++);
    }

    const totalCount = this.crowdBasePositions.length;
    [this.crowdBodyInst, this.crowdEyesInst, this.crowdDarkInst, this.crowdHandsInst].forEach(
      (inst) => {
        if (!inst) return;
        inst.count = totalCount;
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        this.scene.add(inst);
      },
    );
    if (this.crowdBodyInst.instanceColor) {
      this.crowdBodyInst.instanceColor.needsUpdate = true;
    }

    // MOKO Ad Boards curving smoothly along the lower perimeter wall (same style as 3D modes)
    const mokoBoardMat = this.trackMat(
      createCartoonMaterial({
        map: this.adMokoTex!,
        roughness: 0.4,
        metalness: 0.05,
      }),
    );
    const crownBoardMat = this.trackMat(
      createCartoonMaterial({
        map: this.adCrownTex!,
        roughness: 0.4,
        metalness: 0.05,
      }),
    );
    const wallZ = (imgX: number) => railZ(imgX) + 0.85;
    const boardTopImgY = (imgX: number) => {
      const dx = Math.abs(imgX - 0.5) * 2;
      return 0.562 - 0.056 * Math.pow(dx, 1.45);
    };
    const boardBotImgY = (imgX: number) => {
      const dx = Math.abs(imgX - 0.5) * 2;
      return 0.62 + 0.015 * Math.pow(dx, 1.5);
    };
    const boardCount = 9;
    const spanStep = 0.98 / boardCount;
    for (let i = 0; i < boardCount; i++) {
      const xL = 0.01 + i * spanStep + 0.0025;
      const xR = 0.01 + (i + 1) * spanStep - 0.0025;
      const xM = (xL + xR) * 0.5;
      const pL = this.projectPhotoToWorld(xL, boardBotImgY(xL), wallZ(xL));
      const pR = this.projectPhotoToWorld(xR, boardBotImgY(xR), wallZ(xR));
      const pTop = this.projectPhotoToWorld(xM, boardTopImgY(xM), wallZ(xM));
      const pBot = this.projectPhotoToWorld(xM, boardBotImgY(xM), wallZ(xM));

      const width = Math.max(2.0, Math.hypot(pR.x - pL.x, pR.z - pL.z));
      const height = Math.max(1.15, pTop.y - pBot.y);
      const geo = this.trackGeo(new THREE.BoxGeometry(width, height, 0.28));
      const board = new THREE.Mesh(geo, i % 2 === 0 ? mokoBoardMat : crownBoardMat);
      board.position.set((pL.x + pR.x) * 0.5, pBot.y + height * 0.5, (pL.z + pR.z) * 0.5);
      board.rotation.y = Math.atan2(-(pR.z - pL.z), pR.x - pL.x);
      freezeStaticHierarchy(board);
      this.scene.add(board);
    }

    // Stadium Floodlight Towers positioned at upper-left & upper-right corners of the photo backdrop
    const leftTop = this.projectPhotoToWorld(0.09, 0.28, -22.5);
    const rightTop = this.projectPhotoToWorld(0.91, 0.28, -22.5);
    this.buildFloodlightTowers([
      { x: leftTop.x, yBase: 1.5, z: -22.5, height: Math.max(9.5, leftTop.y - 1.5) },
      { x: rightTop.x, yBase: 1.5, z: -22.5, height: Math.max(9.5, rightTop.y - 1.5) },
    ]);
  }

  private buildMokoStadium(): void {
    // 1. Lush Sunny Lime-Emerald Pitch extending well beyond the stands
    const pitchGeo = this.trackGeo(new THREE.PlaneGeometry(76, 86));
    pitchGeo.rotateX(-Math.PI / 2);
    const pitchMat = this.trackMat(
      createCartoonMaterial({
        map: this.grassTex!,
        roughness: 0.78,
        metalness: 0.02,
      }),
    );
    const pitch = new THREE.Mesh(pitchGeo, pitchMat);
    pitch.receiveShadow = this.shadowsEnabled;
    freezeStaticHierarchy(pitch);
    this.scene.add(pitch);

    // 2. Crisp White Pitch Markings (Goal line, 6-yard box, penalty box, penalty spot)
    const lineMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    const addPitchLine = (x: number, z: number, w: number, d: number) => {
      const geo = this.trackGeo(new THREE.PlaneGeometry(w, d));
      geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, lineMat);
      m.position.set(x, 0.015, z);
      freezeStaticHierarchy(m);
      this.scene.add(m);
    };

    // Goal line (behind gloves, right under camera)
    addPitchLine(0, 3.6, 26, 0.18);
    // 6-yard box
    addPitchLine(0, -1.8, 12, 0.16);
    addPitchLine(-6, 0.9, 0.16, 5.4);
    addPitchLine(6, 0.9, 0.16, 5.4);
    // Penalty box (18-yard box)
    addPitchLine(0, -10.5, 22, 0.18);
    addPitchLine(-11, -3.45, 0.18, 14.1);
    addPitchLine(11, -3.45, 0.18, 14.1);
    // Penalty spot (where balls launch from!)
    const spotGeo = this.trackGeo(new THREE.CircleGeometry(0.24, 16));
    spotGeo.rotateX(-Math.PI / 2);
    const spot = new THREE.Mesh(spotGeo, lineMat);
    spot.position.set(0, 0.02, -7.2);
    freezeStaticHierarchy(spot);
    this.scene.add(spot);

    // Penalty arc
    const arcGeo = this.trackGeo(
      new THREE.RingGeometry(3.4, 3.58, 32, 1, Math.PI * 1.15, Math.PI * 0.7),
    );
    arcGeo.rotateX(-Math.PI / 2);
    const arc = new THREE.Mesh(arcGeo, lineMat);
    arc.position.set(0, 0.02, -10.5);
    freezeStaticHierarchy(arc);
    this.scene.add(arc);

    // 3. Subtle First-Person Goal Posts Framing View (located at z = 3.65)
    this.buildGoalFrame();

    // 4. MOKO Ad Boards lining the far & side perimeter (exact match to diseño1!)
    const mokoBoardMat = this.trackMat(
      createCartoonMaterial({
        map: this.adMokoTex!,
        roughness: 0.4,
        metalness: 0.05,
      }),
    );
    const crownBoardMat = this.trackMat(
      createCartoonMaterial({
        map: this.adCrownTex!,
        roughness: 0.4,
        metalness: 0.05,
      }),
    );
    const boardGeo = this.trackGeo(new THREE.BoxGeometry(6.8, 1.6, 0.35));

    // Far horizon boards
    const farPositions = [-13.8, -6.9, 0, 6.9, 13.8];
    farPositions.forEach((bx, idx) => {
      const m = new THREE.Mesh(boardGeo, idx % 2 === 0 ? mokoBoardMat : crownBoardMat);
      m.position.set(bx, 0.8, -22.5);
      freezeStaticHierarchy(m);
      this.scene.add(m);
    });

    // Left & right angled stadium boards visible on flanks (MOKO Red left, Crown Blue right!)
    [-16, -9, -2].forEach((bz, idx) => {
      const leftB = new THREE.Mesh(boardGeo, idx % 2 === 0 ? mokoBoardMat : crownBoardMat);
      leftB.rotation.y = Math.PI / 2;
      leftB.position.set(-15.5, 0.8, bz);
      freezeStaticHierarchy(leftB);
      this.scene.add(leftB);

      const rightB = new THREE.Mesh(boardGeo, idx % 2 === 0 ? crownBoardMat : mokoBoardMat);
      rightB.rotation.y = -Math.PI / 2;
      rightB.position.set(15.5, 0.8, bz);
      freezeStaticHierarchy(rightB);
      this.scene.add(rightB);
    });

    // 5. Tiered Stadium Stands (Blue + Sunny Yellow Moko bleachers)
    const standBlueMat = this.trackMat(
      createCartoonMaterial({ color: 0x1d4ed8, roughness: 0.65 }),
    );
    const standYellowMat = this.trackMat(
      createCartoonMaterial({ color: 0xfacc15, roughness: 0.5 }),
    );

    const backTier1 = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(40, 1.8, 4.2)),
      standBlueMat,
    );
    backTier1.position.set(0, 1.4, -24.8);
    const backTier2 = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(42, 2.0, 4.2)),
      standYellowMat,
    );
    backTier2.position.set(0, 2.8, -27.8);
    const backTier3 = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(44, 2.2, 4.2)),
      standBlueMat,
    );
    backTier3.position.set(0, 4.2, -30.8);
    freezeStaticHierarchy(backTier1);
    freezeStaticHierarchy(backTier2);
    freezeStaticHierarchy(backTier3);
    this.scene.add(backTier1, backTier2, backTier3);

    // Side tiers (multi-row stands on left & right!)
    [-18.0, 18.0].forEach((sx) => {
      const dir = sx > 0 ? 1 : -1;
      const sideTier1 = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(3.6, 2.2, 38)),
        standBlueMat,
      );
      sideTier1.position.set(sx, 1.5, -8);

      const sideTrim = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.9, 0.5, 38)),
        standYellowMat,
      );
      sideTrim.position.set(sx - dir * 1.45, 2.75, -8);

      const sideTier2 = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(3.8, 2.6, 38)),
        standYellowMat,
      );
      sideTier2.position.set(sx + dir * 2.8, 2.8, -8);

      const sideTier3 = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(3.8, 3.0, 38)),
        standBlueMat,
      );
      sideTier3.position.set(sx + dir * 5.6, 4.1, -8);

      freezeStaticHierarchy(sideTier1);
      freezeStaticHierarchy(sideTrim);
      freezeStaticHierarchy(sideTier2);
      freezeStaticHierarchy(sideTier3);
      this.scene.add(sideTier1, sideTrim, sideTier2, sideTier3);
    });

    // 6. Dense Animated Moko Crowd Mascots in the stands (spiky Moko characters with big white eyes, pupils, open mouths & cheering hands!)
    const crowdColors = [
      0x1166ff, // Moko Blue
      0xf03a17, // Moko Red
      0xfacc15, // Sunny Yellow
      0xec4899, // Pink
      0x22c55e, // Lime
      0xf97316, // Orange
      0x38bdf8, // Sky Blue
      0xffffff, // Cloud White
    ];
    const MAX_CROWD = 220;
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
    const pushSpectator = (
      x: number,
      y: number,
      z: number,
      rotY: number,
      idx: number,
    ) => {
      if (this.crowdBasePositions.length >= MAX_CROWD) return;
      const scale = 0.86 + ((idx * 37) % 10) * 0.025;
      const phase = ((idx * 53) % 628) / 100;
      const i = this.crowdBasePositions.length;
      this.crowdBasePositions.push({
        x,
        y,
        z,
        rotY,
        scale,
        phase,
        waveOffset: x * 0.25,
      });

      _crowdDummy.position.set(x, y, z);
      _crowdDummy.rotation.set(0, rotY, 0);
      _crowdDummy.scale.setScalar(scale);
      _crowdDummy.updateMatrix();

      this.crowdBodyInst!.setMatrixAt(i, _crowdDummy.matrix);
      this.crowdEyesInst!.setMatrixAt(i, _crowdDummy.matrix);
      this.crowdDarkInst!.setMatrixAt(i, _crowdDummy.matrix);
      this.crowdHandsInst!.setMatrixAt(i, _crowdDummy.matrix);

      colorObj.setHex(crowdColors[idx % crowdColors.length]);
      this.crowdBodyInst!.setColorAt(i, colorObj);
    };

    let seedIdx = 0;
    // Back stadium stands: 3 dense staggered rows
    const backRows = [
      { y: 2.75, z: -24.4, step: 1.15, offset: 0 },
      { y: 4.15, z: -27.4, step: 1.12, offset: 0.55 },
      { y: 5.55, z: -30.4, step: 1.15, offset: 0.25 },
    ];
    for (const row of backRows) {
      for (let x = -16.8 + row.offset; x <= 16.8; x += row.step) {
        const jitterX = (((seedIdx * 29) % 10) - 5) * 0.03;
        const rotY = Math.atan2(-x, 5.6 - row.z);
        pushSpectator(x + jitterX, row.y, row.z, rotY, seedIdx++);
      }
    }

    // Left & right side stadium stands: 3 staggered tiers facing the pitch!
    const sideTiers = [
      { distOffset: 0, y: 2.95, step: 1.35, zOffset: 0 },
      { distOffset: 2.45, y: 4.35, step: 1.35, zOffset: 0.65 },
      { distOffset: 4.9, y: 5.75, step: 1.4, zOffset: 0.3 },
    ];
    for (const tier of sideTiers) {
      for (let z = -22 + tier.zOffset; z <= 0.5; z += tier.step) {
        const lx = -(17.6 + tier.distOffset);
        pushSpectator(lx, tier.y, z, Math.atan2(-lx, 4.5 - z), seedIdx++);

        const rx = 17.6 + tier.distOffset;
        pushSpectator(rx, tier.y, z, Math.atan2(-rx, 4.5 - z), seedIdx++);
      }
    }

    const totalCount = this.crowdBasePositions.length;
    [this.crowdBodyInst, this.crowdEyesInst, this.crowdDarkInst, this.crowdHandsInst].forEach(
      (inst) => {
        if (!inst) return;
        inst.count = totalCount;
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        this.scene.add(inst);
      },
    );
    if (this.crowdBodyInst.instanceColor) {
      this.crowdBodyInst.instanceColor.needsUpdate = true;
    }

    // Cheerful Stadium Flags above the stands (matching reference!)
    const flagPoleMat = this.trackMat(
      createCartoonMaterial({ color: 0xf8fafc, roughness: 0.4 }),
    );
    const flagColors = [0x1166ff, 0xfacc15, 0xf03a17, 0x38bdf8];
    const flagPositions: Array<[number, number, number]> = [
      [-15, 6.2, -31.5],
      [-7.5, 6.2, -31.5],
      [7.5, 6.2, -31.5],
      [15, 6.2, -31.5],
      [-22.5, 6.0, -14],
      [-22.5, 6.0, -5],
      [22.5, 6.0, -14],
      [22.5, 6.0, -5],
    ];
    const fPoleGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 2.8, 8));
    const fClothGeo = this.trackGeo(new THREE.PlaneGeometry(1.35, 0.85));
    fClothGeo.translate(0.68, 0, 0);

    flagPositions.forEach(([fx, fy, fz], idx) => {
      const pole = new THREE.Mesh(fPoleGeo, flagPoleMat);
      pole.position.set(fx, fy - 0.8, fz);
      freezeStaticHierarchy(pole);
      const fMat = this.trackMat(
        createCartoonMaterial({
          color: flagColors[idx % flagColors.length],
          roughness: 0.55,
          side: THREE.DoubleSide,
        }),
      );
      const cloth = new THREE.Mesh(fClothGeo, fMat);
      cloth.position.set(fx, fy + 0.15, fz);
      const baseRotY = fx > 0 ? Math.PI : 0;
      cloth.rotation.y = baseRotY;
      this.scene.add(pole, cloth);
      this.flagMeshes.push({ mesh: cloth, baseRotY, phase: idx * 0.9 });
    });

    // 7. Stadium Floodlight Towers + Fluffy Moko Clouds + Trees
    this.buildFloodlightTowers([
      { x: -17, yBase: 0, z: -26, height: 13.2 },
      { x: 17, yBase: 0, z: -26, height: 13.2 },
    ]);

    // Fluffy clouds in bright sky
    const cloudMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.9 }),
    );
    const cloudMainGeo = this.trackGeo(new THREE.SphereGeometry(1.4, 12, 10));
    const cloudSideGeo = this.trackGeo(new THREE.SphereGeometry(1.1, 12, 10));
    const cloudPositions: Array<[number, number, number, number]> = [
      [-14, 11, -34, 1.4],
      [13, 12, -36, 1.6],
      [0, 14, -40, 1.2],
    ];
    for (const [cx, cy, cz, cs] of cloudPositions) {
      const cg = new THREE.Group();
      const c1 = new THREE.Mesh(cloudMainGeo, cloudMat);
      const c2 = new THREE.Mesh(cloudSideGeo, cloudMat);
      c2.position.set(-1.3, -0.2, 0);
      const c3 = new THREE.Mesh(cloudSideGeo, cloudMat);
      c3.position.set(1.3, -0.2, 0);
      cg.add(c1, c2, c3);
      cg.position.set(cx, cy, cz);
      cg.scale.setScalar(cs);
      freezeStaticHierarchy(cg);
      this.scene.add(cg);
    }

    // Lush Moko rounded trees behind stadium corners
    const trunkMat = this.trackMat(
      createCartoonMaterial({ color: 0x92400e, roughness: 0.85 }),
    );
    const leafMat = this.trackMat(
      createCartoonMaterial({ color: 0x4ade80, roughness: 0.65 }),
    );
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.4, 0.55, 3, 8));
    const leafGeo = this.trackGeo(new THREE.SphereGeometry(2.4, 12, 10));
    [
      [-23, -24],
      [-21, -28],
      [23, -24],
      [21, -28],
    ].forEach(([tx, tz]) => {
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.set(tx, 1.5, tz);
      const crown = new THREE.Mesh(leafGeo, leafMat);
      crown.position.set(tx, 4.4, tz);
      freezeStaticHierarchy(trunk);
      freezeStaticHierarchy(crown);
      this.scene.add(trunk, crown);
    });
  }

  public spawnSaveBurst(x: number, y: number, z: number, colorHex: string): void {
    if (this.disposed) return;
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < 14; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.25;
      _burstColor.set(spawned % 2 === 0 ? colorHex : '#FACC15');
      p.mat.color.copy(_burstColor);
      p.mat.opacity = 1;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      const angle = (Math.PI * 2 * spawned) / 14 + Math.random() * 0.3;
      const spd = 2.4 + Math.random() * 3.2;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd + 1.5;
      p.vz = -1.5 - Math.random() * 2.5;
      p.rotSpeed = (Math.random() - 0.5) * 10;
      spawned++;
    }
    this.screenFlash = 0.7;
    this.screenFlashColor.set(colorHex);
    this.cameraShake = 0.08;
    this.crowdCheer = 1.0;
  }

  public triggerGoalFlash(): void {
    this.screenFlash = 0.85;
    this.screenFlashColor.set('#EF4444');
    this.cameraShake = 0.14;
  }

  private getOrCreateBallRig(ball: BallVisualState): BallRig {
    const existing = this.ballRigs.get(ball.id);
    if (existing) return existing;

    const recycled = this.freeBallRigs.pop();
    if (recycled) {
      recycled.isGolden = ball.isGolden;
      recycled.sphere.material = ball.isGolden ? this.goldBallMat : this.ballMat;
      recycled.trailMesh.material = ball.isGolden ? this.trailGoldMat : this.trailNormalMat;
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
    trailMesh.position.set(0, 0, -1.6);
    group.add(trailMesh);

    const shadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.scene.add(group, shadowMesh);

    const rig: BallRig = { group, sphere, trailMesh, shadowMesh, isGolden: ball.isGolden };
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
    const viewAspect = rawW / rawH;
    this.camera.aspect = viewAspect;
    if (this.worldMode === 'image-backdrop' && viewAspect > STADIUM_IMAGE_ASPECT) {
      this.camera.fov = THREE.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_CAMERA_FOV * 0.5)) * (STADIUM_IMAGE_ASPECT / viewAspect)),
      );
    } else {
      this.camera.fov = BASE_CAMERA_FOV;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  public render(params: {
    balls: BallVisualState[];
    leftGlove: GloveTargetState;
    rightGlove: GloveTargetState;
    p2LeftGlove?: GloveTargetState;
    p2RightGlove?: GloveTargetState;
    nowMs: number;
    dtSec: number;
    freezeStrikers?: boolean;
    isNightMode?: boolean;
  }): void {
    if (this.disposed) return;
    const {
      balls,
      leftGlove,
      rightGlove,
      p2LeftGlove,
      p2RightGlove,
      nowMs,
      dtSec,
      freezeStrikers = false,
      isNightMode = false,
    } = params;
    this.scaler.recordFrame(dtSec * 1000);

    // Smooth day -> night stadium transition + floodlight activation
    const targetNight = isNightMode ? 1 : 0;
    this.nightBlend = THREE.MathUtils.damp(this.nightBlend, targetNight, 1.8, dtSec);
    const nb = this.nightBlend;

    this.hemiLight.intensity = THREE.MathUtils.lerp(this.dayBaseHemiIntensity, 0.24, nb);
    this.hemiLight.color.setHex(0xe0f2fe).lerp(new THREE.Color(0x1e293b), nb);
    this.sunLight.intensity = THREE.MathUtils.lerp(this.dayBaseSunIntensity, 0.22, nb);
    this.sunLight.color.setHex(0xfffbeb).lerp(new THREE.Color(0x64748b), nb);
    if (this.rimLight) {
      this.rimLight.intensity = THREE.MathUtils.lerp(0.72, 0.28, nb);
    }

    if (this.worldMode === 'full-3d' && this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(0x38bdf8).lerp(new THREE.Color(0x020617), nb);
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(0x7dd3fc).lerp(new THREE.Color(0x090d1e), nb);
      }
    }

    for (const spot of this.floodSpotLights) {
      spot.intensity = nb * 4.2;
    }
    for (const lMat of this.floodLampMats) {
      lMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 2.2, nb);
    }
    for (const bMat of this.floodBeamMats) {
      bMat.opacity = nb * 0.18;
    }

    // Make balls slightly harder to read in night shadows (subtle dim color + dimmed trail)
    this.ballMat.color.setHex(0xffffff).lerp(new THREE.Color(0x64748b), nb * 0.72);
    this.trailNormalMat.opacity = THREE.MathUtils.lerp(0.42, 0.14, nb);

    if (this.crowdCheer > 0) {
      this.crowdCheer = Math.max(0, this.crowdCheer - dtSec * 0.72);
    }

    // 1. Update Moko crowd cheering bounce, Mexican wave on saves, sway, and waving hands (zero allocations, throttled on tv-low)
    const crowdStepMs =
      this.renderCfg.tier === 'tv-low' ? (this.crowdCheer > 0.05 ? 33 : 42) : 0;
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
            ? Math.max(0, Math.sin(nowMs * 0.011 - bp.waveOffset)) * 0.34 * cheerBoost
            : 0;
        const hop = Math.abs(Math.sin(nowMs * 0.0046 + bp.phase)) * (0.24 + cheerBoost * 0.14) + waveHop;
        const swayZ = Math.sin(nowMs * 0.0032 + bp.phase) * (0.08 + cheerBoost * 0.06);
        _crowdDummy.position.set(bp.x, bp.y + hop, bp.z);
        _crowdDummy.rotation.set(0, bp.rotY, swayZ);
        _crowdDummy.scale.setScalar(bp.scale);
        _crowdDummy.updateMatrix();
        this.crowdBodyInst.setMatrixAt(i, _crowdDummy.matrix);
        this.crowdEyesInst.setMatrixAt(i, _crowdDummy.matrix);
        this.crowdDarkInst.setMatrixAt(i, _crowdDummy.matrix);

        // Cheering hands bob extra high!
        const handWave = Math.sin(nowMs * (0.009 + cheerBoost * 0.006) + bp.phase * 1.4) * (0.12 + cheerBoost * 0.1);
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

    // Gentle stadium flag flutter
    for (let i = 0; i < this.flagMeshes.length; i++) {
      const f = this.flagMeshes[i];
      f.mesh.rotation.y = f.baseRotY + Math.sin(nowMs * 0.005 + f.phase) * 0.22;
    }

    // 2. Smoothly position Left & Right semi-transparent gloves (2 in 1P, 4 in 2P)
    const updateGloveRig = (
      rig: ReturnType<typeof createGoalkeeperGloveModel>,
      target: GloveTargetState,
      baseZ: number,
    ) => {
      rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, target.x, 18, dtSec);
      rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, target.y, 18, dtSec);
      rig.group.position.z = THREE.MathUtils.damp(
        rig.group.position.z,
        baseZ - target.recoil * 0.35,
        18,
        dtSec,
      );
      rig.group.rotation.z = THREE.MathUtils.damp(rig.group.rotation.z, target.tiltZ, 14, dtSec);
      rig.group.rotation.x = THREE.MathUtils.damp(
        rig.group.rotation.x,
        0.16 - target.recoil * 0.35,
        14,
        dtSec,
      );
      const scale = 1 + target.flash * 0.16;
      rig.group.scale.setScalar(scale);
      rig.shellMat.emissive.setHex(target.flash > 0.05 ? 0xfacc15 : 0x000000);
      rig.shellMat.emissiveIntensity = target.flash * 0.7;
    };
    updateGloveRig(this.leftGlove, leftGlove, 2.6);
    updateGloveRig(this.rightGlove, rightGlove, 2.6);
    if (this.isTwoPlayers && p2LeftGlove && p2RightGlove) {
      this.p2LeftGlove.group.visible = true;
      this.p2RightGlove.group.visible = true;
      updateGloveRig(this.p2LeftGlove, p2LeftGlove, 2.55);
      updateGloveRig(this.p2RightGlove, p2RightGlove, 2.55);
    } else {
      this.p2LeftGlove.group.visible = false;
      this.p2RightGlove.group.visible = false;
    }

    // 3. Update active 3D soccer balls & speed trails (zero allocations via rig pool)
    for (const [id, rig] of this.ballRigs.entries()) {
      let stillActive = false;
      for (let i = 0; i < balls.length; i++) {
        if (balls[i].id === id) {
          stillActive = true;
          break;
        }
      }
      if (!stillActive) {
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

      // Aim trail opposite velocity
      const velLen = Math.hypot(b.vx, b.vy, b.vz);
      if (velLen > 0.2) {
        _tmpDir.set(-b.vx, -b.vy, -b.vz).normalize();
        rig.trailMesh.position.copy(_tmpDir).multiplyScalar(1.4);
        _tmpTarget.copy(rig.group.position).add(_tmpDir);
        rig.trailMesh.lookAt(_tmpTarget);
        rig.trailMesh.visible = true;
      } else {
        rig.trailMesh.visible = false;
      }

      // Ground contact shadow
      rig.shadowMesh.position.set(b.x, 0.03, b.z);
      const shadowScale = Math.max(0.35, 1.25 - b.y * 0.18);
      rig.shadowMesh.scale.setScalar(shadowScale);
    }

    // 4. Update pooled particles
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
      p.vy -= 7.5 * dtSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y += p.vy * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      p.mesh.rotation.x += p.rotSpeed * dtSec;
      p.mesh.rotation.y += p.rotSpeed * dtSec;
      p.mesh.scale.setScalar(1 - t * 0.65);
      p.mat.opacity = 1 - t;
    }

    // 5. Goal frame flash & subtle camera shake
    if (this.screenFlash > 0) {
      this.screenFlash = Math.max(0, this.screenFlash - dtSec * 2.2);
      this.goalFrameFlashMat.emissive.copy(this.screenFlashColor);
      this.goalFrameFlashMat.emissiveIntensity = this.screenFlash * 0.75;
    } else {
      this.goalFrameFlashMat.emissiveIntensity = 0;
    }

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dtSec * 0.45);
      if (this.worldMode === 'image-backdrop') {
        // Keep backdrop crowd pixel-locked to stadium image; shake the goal posts instead
        this.goalFrameGroup.position.x = (Math.random() - 0.5) * this.cameraShake * 0.7;
        this.goalFrameGroup.position.y = (Math.random() - 0.5) * this.cameraShake * 0.7;
      } else {
        this.camera.position.x = (Math.random() - 0.5) * this.cameraShake;
        this.camera.position.y = 1.65 + (Math.random() - 0.5) * this.cameraShake;
      }
    } else if (this.worldMode === 'image-backdrop') {
      this.goalFrameGroup.position.x = THREE.MathUtils.damp(this.goalFrameGroup.position.x, 0, 14, dtSec);
      this.goalFrameGroup.position.y = THREE.MathUtils.damp(this.goalFrameGroup.position.y, 0, 14, dtSec);
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0, 12, dtSec);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 1.65, 12, dtSec);
    }

    // 6. Update Moko Protagonist Strikers (animated downfield kickers)
    this.strikers?.update(nowMs, dtSec, freezeStrikers);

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

    this.grassTex?.dispose();
    this.adMokoTex?.dispose();
    this.adCrownTex?.dispose();
    this.ballTex.dispose();
    this.goldBallTex.dispose();
    this.shadowTex.dispose();
    this.ballGeo.dispose();
    this.trailGeo.dispose();
    this.shadowGeo.dispose();
    this.particleGeo.dispose();
    this.ballMat.dispose();
    this.goldBallMat.dispose();
    this.shadowMat.dispose();
    this.trailNormalMat.dispose();
    this.trailGoldMat.dispose();
    this.goalFrameFlashMat.dispose();

    this.trackedGeos.forEach((g) => g.dispose());
    this.trackedMats.forEach((m) => m.dispose());
    this.trackedGeos = [];
    this.trackedMats = [];

    this.leftGlove.materials.forEach((m) => m.dispose());
    this.rightGlove.materials.forEach((m) => m.dispose());
    this.p2LeftGlove.materials.forEach((m) => m.dispose());
    this.p2RightGlove.materials.forEach((m) => m.dispose());
    this.strikers?.dispose();
    this.strikers = null;

    this.envRT?.dispose();
    this.pmremGen?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
