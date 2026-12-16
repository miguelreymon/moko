import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { MiniSkeletonPoint } from '../../types/game';
import {
  AdaptiveResolutionScaler,
  type CartoonMaterial,
  computeCappedRenderSize,
  createCartoonMaterial,
  createSafeWebGLRenderer,
  freezeStaticHierarchy,
  getThreeRenderConfig,
  type ThreeRenderConfig,
} from '../../utils/tvPerformance';

export interface DanceRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  shadow: THREE.Mesh;
  baseX: number;
  // Per-joint smoothed state
  curPosX: number;
  curHipsY: number;
  curTorsoZ: number;
  curTorsoX: number;
  curHeadZ: number;
  curLShZ: number;
  curLShX: number;
  curLElZ: number;
  curRShZ: number;
  curRShX: number;
  curRElZ: number;
  curLHipZ: number;
  curLHipX: number;
  curLKneeX: number;
  curRHipZ: number;
  curRHipX: number;
  curRKneeX: number;
}

export interface DancerInputState {
  skeleton?: MiniSkeletonPoint[];
  fallbackMoveX?: number; // -1..1
  fallbackArmsUp?: number; // 0..1
  fallbackCrouch?: number; // 0..1
  isFrozenPhase: boolean;
  isDancingActive: boolean;
}

interface FloorTile {
  mesh: THREE.Mesh;
  mat: CartoonMaterial;
  baseColorHex: number;
  row: number;
  col: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function shortestAngleDiff(target: number, current: number): number {
  let d = (target - current) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = shortestAngleDiff(target, current);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function makeCrownTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 192);
    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(42, 148);
    ctx.lineTo(26, 60);
    ctx.lineTo(82, 98);
    ctx.lineTo(128, 30);
    ctx.lineTo(174, 98);
    ctx.lineTo(230, 60);
    ctx.lineTo(214, 148);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#EAB308';
    ctx.fillRect(42, 152, 172, 18);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class MokoDanceWorld3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private renderCfg: ThreeRenderConfig;
  private scaler: AdaptiveResolutionScaler;
  private shadowsEnabled: boolean;

  private trackedGeos: THREE.BufferGeometry[] = [];
  private trackedMats: THREE.Material[] = [];
  private trackedTex: THREE.Texture[] = [];

  private rigP1: DanceRig;
  private rigP2: DanceRig | null = null;
  private playerCount: 1 | 2;

  private discoBall!: THREE.Group;
  private spotlightCones: THREE.Mesh[] = [];
  private spotlightMats: THREE.MeshBasicMaterial[] = [];
  private floorTiles: FloorTile[] = [];
  private speakerWoofers: THREE.Mesh[] = [];
  private stageRingMat!: CartoonMaterial;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;

  private lastFloorBeat = -1;
  private lastFloorMode: 'dance' | 'freeze' | 'alarm' | '' = '';
  private lastRingMode: 'dance' | 'freeze' | 'alarm' | '' = '';
  private lastSpotlightMode: 'dance' | 'freeze' | 'alarm' | '' = '';

  private disposed = false;
  private onContextLost: ((ev: Event) => void) | null = null;

