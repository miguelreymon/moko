import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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

const _tmpMatrix = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler();
const _tmpRayOrigin = new THREE.Vector3();
const _tmpRayDir = new THREE.Vector3();
const _tmpColor = new THREE.Color();

export const MAZE_CELL_SIZE = 2.0;

export interface MazeGridCell {
  col: number;
  row: number;
}

export interface MazeStarState {
  id: number;
  col: number;
  row: number;
  x: number;
  z: number;
  collected: boolean;
}

export interface MazeSlimeState {
  id: number;
  x: number;
  z: number;
  dir: number;
}

export interface MazePlayerVisual {
  visible: boolean;
  x: number;
  z: number;
  facing: number;
  speedRatio: number;
  bounceBoost: number;
}

export interface MazeWorldLayout {
  cols: number;
  rows: number;
  /** 1 = solid hedge wall, 0 = walkable path */
  walls: number[][];
  exitCol: number;
  exitRow: number;
  keyCol: number | null;
  keyRow: number | null;
  stars: MazeStarState[];
}

interface PlayerRig {
  group: THREE.Group;
  bodyMesh: THREE.Mesh;
  footL: THREE.Mesh;
  footR: THREE.Mesh;
  shadowMesh: THREE.Mesh;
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

function makeMeadowFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#65C466';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#72CE6B' : '#5BBF5D';
        ctx.fillRect(x * 64, y * 64, 64, 64);
      }
    }
    // Subtle sunlit grass blades
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    for (let i = 0; i < 160; i++) {
      const px = (i * 197 + (i % 7) * 31) % 512;
      const py = (i * 113 + (i % 11) * 23) % 512;
      ctx.fillRect(px, py, 3, 7);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCobblePathTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FDE68A';
    ctx.fillRect(0, 0, 256, 256);

    const stones = [
      { x: 14, y: 14, w: 106, h: 96, c: '#FEF3C7' },
      { x: 132, y: 14, w: 110, h: 104, c: '#FCD34D' },
      { x: 14, y: 122, w: 112, h: 120, c: '#FDE047' },
      { x: 138, y: 130, w: 104, h: 112, c: '#FEF08A' },
    ];
    for (const s of stones) {
      ctx.fillStyle = s.c;
      ctx.beginPath();
      ctx.roundRect(s.x, s.y, s.w, s.h, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(180, 120, 30, 0.25)';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHedgeLeafTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#22A84A';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 220; i++) {
      const px = (i * 97 + (i % 13) * 19) % 256;
      const py = (i * 61 + (i % 17) * 29) % 256;
      const r = 10 + (i % 10);
      ctx.fillStyle =
        i % 3 === 0 ? '#34D35F' : i % 3 === 1 ? '#168E3C' : '#4ADE80';
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildMokoPlayerRig(
  bodyColor: number,
  bellyColor: number,
  spikeColor: number,
  shoeColor: number,
): PlayerRig {
  const group = new THREE.Group();

  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0f172a,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(new THREE.CircleGeometry(0.56, 20), shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.03;
  group.add(shadowMesh);

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.62;
  group.add(bodyGroup);

  const bodyMat = createCartoonMaterial({
    color: bodyColor,
    roughness: 0.34,
    metalness: 0.05,
  });
  const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.48, 20, 16), bodyMat);
  bodyMesh.scale.set(1.0, 0.96, 0.94);
  bodyMesh.castShadow = true;
  bodyGroup.add(bodyMesh);

  // Cute pale tummy patch
  const bellyMat = createCartoonMaterial({
    color: bellyColor,
    roughness: 0.45,
    metalness: 0.02,
  });
  const bellyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 14), bellyMat);
  bellyMesh.position.set(0, -0.06, 0.25);
  bellyMesh.scale.set(0.95, 0.85, 0.55);
  bodyMesh.add(bellyMesh);

  // Crown Moko spikes on top/back of head
  const spikeMat = createCartoonMaterial({
    color: spikeColor,
    roughness: 0.32,
    metalness: 0.06,
  });
  const spikeGeo = new THREE.ConeGeometry(0.14, 0.34, 8);
  const spikeSpecs: [number, number, number, number, number][] = [
    [0, 0.5, -0.04, -0.18, 0],
    [-0.22, 0.44, -0.1, -0.25, 0.38],
    [0.22, 0.44, -0.1, -0.25, -0.38],
    [0, 0.28, -0.36, -0.95, 0],
  ];
  for (const [sx, sy, sz, rx, rz] of spikeSpecs) {
    const sp = new THREE.Mesh(spikeGeo, spikeMat);
    sp.position.set(sx, sy, sz);
    sp.rotation.set(rx, 0, rz);
    bodyMesh.add(sp);
  }

  // Expressive eyes facing +Z
  const eyeWhiteMat = createCartoonMaterial({
    color: 0xffffff,
    roughness: 0.2,
    metalness: 0,
  });
  const pupilMat = createCartoonMaterial({
    color: 0x0f172a,
    roughness: 0.15,
    metalness: 0,
  });
  const eyeGeo = new THREE.SphereGeometry(0.115, 12, 10);
  const pupilGeo = new THREE.SphereGeometry(0.065, 10, 8);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeWhiteMat);
    eye.position.set(side * 0.16, 0.1, 0.4);
    eye.scale.set(0.92, 1.18, 0.55);
    bodyMesh.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 0.16, 0.1, 0.46);
    pupil.scale.set(0.9, 1.15, 0.55);
    bodyMesh.add(pupil);
  }

  // Rosy cheeks
  const cheekMat = createCartoonMaterial({
    color: 0xfb7185,
    roughness: 0.5,
    metalness: 0,
  });
  const cheekGeo = new THREE.SphereGeometry(0.07, 10, 8);
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(cheekGeo, cheekMat);
    cheek.position.set(side * 0.27, -0.02, 0.36);
    cheek.scale.set(1.1, 0.72, 0.4);
    bodyMesh.add(cheek);
  }

  // Little bouncy shoes
  const shoeMat = createCartoonMaterial({
    color: shoeColor,
    roughness: 0.45,
    metalness: 0.05,
  });
  const shoeGeo = new THREE.SphereGeometry(0.15, 12, 10);
  const footL = new THREE.Mesh(shoeGeo, shoeMat);
  footL.scale.set(0.95, 0.7, 1.35);
  footL.position.set(-0.2, 0.14, 0.06);
  group.add(footL);

  const footR = new THREE.Mesh(shoeGeo, shoeMat);
  footR.scale.set(0.95, 0.7, 1.35);
  footR.position.set(0.2, 0.14, 0.06);
  group.add(footR);

  return { group, bodyMesh, footL, footR, shadowMesh };
}

function createStarShapeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const outer = 0.42;
  const inner = 0.19;
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

export class MazeWorld3D {
  private container: HTMLElement;
  private config: ThreeRenderConfig;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private scaler: AdaptiveResolutionScaler;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private onContextLostCb?: () => void;

  private mazeGroup = new THREE.Group();
  private decorGroup = new THREE.Group();
  private player1: PlayerRig;
  private player2: PlayerRig;

  private starMeshes: THREE.Group[] = [];
  private keyGroup: THREE.Group;
  private keyVisible = false;

  private portalGroup: THREE.Group;
  private portalSwirlMesh: THREE.Mesh;
  private portalLockMesh: THREE.Mesh;
  private portalSwirlMat: THREE.MeshBasicMaterial;
  private portalX = 0;
  private portalZ = 0;
  private portalUnlocked = true;

  private slimeRigs: { group: THREE.Group; body: THREE.Mesh }[] = [];

  private cursorBeaconGroup: THREE.Group;
  private cursorBeaconMat: THREE.MeshBasicMaterial;
  private hintDots: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private hintPathWorld: { x: number; z: number }[] = [];

  private particles: BurstParticle[] = [];
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private camCols = 5;
  private camRows = 5;
  private boardOffsetX = 0;
  private boardOffsetZ = 0;
  private simTime = 0;

  private disposableMaterials: THREE.Material[] = [];
  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableTextures: THREE.Texture[] = [];