  constructor(
    container: HTMLElement,
    playerCount: 1 | 2,
    onLost?: () => void,
  ) {
    this.container = container;
    this.playerCount = playerCount;
    const cfg = getThreeRenderConfig();
    this.renderCfg = cfg;
    this.shadowsEnabled = cfg.shadows;

    this.renderer = createSafeWebGLRenderer({
      alpha: false,
      stencil: false,
      antialias: cfg.antialias,
      powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    if (cfg.useACES) {
      this.renderer.toneMappingExposure = 1.1;
    }
    this.renderer.setPixelRatio(cfg.pixelRatio);
    this.renderer.shadowMap.enabled = cfg.shadows;
    if (cfg.shadows) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.scene.background = new THREE.Color('#1E1B4B');
    this.scene.fog = new THREE.Fog('#1E1B4B', 14, 34);

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 60);
    this.camera.position.set(0, 1.9, 6.2);
    this.camera.lookAt(0, 1.15, 0);

    if (cfg.useEnvMap) {
      try {
        this.pmremGen = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGen.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
      } catch {
        // Proceed without env map
      }
    }

    this.setupLights();
    this.buildStage();

    this.rigP1 = this.createMokoDancerRig('blue-spiky', playerCount === 2 ? -1.45 : 0);
    this.scene.add(this.rigP1.root);

    if (playerCount === 2) {
      this.rigP2 = this.createMokoDancerRig('red-cloud', 1.45);
      this.scene.add(this.rigP2.root);
    }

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

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.trackedTex.push(t);
    return t;
  }

  public setPlayerCount(count: 1 | 2): void {
    if (this.disposed || count === this.playerCount) return;
    this.playerCount = count;
    if (count === 2) {
      this.rigP1.baseX = -1.45;
      if (!this.rigP2) {
        this.rigP2 = this.createMokoDancerRig('red-cloud', 1.45);
        this.scene.add(this.rigP2.root);
      }
      this.rigP2.root.visible = true;
    } else {
      this.rigP1.baseX = 0;
      if (this.rigP2) {
        this.rigP2.root.visible = false;
      }
    }
  }

  private setupLights(): void {
    const isTvLow = this.renderCfg.tier === 'tv-low';
    this.hemiLight = new THREE.HemisphereLight(
      0xe0e7ff,
      0x312e81,
      (this.renderCfg.useEnvMap ? 1.15 : 1.48) + (isTvLow ? 0.32 : 0),
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(
      0xffffff,
      this.renderCfg.useEnvMap ? 1.75 : 2.05,
    );
    this.keyLight.position.set(3.5, 8.5, 6);
    if (this.shadowsEnabled) {
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.left = -5;
      this.keyLight.shadow.camera.right = 5;
      this.keyLight.shadow.camera.top = 5;
      this.keyLight.shadow.camera.bottom = -5;
      this.keyLight.shadow.bias = -0.0005;
    }
    this.scene.add(this.keyLight);

    if (!isTvLow) {
      const pinkRim = new THREE.DirectionalLight(0xf472b6, 0.85);
      pinkRim.position.set(-5, 4, -4);
      this.scene.add(pinkRim);

      const cyanRim = new THREE.DirectionalLight(0x38bdf8, 0.85);
      cyanRim.position.set(5, 4, -4);
      this.scene.add(cyanRim);
    }
  }

  private buildStage(): void {
    // 1. Dark Club Floor
    const bgFloorGeo = this.trackGeo(new THREE.PlaneGeometry(40, 40));
    bgFloorGeo.rotateX(-Math.PI / 2);
    const bgFloorMat = this.trackMat(
      createCartoonMaterial({ color: 0x111827, roughness: 0.65, metalness: 0.2 }),
    );
    const bgFloor = new THREE.Mesh(bgFloorGeo, bgFloorMat);
    bgFloor.position.y = -0.02;
    this.scene.add(bgFloor);
    freezeStaticHierarchy(bgFloor);

    // 2. Elevated Circular Moko Dance Platform
    const stageBaseGeo = this.trackGeo(new THREE.CylinderGeometry(4.4, 4.7, 0.24, 40));
    const stageBaseMat = this.trackMat(
      createCartoonMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.4 }),
    );
    const stageBase = new THREE.Mesh(stageBaseGeo, stageBaseMat);
    stageBase.position.y = -0.12;
    stageBase.receiveShadow = this.shadowsEnabled;
    this.scene.add(stageBase);
    freezeStaticHierarchy(stageBase);

    const ringGeo = this.trackGeo(new THREE.TorusGeometry(4.45, 0.08, 12, 48));
    ringGeo.rotateX(Math.PI / 2);
    this.stageRingMat = this.trackMat(
      createCartoonMaterial({
        color: 0xfacc15,
        emissive: 0xfacc15,
        emissiveIntensity: 0.85,
        roughness: 0.2,
      }),
    );
    const stageRing = new THREE.Mesh(ringGeo, this.stageRingMat);
    stageRing.position.y = 0.01;
    this.scene.add(stageRing);
    freezeStaticHierarchy(stageRing);

    // 3. Glowing LED Dance Floor Grid
    const tilePalette = [0x38bdf8, 0xec4899, 0xa855f7, 0xfacc15, 0x22c55e];
    const tileGeo = this.trackGeo(new THREE.BoxGeometry(0.92, 0.04, 0.92));
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 7; c++) {
        const x = (c - 3) * 1.02;
        const z = (r - 2) * 1.02;
        if (x * x + z * z > 15.5) continue;
        const baseColorHex = tilePalette[(r + c) % tilePalette.length];
        const mat = this.trackMat(
          createCartoonMaterial({
            color: baseColorHex,
            emissive: baseColorHex,
            emissiveIntensity: 0.35,
            roughness: 0.25,
            metalness: 0.15,
          }),
        );
        const tile = new THREE.Mesh(tileGeo, mat);
        tile.position.set(x, 0.005, z);
        tile.receiveShadow = this.shadowsEnabled;
        this.scene.add(tile);
        freezeStaticHierarchy(tile);
        this.floorTiles.push({ mesh: tile, mat, baseColorHex, row: r, col: c });
      }
    }

    // 4. Moko Neon Backdrop Arch + Crown
    const archMat = this.trackMat(
      createCartoonMaterial({
        color: 0x3b82f6,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.65,
        roughness: 0.3,
      }),
    );
    const archGeo = this.trackGeo(new THREE.TorusGeometry(4.2, 0.14, 12, 42, Math.PI));
    const arch = new THREE.Mesh(archGeo, archMat);
    arch.position.set(0, 0.1, -3.5);
    this.scene.add(arch);
    freezeStaticHierarchy(arch);

    const crownTex = this.trackTex(makeCrownTexture());
    const crownMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: crownTex, transparent: true }),
    );
    const crownPlane = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.5, 1.1)), crownMat);
    crownPlane.position.set(0, 4.15, -3.45);
    this.scene.add(crownPlane);
    freezeStaticHierarchy(crownPlane);

    // 5. Speaker Towers Left & Right
    const cabMat = this.trackMat(
      createCartoonMaterial({ color: 0x0f172a, roughness: 0.5, metalness: 0.2 }),
    );
    const wooferMat = this.trackMat(
      createCartoonMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.45,
        roughness: 0.3,
      }),
    );
    const cabGeo = this.trackGeo(new THREE.BoxGeometry(1.15, 2.5, 0.95));
    const wooferGeo = this.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.08, 18));
    wooferGeo.rotateX(Math.PI / 2);

    for (const sx of [-4.2, 4.2]) {
      const cab = new THREE.Mesh(cabGeo, cabMat);
      cab.position.set(sx, 1.25, -2.5);
      cab.lookAt(0, 1.25, 2);
      this.scene.add(cab);
      freezeStaticHierarchy(cab);

      for (const wy of [0.85, 1.8]) {
        const w = new THREE.Mesh(wooferGeo, wooferMat);
        w.position.set(sx + (sx > 0 ? -0.14 : 0.14), wy, -2.04);
        w.lookAt(0, wy, 2.4);
        this.scene.add(w);
        this.speakerWoofers.push(w);
      }
    }

    // 6. Spinning Mirror Disco Ball
    this.discoBall = new THREE.Group();
    this.discoBall.position.set(0, 4.15, -0.5);
    const ballGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.45, 1));
    const ballMat = this.trackMat(
      createCartoonMaterial({
        color: 0xf8fafc,
        metalness: 0.92,
        roughness: 0.08,
        emissive: 0x60a5fa,
        emissiveIntensity: 0.25,
      }),
    );
    const ball = new THREE.Mesh(ballGeo, ballMat);
    const rod = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 8)),
      cabMat,
    );
    rod.position.y = 0.8;
    this.discoBall.add(ball, rod);
    this.scene.add(this.discoBall);

    // 7. Volumetric Spotlight Cones
    const coneGeo = this.trackGeo(new THREE.ConeGeometry(1.5, 5.4, 18, 1, true));
    const coneConfigs: Array<[number, number, number]> = [
      [-2.6, 0.35, 0x38bdf8],
      [2.6, -0.35, 0xf472b6],
      [0, 0, 0xfacc15],
    ];
    for (const [cx, rotZ, col] of coneConfigs) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const cone = new THREE.Mesh(coneGeo, mat);
      cone.position.set(cx, 2.55, -0.4);
      cone.rotation.z = rotZ;
      this.scene.add(cone);
      this.spotlightCones.push(cone);
      this.spotlightMats.push(mat);
    }
  }

  private createMokoDancerRig(variant: 'blue-spiky' | 'red-cloud', baseX: number): DanceRig {
    const isBlue = variant === 'blue-spiky';
    const skinColor = isBlue ? 0x0066ff : 0xf03a17;
    const accentColor = isBlue ? 0xfacc15 : 0x38bdf8;
    const shortsColor = isBlue ? 0x0f172a : 0x7f1d1d;

    const skinMat = this.trackMat(
      createCartoonMaterial({ color: skinColor, roughness: 0.34, metalness: 0.05 }),
    );
    const whiteMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.04 }),
    );
    const accentMat = this.trackMat(
      createCartoonMaterial({ color: accentColor, roughness: 0.3, metalness: 0.12 }),
    );
    const shortsMat = this.trackMat(
      createCartoonMaterial({ color: shortsColor, roughness: 0.55 }),
    );
    const eyeDarkMat = this.trackMat(
      createCartoonMaterial({ color: 0x0b132b, roughness: 0.2 }),
    );
    const mouthMat = this.trackMat(
      createCartoonMaterial({ color: 0x111827, roughness: 0.8 }),
    );
    const tongueMat = this.trackMat(
      createCartoonMaterial({ color: 0xfb7185, roughness: 0.45 }),
    );

    const shadowTex = this.trackTex(makeShadowTexture());
    const shadowMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );

    const root = new THREE.Group();
    root.position.set(baseX, 0, 0.25);

    const hips = new THREE.Group();
    hips.position.y = 0.94;
    root.add(hips);

    // Shorts / Pelvis
    const pelvisGeo = this.trackGeo(new THREE.CylinderGeometry(0.35, 0.38, 0.28, 16));
    const pelvis = new THREE.Mesh(pelvisGeo, shortsMat);
    pelvis.castShadow = this.shadowsEnabled;
    hips.add(pelvis);

    // Belt
    const beltGeo = this.trackGeo(new THREE.TorusGeometry(0.36, 0.05, 8, 20));
    const belt = new THREE.Mesh(beltGeo, accentMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.11;
    hips.add(belt);

    // Torso
    const torso = new THREE.Group();
    torso.position.y = 0.12;
    hips.add(torso);

    const chestGeo = this.trackGeo(new THREE.CylinderGeometry(0.38, 0.33, 0.56, 16));
    const chest = new THREE.Mesh(chestGeo, skinMat);
    chest.position.y = 0.28;
    chest.castShadow = this.shadowsEnabled;
    torso.add(chest);

    // Star / Crown emblem on chest
    const badgeGeo = this.trackGeo(new THREE.OctahedronGeometry(0.11, 0));
    badgeGeo.scale(1.1, 1.1, 0.4);
    const badge = new THREE.Mesh(badgeGeo, accentMat);
    badge.position.set(0, 0.34, 0.35);
    torso.add(badge);

    // Head
    const head = new THREE.Group();
    head.position.y = 0.92;
    torso.add(head);

    if (isBlue) {
      const headCoreGeo = this.trackGeo(new THREE.SphereGeometry(0.49, 22, 18));
      headCoreGeo.scale(1.04, 0.98, 0.94);
      const headCore = new THREE.Mesh(headCoreGeo, skinMat);
      headCore.castShadow = this.shadowsEnabled;
      head.add(headCore);

      const spikeGeo = this.trackGeo(new THREE.ConeGeometry(0.19, 0.42, 10));
      const spikes: Array<[number, number, number, number]> = [
        [0, 0.58, -0.02, 0],
        [-0.38, 0.48, -0.04, 0.58],
        [0.38, 0.48, -0.04, -0.58],
        [-0.55, 0.14, -0.05, 1.25],
        [0.55, 0.14, -0.05, -1.25],
        [-0.46, -0.2, -0.05, 1.85],
        [0.46, -0.2, -0.05, -1.85],
      ];
      for (const [sx, sy, sz, rotZ] of spikes) {
        const sp = new THREE.Mesh(spikeGeo, skinMat);
        sp.position.set(sx, sy, sz);
        sp.rotation.z = rotZ;
        sp.castShadow = this.shadowsEnabled;
        head.add(sp);
      }
    } else {
      const headCoreGeo = this.trackGeo(new THREE.SphereGeometry(0.48, 22, 18));
      const headCore = new THREE.Mesh(headCoreGeo, skinMat);
      headCore.castShadow = this.shadowsEnabled;
      head.add(headCore);

      const puffGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 14, 12));
      const puffs: Array<[number, number, number, number]> = [
        [0, 0.46, -0.02, 1.04],
        [-0.34, 0.34, -0.03, 0.95],
        [0.34, 0.34, -0.03, 0.95],
        [-0.48, 0.04, -0.03, 0.98],
        [0.48, 0.04, -0.03, 0.98],
        [0, 0.12, -0.32, 1.08],
      ];
      for (const [px, py, pz, s] of puffs) {
        const puff = new THREE.Mesh(puffGeo, skinMat);
        puff.position.set(px, py, pz);
        puff.scale.setScalar(s);
        head.add(puff);
      }
    }

    // Expressive Moko Eyes + Big Smile
    const scleraGeo = this.trackGeo(new THREE.SphereGeometry(0.13, 14, 12));
    scleraGeo.scale(0.88, 1.15, 0.52);
    const pupilGeo = this.trackGeo(new THREE.SphereGeometry(0.078, 12, 10));
    pupilGeo.scale(0.95, 1.06, 0.52);
    const glintGeo = this.trackGeo(new THREE.SphereGeometry(0.024, 8, 8));

    for (const side of [-1, 1] as const) {
      const eye = new THREE.Mesh(scleraGeo, whiteMat);
      eye.position.set(side * 0.155, 0.07, 0.44);
      head.add(eye);

      const pupil = new THREE.Mesh(pupilGeo, eyeDarkMat);
      pupil.position.set(side * 0.145, 0.07, 0.49);
      head.add(pupil);

      const glint = new THREE.Mesh(glintGeo, whiteMat);
      glint.position.set(side * 0.115, 0.11, 0.52);
      head.add(glint);
    }

    const mouthGeo = this.trackGeo(new THREE.SphereGeometry(0.115, 12, 10));
    mouthGeo.scale(1.18, 0.85, 0.45);
    const mouth = new THREE.Mesh(mouthGeo, mouthMat);
    mouth.position.set(0, -0.13, 0.44);
    head.add(mouth);

    const tongueGeo = this.trackGeo(new THREE.SphereGeometry(0.072, 10, 8));
    tongueGeo.scale(1.05, 0.62, 0.5);
    const tongue = new THREE.Mesh(tongueGeo, tongueMat);
    tongue.position.set(0, -0.165, 0.47);
    head.add(tongue);

    // Articulated Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> White Dance Glove)
    const upperArmGeo = this.trackGeo(new THREE.CapsuleGeometry(0.105, 0.24, 6, 10));
    const forearmGeo = this.trackGeo(new THREE.CapsuleGeometry(0.095, 0.23, 6, 10));
    const gloveGeo = this.trackGeo(new THREE.SphereGeometry(0.15, 12, 10));
    gloveGeo.scale(1.05, 1.1, 0.9);
    const cuffGeo = this.trackGeo(new THREE.TorusGeometry(0.11, 0.032, 8, 14));
    cuffGeo.rotateX(Math.PI / 2);

    const makeArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.43, 0.48, 0);
      torso.add(shoulder);

      const upper = new THREE.Mesh(upperArmGeo, skinMat);
      upper.position.y = -0.18;
      upper.castShadow = this.shadowsEnabled;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.36;
      shoulder.add(elbow);

      const fore = new THREE.Mesh(forearmGeo, skinMat);
      fore.position.y = -0.17;
      fore.castShadow = this.shadowsEnabled;
      elbow.add(fore);

      const cuff = new THREE.Mesh(cuffGeo, accentMat);
      cuff.position.y = -0.32;
      elbow.add(cuff);

      const glove = new THREE.Mesh(gloveGeo, whiteMat);
      glove.position.y = -0.41;
      glove.castShadow = this.shadowsEnabled;
      elbow.add(glove);

      return { shoulder, elbow };
    };

    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);

    // Articulated Legs (Hip -> Thigh -> Knee -> Shin -> Moko Sneaker)
    const thighGeo = this.trackGeo(new THREE.CapsuleGeometry(0.125, 0.24, 6, 10));
    const shinGeo = this.trackGeo(new THREE.CapsuleGeometry(0.11, 0.24, 6, 10));
    const shoeGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.38));
    const soleGeo = this.trackGeo(new THREE.BoxGeometry(0.26, 0.06, 0.4));

    const makeLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.22, -0.14, 0);
      hips.add(hip);

      const thigh = new THREE.Mesh(thighGeo, skinMat);
      thigh.position.y = -0.2;
      thigh.castShadow = this.shadowsEnabled;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.4;
      hip.add(knee);

      const shin = new THREE.Mesh(shinGeo, skinMat);
      shin.position.y = -0.19;
      shin.castShadow = this.shadowsEnabled;
      knee.add(shin);

      const shoe = new THREE.Mesh(shoeGeo, accentMat);
      shoe.position.set(0, -0.39, 0.07);
      shoe.castShadow = this.shadowsEnabled;
      knee.add(shoe);

      const sole = new THREE.Mesh(soleGeo, whiteMat);
      sole.position.set(0, -0.45, 0.07);
      knee.add(sole);

      return { hip, knee };
    };

    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);

    const shadow = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.5, 1.5)), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.032;
    root.add(shadow);

    return {
      root,
      hips,
      torso,
      head,
      leftShoulder: leftArm.shoulder,
      leftElbow: leftArm.elbow,
      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      leftHip: leftLeg.hip,
      leftKnee: leftLeg.knee,
      rightHip: rightLeg.hip,
      rightKnee: rightLeg.knee,
      shadow,
      baseX,
      curPosX: baseX,
      curHipsY: 0.94,
      curTorsoZ: 0,
      curTorsoX: 0,
      curHeadZ: 0,
      curLShZ: -0.28,
      curLShX: 0,
      curLElZ: 0.15,
      curRShZ: 0.28,
      curRShX: 0,
      curRElZ: -0.15,
      curLHipZ: -0.06,
      curLHipX: 0,
      curLKneeX: 0.08,
      curRHipZ: 0.06,
      curRHipX: 0,
      curRKneeX: 0.08,
    };
  }

  private applyLiveSkeletonToRig(
    rig: DanceRig,
    input: DancerInputState,
    nowSec: number,
    dt: number,
  ): void {
    const pts = input.skeleton;
    const hasSkeleton = Boolean(pts && pts.length >= 11);

    // Target pose variables
    let targetPosX = rig.baseX;
    let targetHipsY = 0.94;
    let targetTorsoZ = 0;
    let targetTorsoX = 0;
    let targetHeadZ = 0;

    let targetLShZ = -0.28;
    let targetLShX = 0;
    let targetLElZ = 0.14;
    let targetRShZ = 0.28;
    let targetRShX = 0;
    let targetRElZ = -0.14;

    let targetLHipZ = -0.07;
    let targetLHipX = 0;
    let targetLKneeX = 0.06;
    let targetRHipZ = 0.07;
    let targetRHipX = 0;
    let targetRKneeX = 0.06;

    if (hasSkeleton && pts) {
      const nose = pts[0];
      const ls = pts[1];
      const rs = pts[2];
      const le = pts[3];
      const re = pts[4];
      const lw = pts[5];
      const rw = pts[6];
      const lh = pts[7];
      const rh = pts[8];
      const lk = pts[9];
      const rk = pts[10];

      const hasShoulders = ls.v >= 0.2 && rs.v >= 0.2;
      const hasHips = lh.v >= 0.18 && rh.v >= 0.18;

      const shMidX = hasShoulders ? (ls.x + rs.x) * 0.5 : 0.5;
      const shMidY = hasShoulders ? (ls.y + rs.y) * 0.5 : 0.36;
      const hipMidX = hasHips ? (lh.x + rh.x) * 0.5 : shMidX;
      const hipMidY = hasHips ? (lh.y + rh.y) * 0.5 : shMidY + 0.26;
      const shoulderWidth = hasShoulders
        ? Math.max(0.1, Math.hypot(rs.x - ls.x, rs.y - ls.y))
        : 0.22;

      // Stage horizontal mirroring (moves character smoothly left/right)
      const centerShift = hipMidX - 0.5;
      const spreadLimit = this.playerCount === 2 ? 1.15 : 2.1;
      targetPosX = rig.baseX + clamp(centerShift * 3.4, -spreadLimit, spreadLimit);

      // Torso lean left/right (careful: image Y increases downward!)
      if (hasShoulders && hasHips) {
        const dx = shMidX - hipMidX;
        const dyUp = hipMidY - shMidY; // positive when shoulders above hips
        const lean = Math.atan2(dx, Math.max(0.06, dyUp));
        targetTorsoZ = clamp(-lean, -0.58, 0.58);

        // Torso foreshortening -> slight forward lean
        const torsoLenRatio = Math.hypot(dx, dyUp) / shoulderWidth;
        if (torsoLenRatio < 1.15) {
          targetTorsoX = clamp((1.15 - torsoLenRatio) * 0.85, 0, 0.45);
        }
      }

      // Head tilt
      if (nose.v >= 0.25 && hasShoulders) {
        const hdx = nose.x - shMidX;
        const hdyUp = Math.max(0.05, shMidY - nose.y);
        const headLean = Math.atan2(hdx, hdyUp);
        targetHeadZ = clamp(-headLean * 0.85 - targetTorsoZ * 0.45, -0.55, 0.55);
      }

      // Left arm (screen left, indices: 1 shoulder -> 3 elbow -> 5 wrist)
      if (ls.v >= 0.2 && le.v >= 0.18) {
        const uDx = le.x - ls.x;
        const uDyUp = ls.y - le.y; // + when elbow is ABOVE shoulder
        const upperWorldZ = Math.atan2(uDx, -uDyUp);
        targetLShZ = upperWorldZ - targetTorsoZ;

        // Forward reach foreshortening
        const upperLenRatio = Math.hypot(uDx, uDyUp) / shoulderWidth;
        if (upperLenRatio < 0.72) {
          targetLShX = clamp(-(0.72 - upperLenRatio) * 1.65, -1.15, 0);
        }

        if (lw.v >= 0.16) {
          const fDx = lw.x - le.x;
          const fDyUp = le.y - lw.y;
          if (Math.hypot(fDx, fDyUp) > 0.025) {
            const foreWorldZ = Math.atan2(fDx, -fDyUp);
            targetLElZ = clamp(shortestAngleDiff(foreWorldZ, upperWorldZ), -2.4, 2.4);
          }
        }
      }

      // Right arm (screen right, indices: 2 shoulder -> 4 elbow -> 6 wrist)
      if (rs.v >= 0.2 && re.v >= 0.18) {
        const uDx = re.x - rs.x;
        const uDyUp = rs.y - re.y;
        const upperWorldZ = Math.atan2(uDx, -uDyUp);
        targetRShZ = upperWorldZ - targetTorsoZ;

        const upperLenRatio = Math.hypot(uDx, uDyUp) / shoulderWidth;
        if (upperLenRatio < 0.72) {
          targetRShX = clamp(-(0.72 - upperLenRatio) * 1.65, -1.15, 0);
        }

        if (rw.v >= 0.16) {
          const fDx = rw.x - re.x;
          const fDyUp = re.y - rw.y;
          if (Math.hypot(fDx, fDyUp) > 0.025) {
            const foreWorldZ = Math.atan2(fDx, -fDyUp);
            targetRElZ = clamp(shortestAngleDiff(foreWorldZ, upperWorldZ), -2.4, 2.4);
          }
        }
      }

      // Legs & Crouch / Knee lift / Jump height
      let crouchDepth = 0;
      if (hasHips && lk.v >= 0.15) {
        const lDx = lk.x - lh.x;
        const lDyDown = lk.y - lh.y;
        targetLHipZ = clamp(Math.atan2(lDx, Math.max(0.05, lDyDown)), -0.95, 0.65);
        const legRatioL = Math.max(0, lDyDown) / shoulderWidth;
        if (legRatioL < 0.95) {
          const bendL = clamp((0.95 - legRatioL) * 1.4, 0, 1.05);
          targetLHipX = -bendL * 0.85;
          targetLKneeX = bendL * 1.45;
          crouchDepth = Math.max(crouchDepth, bendL * 0.26);
        }
      }
      if (hasHips && rk.v >= 0.15) {
        const rDx = rk.x - rh.x;
        const rDyDown = rk.y - rh.y;
        targetRHipZ = clamp(Math.atan2(rDx, Math.max(0.05, rDyDown)), -0.65, 0.95);
        const legRatioR = Math.max(0, rDyDown) / shoulderWidth;
        if (legRatioR < 0.95) {
          const bendR = clamp((0.95 - legRatioR) * 1.4, 0, 1.05);
          targetRHipX = -bendR * 0.85;
          targetRKneeX = bendR * 1.45;
          crouchDepth = Math.max(crouchDepth, bendR * 0.26);
        }
      }

      // Jump elevation when shoulders rise high in frame
      const jumpLift = shMidY < 0.27 ? clamp((0.27 - shMidY) * 2.6, 0, 0.55) : 0;
      targetHipsY = clamp(0.94 - crouchDepth + jumpLift, 0.55, 1.48);
    } else {
      // Interactive keyboard/mouse or idle groove fallback when no camera connected
      const moveX = input.fallbackMoveX ?? 0;
      const armsUp = input.fallbackArmsUp ?? 0;
      const crouch = input.fallbackCrouch ?? 0;

      if (input.isFrozenPhase) {
        // Hold last pose completely frozen during Freeze phase!
        return;
      }

      const idleBounce = input.isDancingActive ? Math.abs(Math.sin(nowSec * 6.5)) * 0.08 : 0.02 * Math.sin(nowSec * 2.5);
      const sway = input.isDancingActive ? Math.sin(nowSec * 3.25) * 0.16 : 0;

      targetPosX = rig.baseX + moveX * (this.playerCount === 2 ? 0.95 : 1.7);
      targetHipsY = 0.94 - crouch * 0.34 + idleBounce;
      targetTorsoZ = sway * 0.7 - moveX * 0.15;
      targetHeadZ = -sway * 0.4;
      targetLShZ = -0.35 - armsUp * 2.15 + sway * 0.6;
      targetLElZ = armsUp > 0.4 ? -0.2 : -0.75;
      targetRShZ = 0.35 + armsUp * 2.15 + sway * 0.6;
      targetRElZ = armsUp > 0.4 ? 0.2 : 0.75;
      targetLHipX = -crouch * 0.85;
      targetLKneeX = crouch * 1.45;
      targetRHipX = -crouch * 0.85;
      targetRKneeX = crouch * 1.45;
    }

    // Ultra-responsive damping (lambda = 26) for instant, lifelike mirroring!
    const lambda = 26;
    const k = 1 - Math.exp(-lambda * dt);

    rig.curPosX += (targetPosX - rig.curPosX) * k;
    rig.curHipsY += (targetHipsY - rig.curHipsY) * k;
    rig.curTorsoZ += (targetTorsoZ - rig.curTorsoZ) * k;
    rig.curTorsoX += (targetTorsoX - rig.curTorsoX) * k;
    rig.curHeadZ += (targetHeadZ - rig.curHeadZ) * k;

    rig.curLShZ = dampAngle(rig.curLShZ, targetLShZ, lambda, dt);
    rig.curLShX += (targetLShX - rig.curLShX) * k;
    rig.curLElZ = dampAngle(rig.curLElZ, targetLElZ, lambda, dt);

    rig.curRShZ = dampAngle(rig.curRShZ, targetRShZ, lambda, dt);
    rig.curRShX += (targetRShX - rig.curRShX) * k;
    rig.curRElZ = dampAngle(rig.curRElZ, targetRElZ, lambda, dt);

    rig.curLHipZ += (targetLHipZ - rig.curLHipZ) * k;
    rig.curLHipX += (targetLHipX - rig.curLHipX) * k;
    rig.curLKneeX += (targetLKneeX - rig.curLKneeX) * k;

    rig.curRHipZ += (targetRHipZ - rig.curRHipZ) * k;
    rig.curRHipX += (targetRHipX - rig.curRHipX) * k;
    rig.curRKneeX += (targetRKneeX - rig.curRKneeX) * k;

    rig.root.position.x = rig.curPosX;
    rig.hips.position.y = rig.curHipsY;
    rig.torso.rotation.z = rig.curTorsoZ;
    rig.torso.rotation.x = rig.curTorsoX;
    rig.head.rotation.z = rig.curHeadZ;

    rig.leftShoulder.rotation.z = rig.curLShZ;
    rig.leftShoulder.rotation.x = rig.curLShX;
    rig.leftElbow.rotation.z = rig.curLElZ;

    rig.rightShoulder.rotation.z = rig.curRShZ;
    rig.rightShoulder.rotation.x = rig.curRShX;
    rig.rightElbow.rotation.z = rig.curRElZ;

    rig.leftHip.rotation.z = rig.curLHipZ;
    rig.leftHip.rotation.x = rig.curLHipX;
    rig.leftKnee.rotation.x = rig.curLKneeX;

    rig.rightHip.rotation.z = rig.curRHipZ;
    rig.rightHip.rotation.x = rig.curRHipX;
    rig.rightKnee.rotation.x = rig.curRKneeX;

    const lift = Math.max(0, rig.curHipsY - 0.94);
    rig.shadow.scale.setScalar(Math.max(0.55, 1.0 - lift * 0.45));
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
    p1: DancerInputState;
    p2?: DancerInputState;
    beatPulse: number;
    freezeIntensity: number; // 0 = dancing party lights, 1 = frozen icy spotlight
    caughtFlash: number; // 0..1 red alarm flash when caught moving
    nowMs: number;
    dtSec: number;
  }): void {
    if (this.disposed) return;
    const { p1, p2, beatPulse, freezeIntensity, caughtFlash, nowMs, dtSec } = params;
    this.scaler.recordFrame(dtSec * 1000);
    const nowSec = nowMs / 1000;

    // 1. Update articulated 3D dancers in real time!
    this.applyLiveSkeletonToRig(this.rigP1, p1, nowSec, dtSec);
    if (this.rigP2 && this.rigP2.root.visible) {
      this.applyLiveSkeletonToRig(this.rigP2, p2 ?? p1, nowSec, dtSec);
    }

    // 2. Disco ball & stage lighting mood (Party Groove vs Icy Freeze!)
    if (freezeIntensity < 0.5) {
      this.discoBall.rotation.y += dtSec * 1.45;
    }

    const mode: 'alarm' | 'freeze' | 'dance' =
      caughtFlash > 0.05 ? 'alarm' : freezeIntensity > 0.35 ? 'freeze' : 'dance';
    const beatEnergy = beatPulse % 2 === 0 ? 1 : 0.45;

    if (
      mode === 'alarm' ||
      mode !== this.lastFloorMode ||
      (mode === 'dance' && beatPulse !== this.lastFloorBeat)
    ) {
      this.lastFloorMode = mode;
      this.lastFloorBeat = beatPulse;
      for (let i = 0; i < this.floorTiles.length; i++) {
        const tile = this.floorTiles[i];
        if (mode === 'alarm') {
          tile.mat.color.setHex(0xef4444);
          tile.mat.emissive.setHex(0xef4444);
          tile.mat.emissiveIntensity = 0.65 * caughtFlash + 0.25;
        } else if (mode === 'freeze') {
          tile.mat.color.setHex(0xbae6fd);
          tile.mat.emissive.setHex(0x38bdf8);
          tile.mat.emissiveIntensity = 0.55;
        } else {
          tile.mat.color.setHex(tile.baseColorHex);
          tile.mat.emissive.setHex(tile.baseColorHex);
          const wave = ((tile.row + tile.col + beatPulse) % 3 === 0 ? 0.85 : 0.28) * beatEnergy;
          tile.mat.emissiveIntensity = 0.22 + wave;
        }
      }
    }

    if (mode !== this.lastRingMode) {
      this.lastRingMode = mode;
      if (mode === 'alarm') {
        this.stageRingMat.color.setHex(0xef4444);
        this.stageRingMat.emissive.setHex(0xef4444);
      } else if (mode === 'freeze') {
        this.stageRingMat.color.setHex(0x7dd3fc);
        this.stageRingMat.emissive.setHex(0x38bdf8);
      } else {
        this.stageRingMat.color.setHex(0xfacc15);
        this.stageRingMat.emissive.setHex(0xfacc15);
      }
    }

    // Spotlight cones sway with music, lock onto icy white-blue on freeze
    const spotMode: 'alarm' | 'freeze' | 'dance' =
      caughtFlash >= 0.1 ? 'alarm' : freezeIntensity >= 0.35 ? 'freeze' : 'dance';
    if (spotMode === 'dance' || spotMode !== this.lastSpotlightMode) {
      this.lastSpotlightMode = spotMode;
      for (let i = 0; i < this.spotlightCones.length; i++) {
        const cone = this.spotlightCones[i];
        const mat = this.spotlightMats[i];
        if (spotMode === 'dance') {
          const base = i === 0 ? 0.32 : i === 1 ? -0.32 : 0;
          cone.rotation.z = base + Math.sin(nowSec * 2.4 + i * 2) * 0.18;
          mat.opacity = 0.12 + beatEnergy * 0.06;
          mat.color.setHex(i === 0 ? 0x38bdf8 : i === 1 ? 0xf472b6 : 0xfacc15);
        } else if (spotMode === 'alarm') {
          mat.color.setHex(0xef4444);
          mat.opacity = 0.28;
        } else {
          mat.color.setHex(0xe0f2fe);
          mat.opacity = 0.2;
        }
      }
    }

    // Speaker woofer beat thump
    const wooferScale =
      freezeIntensity > 0.35 ? 1 : 1 + Math.max(0, Math.sin(nowSec * 12.5)) * 0.12;
    for (let i = 0; i < this.speakerWoofers.length; i++) {
      this.speakerWoofers[i].scale.set(wooferScale, wooferScale, 1);
    }

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.onContextLost) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    }

    this.trackedGeos.forEach((g) => g.dispose());
    this.trackedMats.forEach((m) => m.dispose());
    this.trackedTex.forEach((t) => t.dispose());
    this.trackedGeos = [];
    this.trackedMats = [];
    this.trackedTex = [];

    this.envRT?.dispose();
    this.pmremGen?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