  constructor(container: HTMLElement, onContextLost?: () => void) {
    this.container = container;
    this.onContextLostCb = onContextLost;
    this.config = getThreeRenderConfig();

    const width = Math.max(320, container.clientWidth || 1280);
    const height = Math.max(240, container.clientHeight || 720);

    this.renderer = createSafeWebGLRenderer({
      antialias: this.config.antialias,
      powerPreference: this.config.tier === 'tv-low' ? 'low-power' : 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = this.config.useACES
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = this.config.useACES ? 1.08 : 1.0;
    this.renderer.shadowMap.enabled = this.config.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scaler = new AdaptiveResolutionScaler(this.renderer, this.config.pixelRatio);
    const sz = computeCappedRenderSize(
      width,
      height,
      this.config.maxInternalWidth,
      this.config.maxInternalHeight,
    );
    this.renderer.setPixelRatio(this.config.pixelRatio);
    this.renderer.setSize(sz.width, sz.height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7dd3fc);
    this.scene.fog = new THREE.FogExp2(0x93c5fd, 0.012);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 120);
    this.camera.position.set(0, 14, 11);
    this.camera.lookAt(0, 0, 0);

    if (this.config.useEnvMap) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envRT = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRT.texture;
      roomEnv.dispose();
      pmrem.dispose();
    }

    // Sunny outdoor lighting
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x3f8f47, 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.35);
    sun.position.set(8, 18, 10);
    if (this.config.shadows) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.near = 2;
      sun.shadow.camera.far = 48;
      sun.shadow.camera.left = -14;
      sun.shadow.camera.right = 14;
      sun.shadow.camera.top = 14;
      sun.shadow.camera.bottom = -14;
      sun.shadow.bias = -0.0005;
    }
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xbae6fd, 0.45);
    fill.position.set(-10, 9, -8);
    this.scene.add(fill);

    // Wide sunny grass meadow backdrop
    const meadowTex = makeMeadowFloorTexture();
    this.disposableTextures.push(meadowTex);
    const meadowGeo = new THREE.PlaneGeometry(80, 80);
    const meadowMat = createCartoonMaterial({
      map: meadowTex,
      roughness: 0.9,
      metalness: 0,
    });
    this.disposableGeometries.push(meadowGeo);
    this.disposableMaterials.push(meadowMat);
    const meadowMesh = new THREE.Mesh(meadowGeo, meadowMat);
    meadowMesh.rotation.x = -Math.PI / 2;
    meadowMesh.position.y = -0.04;
    meadowMesh.receiveShadow = true;
    this.scene.add(meadowMesh);

    this.scene.add(this.decorGroup);
    this.buildMeadowPerimeterProps();
    this.scene.add(this.mazeGroup);

    // Players
    this.player1 = buildMokoPlayerRig(0x0ea5e9, 0xe0f2fe, 0x0284c7, 0xf59e0b);
    this.scene.add(this.player1.group);

    this.player2 = buildMokoPlayerRig(0xf43f5e, 0xffe4e6, 0xe11d48, 0xfacc15);
    this.player2.group.visible = false;
    this.scene.add(this.player2.group);

    // Golden Key rig
    this.keyGroup = this.buildKeyRig();
    this.keyGroup.visible = false;
    this.scene.add(this.keyGroup);

    // Rainbow Exit Portal rig
    const portalBuilt = this.buildPortalRig();
    this.portalGroup = portalBuilt.group;
    this.portalSwirlMesh = portalBuilt.swirl;
    this.portalLockMesh = portalBuilt.lockMesh;
    this.portalSwirlMat = portalBuilt.swirlMat;
    this.scene.add(this.portalGroup);

    // Firefly Steering Beacon
    this.cursorBeaconGroup = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.32, 0.48, 24);
    this.cursorBeaconMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.disposableGeometries.push(ringGeo);
    this.disposableMaterials.push(this.cursorBeaconMat);
    const ringMesh = new THREE.Mesh(ringGeo, this.cursorBeaconMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.05;
    this.cursorBeaconGroup.add(ringMesh);
    this.cursorBeaconGroup.visible = false;
    this.scene.add(this.cursorBeaconGroup);

    // Hint breadcrumb dots pool (up to 28 stepping stones)
    const dotGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.05, 14);
    this.disposableGeometries.push(dotGeo);
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.88,
      });
      this.disposableMaterials.push(mat);
      const mesh = new THREE.Mesh(dotGeo, mat);
      mesh.position.y = 0.04;
      mesh.visible = false;
      this.scene.add(mesh);
      this.hintDots.push({ mesh, mat });
    }

    // Particle burst pool
    const pGeo = new THREE.OctahedronGeometry(0.14, 0);
    this.disposableGeometries.push(pGeo);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
      this.disposableMaterials.push(mat);
      const mesh = new THREE.Mesh(pGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        rotSpeed: 4,
        life: 0,
        maxLife: 0.65,
      });
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', this.handleWindowResize);
    }
    this.resize();
  }

  private handleWindowResize = () => {
    if (!this.disposed) this.resize();
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLostCb?.();
  };

  private buildMeadowPerimeterProps(): void {
    const trunkMat = createCartoonMaterial({ color: 0x92400e, roughness: 0.85 });
    const leafMat1 = createCartoonMaterial({ color: 0x22c55e, roughness: 0.72 });
    const leafMat2 = createCartoonMaterial({ color: 0x16a34a, roughness: 0.72 });
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.3, 1.3, 8);
    const coneGeo = new THREE.ConeGeometry(0.95, 1.9, 9);
    const bushGeo = new THREE.SphereGeometry(0.85, 12, 10);
    this.disposableMaterials.push(trunkMat, leafMat1, leafMat2);
    this.disposableGeometries.push(trunkGeo, coneGeo, bushGeo);

    const treePositions: [number, number, number][] = [
      [-13.5, -10.5, 1.1],
      [-14.5, -2.5, 0.95],
      [-13.8, 6.5, 1.05],
      [13.5, -10.5, 1.15],
      [14.5, -1.5, 0.92],
      [13.8, 7.2, 1.05],
      [-7.5, -12.5, 1.2],
      [7.8, -12.2, 1.1],
      [0, -13.2, 1.25],
    ];
    for (let i = 0; i < treePositions.length; i++) {
      const [tx, tz, sc] = treePositions[i];
      const tree = new THREE.Group();
      tree.position.set(tx, 0, tz);
      tree.scale.setScalar(sc);
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 0.65;
      tree.add(trunk);

      const crown = new THREE.Mesh(coneGeo, i % 2 === 0 ? leafMat1 : leafMat2);
      crown.position.y = 1.95;
      crown.castShadow = true;
      tree.add(crown);

      const bush = new THREE.Mesh(bushGeo, i % 2 === 0 ? leafMat2 : leafMat1);
      bush.position.set(1.1, 0.55, 0.7);
      bush.scale.set(1.0, 0.78, 1.0);
      tree.add(bush);
      this.decorGroup.add(tree);
    }
    freezeStaticHierarchy(this.decorGroup);
  }

  private buildKeyRig(): THREE.Group {
    const g = new THREE.Group();
    const goldMat = createCartoonMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
      roughness: 0.22,
      metalness: 0.55,
    });
    this.disposableMaterials.push(goldMat);

    const bowGeo = new THREE.TorusGeometry(0.24, 0.075, 10, 20);
    const shaftGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.58, 10);
    const toothGeo = new THREE.BoxGeometry(0.18, 0.09, 0.09);
    this.disposableGeometries.push(bowGeo, shaftGeo, toothGeo);

    const bow = new THREE.Mesh(bowGeo, goldMat);
    bow.position.y = 0.26;
    g.add(bow);

    const shaft = new THREE.Mesh(shaftGeo, goldMat);
    shaft.position.y = -0.14;
    g.add(shaft);

    const t1 = new THREE.Mesh(toothGeo, goldMat);
    t1.position.set(0.11, -0.32, 0);
    g.add(t1);

    const t2 = new THREE.Mesh(toothGeo, goldMat);
    t2.position.set(0.09, -0.2, 0);
    g.add(t2);

    return g;
  }

  private buildPortalRig(): {
    group: THREE.Group;
    swirl: THREE.Mesh;
    lockMesh: THREE.Mesh;
    swirlMat: THREE.MeshBasicMaterial;
  } {
    const group = new THREE.Group();
    const rainbowColors = [0xef4444, 0xf97316, 0xfacc15, 0x22c55e, 0x38bdf8, 0xa855f7];
    const radii = [0.84, 0.77, 0.7, 0.63, 0.56, 0.49];

    for (let i = 0; i < rainbowColors.length; i++) {
      const torusGeo = new THREE.TorusGeometry(radii[i], 0.042, 10, 28, Math.PI);
      const torusMat = createCartoonMaterial({
        color: rainbowColors[i],
        emissive: rainbowColors[i],
        emissiveIntensity: 0.28,
        roughness: 0.25,
      });
      this.disposableGeometries.push(torusGeo);
      this.disposableMaterials.push(torusMat);
      const arch = new THREE.Mesh(torusGeo, torusMat);
      arch.position.y = 0.05;
      group.add(arch);
    }

    const swirlGeo = new THREE.CircleGeometry(0.47, 24, 0, Math.PI);
    const swirlMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.disposableGeometries.push(swirlGeo);
    this.disposableMaterials.push(swirlMat);
    const swirl = new THREE.Mesh(swirlGeo, swirlMat);
    swirl.position.y = 0.05;
    group.add(swirl);

    // Friendly golden padlock indicator when locked
    const lockGeo = new THREE.BoxGeometry(0.36, 0.34, 0.16);
    const lockMat = createCartoonMaterial({
      color: 0xf59e0b,
      emissive: 0x92400e,
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.4,
    });
    this.disposableGeometries.push(lockGeo);
    this.disposableMaterials.push(lockMat);
    const lockMesh = new THREE.Mesh(lockGeo, lockMat);
    lockMesh.position.set(0, 0.52, 0.12);
    group.add(lockMesh);

    const padGeo = new THREE.CircleGeometry(0.76, 24);
    const padMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.disposableGeometries.push(padGeo);
    this.disposableMaterials.push(padMat);
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.025;
    group.add(pad);

    return { group, swirl, lockMesh, swirlMat };
  }

  public gridToWorld(col: number, row: number): { x: number; z: number } {
    return {
      x: (col - (this.camCols - 1) * 0.5) * MAZE_CELL_SIZE,
      z: (row - (this.camRows - 1) * 0.5) * MAZE_CELL_SIZE,
    };
  }

  public worldToGrid(x: number, z: number): MazeGridCell {
    const col = Math.round(x / MAZE_CELL_SIZE + (this.camCols - 1) * 0.5);
    const row = Math.round(z / MAZE_CELL_SIZE + (this.camRows - 1) * 0.5);
    return {
      col: Math.max(0, Math.min(this.camCols - 1, col)),
      row: Math.max(0, Math.min(this.camRows - 1, row)),
    };
  }

  public screenToWorldXZ(ndcX: number, ndcY: number): { x: number; z: number } | null {
    _tmpRayOrigin.set(ndcX, ndcY, 0.5).unproject(this.camera);
    _tmpRayDir.copy(_tmpRayOrigin).sub(this.camera.position).normalize();
    if (Math.abs(_tmpRayDir.y) < 0.001) return null;
    const t = -this.camera.position.y / _tmpRayDir.y;
    if (t <= 0) return null;
    return {
      x: this.camera.position.x + _tmpRayDir.x * t,
      z: this.camera.position.z + _tmpRayDir.z * t,
    };
  }

  private clearGroupChildren(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !this.disposableGeometries.includes(mesh.geometry)) {
          mesh.geometry.dispose();
        }
        if (mesh.material) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            if (!this.disposableMaterials.includes(m)) {
              m.dispose();
            }
          }
        }
      });
    }
  }

  public buildMazeLayout(layout: MazeWorldLayout, slimeCount: number): void {
    this.camCols = layout.cols;
    this.camRows = layout.rows;
    this.boardOffsetX = ((layout.cols - 1) * 0.5) * MAZE_CELL_SIZE;
    this.boardOffsetZ = ((layout.rows - 1) * 0.5) * MAZE_CELL_SIZE;

    this.clearGroupChildren(this.mazeGroup);
    this.starMeshes = [];
    for (const sr of this.slimeRigs) {
      this.scene.remove(sr.group);
    }
    this.slimeRigs = [];

    // 1. Cobblestone maze floor board
    const boardW = layout.cols * MAZE_CELL_SIZE + 0.6;
    const boardD = layout.rows * MAZE_CELL_SIZE + 0.6;
    const cobbleTex = makeCobblePathTexture();
    cobbleTex.wrapS = THREE.RepeatWrapping;
    cobbleTex.wrapT = THREE.RepeatWrapping;
    cobbleTex.repeat.set(layout.cols, layout.rows);
    const maxAniso = getMaxTextureAnisotropy(this.renderer);
    cobbleTex.anisotropy = maxAniso;

    const floorGeo = new THREE.BoxGeometry(boardW, 0.2, boardD);
    const floorMat = createCartoonMaterial({
      map: cobbleTex,
      roughness: 0.8,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.position.set(0, -0.1, 0);
    floorMesh.receiveShadow = true;
    this.mazeGroup.add(floorMesh);

    // Wooden / golden stone perimeter trim
    const trimGeo = new THREE.BoxGeometry(boardW + 0.5, 0.24, boardD + 0.5);
    const trimMat = createCartoonMaterial({
      color: 0xd97706,
      roughness: 0.65,
      metalness: 0.06,
    });
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.position.set(0, -0.14, 0);
    this.mazeGroup.add(trimMesh);

    // 2. Count walls + build InstancedMesh for lush green hedges & flower blossoms!
    const wallCells: { x: number; z: number; col: number; row: number }[] = [];
    for (let r = 0; r < layout.rows; r++) {
      for (let c = 0; c < layout.cols; c++) {
        if (layout.walls[r][c] === 1) {
          const pos = this.gridToWorld(c, r);
          wallCells.push({ x: pos.x, z: pos.z, col: c, row: r });
        }
      }
    }

    if (wallCells.length > 0) {
      const hedgeTex = makeHedgeLeafTexture();
      const wallH = 1.24;
      const wallBaseGeo = new THREE.BoxGeometry(
        MAZE_CELL_SIZE * 0.96,
        wallH,
        MAZE_CELL_SIZE * 0.96,
      );
      const wallMat = createCartoonMaterial({
        map: hedgeTex,
        color: 0x22c55e,
        roughness: 0.72,
        metalness: 0.02,
      });

      const hedgeInst = new THREE.InstancedMesh(wallBaseGeo, wallMat, wallCells.length);
      hedgeInst.castShadow = this.config.shadows;
      hedgeInst.receiveShadow = true;

      // Soft puffy hedge top cap
      const capGeo = new THREE.SphereGeometry(MAZE_CELL_SIZE * 0.44, 10, 8);
      const capMat = createCartoonMaterial({
        color: 0x4ade80,
        roughness: 0.75,
        metalness: 0.02,
      });
      const capInst = new THREE.InstancedMesh(capGeo, capMat, wallCells.length);

      // Decorative flowers on alternating hedge tops
      const flowerGeo = new THREE.CylinderGeometry(0.16, 0.08, 0.14, 7);
      const flowerMat = createCartoonMaterial({
        color: 0xffffff,
        roughness: 0.4,
      });
      const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, wallCells.length);
      const flowerPalette = [0xf43f5e, 0xfacc15, 0xfb923c, 0xc084fc, 0xfef08a];

      _tmpQuat.identity();
      for (let i = 0; i < wallCells.length; i++) {
        const w = wallCells[i];
        _tmpPos.set(w.x, wallH * 0.5, w.z);
        _tmpScale.set(1, 1, 1);
        _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
        hedgeInst.setMatrixAt(i, _tmpMatrix);

        _tmpPos.set(w.x, wallH * 0.88, w.z);
        _tmpScale.set(1.04, 0.48, 1.04);
        _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
        capInst.setMatrixAt(i, _tmpMatrix);

        const fx = ((w.col * 7 + w.row * 13) % 5 - 2) * 0.2;
        const fz = ((w.col * 11 + w.row * 3) % 5 - 2) * 0.2;
        _tmpPos.set(w.x + fx, wallH + 0.14, w.z + fz);
        const showFlower = (w.col + w.row) % 2 === 0 ? 1 : 0.001;
        _tmpScale.setScalar(showFlower);
        _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
        flowerInst.setMatrixAt(i, _tmpMatrix);
        _tmpColor.setHex(flowerPalette[(w.col * 3 + w.row) % flowerPalette.length]);
        flowerInst.setColorAt(i, _tmpColor);
      }
      hedgeInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      flowerInst.instanceMatrix.needsUpdate = true;
      if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;

      this.mazeGroup.add(hedgeInst);
      this.mazeGroup.add(capInst);
      this.mazeGroup.add(flowerInst);
    }

    freezeStaticHierarchy(this.mazeGroup);

    // 3. Collectibles (Golden Stars)
    const starGeo = createStarShapeGeometry();
    const starMat = createCartoonMaterial({
      color: 0xfacc15,
      emissive: 0xeab308,
      emissiveIntensity: 0.42,
      roughness: 0.2,
      metalness: 0.45,
    });
    const ringGeo = new THREE.RingGeometry(0.32, 0.42, 16);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const s of layout.stars) {
      const sg = new THREE.Group();
      sg.position.set(s.x, 0, s.z);
      const starMesh = new THREE.Mesh(starGeo, starMat);
      starMesh.position.y = 0.72;
      sg.add(starMesh);

      const glowRing = new THREE.Mesh(ringGeo, ringMat);
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.03;
      sg.add(glowRing);

      this.mazeGroup.add(sg);
      this.starMeshes.push(sg);
    }

    // 4. Key position
    if (layout.keyCol !== null && layout.keyRow !== null) {
      const kp = this.gridToWorld(layout.keyCol, layout.keyRow);
      this.keyGroup.position.set(kp.x, 0.78, kp.z);
      this.keyVisible = true;
      this.keyGroup.visible = true;
      this.portalUnlocked = false;
    } else {
      this.keyVisible = false;
      this.keyGroup.visible = false;
      this.portalUnlocked = true;
    }

    // 5. Exit Portal position
    const ep = this.gridToWorld(layout.exitCol, layout.exitRow);
    this.portalX = ep.x;
    this.portalZ = ep.z;
    this.portalGroup.position.set(ep.x, 0, ep.z);

    // 6. Friendly Sleepy Bouncer Slimes (Level 3+)
    const slimeMat = createCartoonMaterial({
      color: 0xa855f7,
      emissive: 0x7e22ce,
      emissiveIntensity: 0.2,
      roughness: 0.3,
    });
    const slimeBodyGeo = new THREE.SphereGeometry(0.42, 16, 12);
    const slimeEyeGeo = new THREE.SphereGeometry(0.09, 10, 8);
    const slimeWhiteMat = createCartoonMaterial({ color: 0xffffff, roughness: 0.2 });
    const slimePupilGeo = new THREE.SphereGeometry(0.045, 8, 6);
    const slimePupilMat = createCartoonMaterial({ color: 0x0f172a, roughness: 0.2 });

    for (let i = 0; i < slimeCount; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(slimeBodyGeo, slimeMat);
      body.position.y = 0.38;
      body.scale.set(1.1, 0.78, 1.1);
      g.add(body);
      for (const side of [-1, 1]) {
        const ew = new THREE.Mesh(slimeEyeGeo, slimeWhiteMat);
        ew.position.set(side * 0.14, 0.12, 0.32);
        body.add(ew);
        const epu = new THREE.Mesh(slimePupilGeo, slimePupilMat);
        epu.position.set(side * 0.14, 0.12, 0.39);
        body.add(epu);
      }
      this.scene.add(g);
      this.slimeRigs.push({ group: g, body });
    }

    // Frame elevated tilted-top-down camera smoothly to fit full maze
    this.updateCameraFraming();
  }

  private updateCameraFraming(): void {
    const aspect = this.camera.aspect || 16 / 9;
    const spanX = this.camCols * MAZE_CELL_SIZE + 2.4;
    const spanZ = this.camRows * MAZE_CELL_SIZE + 2.4;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    const distZ = spanZ / (2 * Math.tan(vFovRad / 2));
    const distX = spanX / (2 * Math.tan(hFovRad / 2));
    const dist = Math.max(distX, distZ) * 1.06;

    const camY = dist * 0.86;
    const camZ = dist * 0.52;
    this.camera.position.set(0, camY, camZ);
    this.camera.lookAt(0, 0, 0.2);
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 14): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.3;
      const angle = (spawned / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 3.0;
      p.vx = Math.cos(angle) * spd;
      p.vy = 2.6 + Math.random() * 3.2;
      p.vz = Math.sin(angle) * spd;
      p.rotSpeed = (Math.random() - 0.5) * 12;
      p.mat.color.setHex(colorHex);
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      spawned++;
    }
  }

  public setHintPath(worldPoints: { x: number; z: number }[]): void {
    this.hintPathWorld = worldPoints;
  }

  public setCursorBeacon(visible: boolean, x: number, z: number, colorHex = 0x38bdf8): void {
    this.cursorBeaconGroup.visible = visible;
    if (visible) {
      this.cursorBeaconGroup.position.set(x, 0, z);
      this.cursorBeaconMat.color.setHex(colorHex);
    }
  }

  public updateFrame(
    dt: number,
    p1: MazePlayerVisual,
    p2: MazePlayerVisual,
    stars: MazeStarState[],
    keyCollected: boolean,
    portalOpen: boolean,
    slimes: MazeSlimeState[],
  ): void {
    if (this.disposed) return;
    this.simTime += dt;

    // Animate players
    const applyRig = (rig: PlayerRig, st: MazePlayerVisual, phaseOffset: number) => {
      rig.group.visible = st.visible;
      if (!st.visible) return;
      rig.group.position.set(st.x, 0, st.z);

      // Smooth shortest-angle yaw rotation
      let diff = st.facing - rig.group.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rig.group.rotation.y += diff * Math.min(1, dt * 14);

      const walkCycle = this.simTime * (6 + st.speedRatio * 8) + phaseOffset;
      const hop = st.speedRatio * Math.abs(Math.sin(walkCycle)) * 0.16 + st.bounceBoost * 0.45;
      rig.bodyMesh.position.y = 0.04 + hop;
      const squash = 1 + st.speedRatio * Math.sin(walkCycle * 2) * 0.05;
      rig.bodyMesh.scale.set(1 / Math.sqrt(squash), 0.96 * squash, 0.94 / Math.sqrt(squash));

      rig.footL.position.z = 0.06 + Math.sin(walkCycle) * 0.14 * st.speedRatio;
      rig.footL.position.y = 0.14 + Math.max(0, Math.cos(walkCycle)) * 0.1 * st.speedRatio;
      rig.footR.position.z = 0.06 - Math.sin(walkCycle) * 0.14 * st.speedRatio;
      rig.footR.position.y = 0.14 + Math.max(0, -Math.cos(walkCycle)) * 0.1 * st.speedRatio;
    };

    applyRig(this.player1, p1, 0);
    applyRig(this.player2, p2, 1.4);

    // Animate Stars
    for (let i = 0; i < this.starMeshes.length; i++) {
      const st = stars[i];
      const sg = this.starMeshes[i];
      if (!st || !sg) continue;
      sg.visible = !st.collected;
      if (!st.collected) {
        const starMesh = sg.children[0];
        if (starMesh) {
          starMesh.rotation.y = this.simTime * 2.4 + i * 0.8;
          starMesh.position.y = 0.68 + Math.sin(this.simTime * 3.4 + i) * 0.12;
        }
      }
    }

    // Animate Key
    this.keyGroup.visible = this.keyVisible && !keyCollected;
    if (this.keyGroup.visible) {
      this.keyGroup.rotation.y = this.simTime * 2.2;
      this.keyGroup.position.y = 0.78 + Math.sin(this.simTime * 3.6) * 0.14;
    }

    // Animate Portal
    this.portalUnlocked = portalOpen;
    this.portalLockMesh.visible = !this.portalUnlocked;
    this.portalSwirlMat.color.setHex(this.portalUnlocked ? 0x38bdf8 : 0x94a3b8);
    this.portalSwirlMat.opacity = this.portalUnlocked
      ? 0.72 + Math.sin(this.simTime * 5) * 0.18
      : 0.35;
    this.portalSwirlMesh.scale.setScalar(
      this.portalUnlocked ? 1 + Math.sin(this.simTime * 4) * 0.06 : 0.9,
    );

    // Animate Slimes
    for (let i = 0; i < this.slimeRigs.length; i++) {
      const rig = this.slimeRigs[i];
      const st = slimes[i];
      if (!st) {
        rig.group.visible = false;
        continue;
      }
      rig.group.visible = true;
      rig.group.position.set(st.x, 0, st.z);
      rig.group.rotation.y = st.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      const squish = 1 + Math.sin(this.simTime * 6 + i) * 0.1;
      rig.body.scale.set(1.1 * squish, 0.78 / squish, 1.1 * squish);
    }

    // Animate Steering Beacon
    if (this.cursorBeaconGroup.visible) {
      const s = 0.92 + Math.sin(this.simTime * 7) * 0.12;
      this.cursorBeaconGroup.scale.setScalar(s);
    }

    // Animate Hint Breadcrumb Dots
    for (let i = 0; i < this.hintDots.length; i++) {
      const hd = this.hintDots[i];
      const pt = this.hintPathWorld[i];
      if (!pt) {
        hd.mesh.visible = false;
        continue;
      }
      hd.mesh.visible = true;
      hd.mesh.position.set(pt.x, 0.045, pt.z);
      const pulse = 0.65 + 0.35 * Math.sin(this.simTime * 5.5 - i * 0.6);
      hd.mesh.scale.setScalar(pulse);
      hd.mat.opacity = 0.55 + 0.35 * pulse;
    }

    // Update particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 9.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += p.rotSpeed * dt;
      p.mesh.rotation.y += p.rotSpeed * dt;
      const sc = Math.max(0.05, 1 - p.life / p.maxLife);
      p.mesh.scale.setScalar(sc);
    }

    this.scaler.recordFrame(dt * 1000);
    this.renderer.render(this.scene, this.camera);
  }

  public resize(): void {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || 1280);
    const height = Math.max(240, this.container.clientHeight || 720);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.updateCameraFraming();
    const sz = computeCappedRenderSize(
      width,
      height,
      this.config.maxInternalWidth,
      this.config.maxInternalHeight,
    );
    this.renderer.setSize(sz.width, sz.height, false);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleWindowResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.clearGroupChildren(this.mazeGroup);
    this.clearGroupChildren(this.decorGroup);

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material.dispose();
      }
    });
    for (const g of this.disposableGeometries) g.dispose();
    for (const m of this.disposableMaterials) m.dispose();
    for (const t of this.disposableTextures) t.dispose();
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
