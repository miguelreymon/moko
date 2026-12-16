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

export type MoleVariant = 'blue' | 'red' | 'gold';

export interface MoleHoleVisualState {
  id: number;
  popAmount: number; // 0 = hidden underground, 1 = fully popped up
  variant: MoleVariant;
  squish: number; // 0..1 squash & > < dizzy face on whack
  hovered: boolean;
}

export interface WhackHandTargetState {
  x: number; // normalized screen X (-1 .. +1, 0 center)
  y: number; // normalized screen Y (-1 .. +1, 0 center, +1 top)
  slap: number; // 0..1 plunge animation
  flash: number; // 0..1 yellow impact glow
  tiltZ: number;
}

export interface HoleScreenAnchor {
  id: number;
  normX: number; // 0..1 screen space
  normY: number; // 0..1 screen space (0 top, 1 bottom)
  radius: number;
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

interface MoleRig {
  group: THREE.Group;
  moundX: number;
  moundY: number;
  moundZ: number;
  bodyGroup: THREE.Group;
  blueGroup: THREE.Group;
  redGroup: THREE.Group;
  goldCrown: THREE.Mesh;
  normalEyesGroup: THREE.Group;
  dizzyEyesGroup: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

const _projVec = new THREE.Vector3();

// 6 holes arranged in 2 staggered rows matching the reference illustration
export const TOPO_HOLE_POSITIONS: ReadonlyArray<{ x: number; y: number; z: number }> = [
  // Back row (3 holes)
  { x: -2.45, y: 0.48, z: -1.45 },
  { x: 0.0, y: 0.56, z: -1.75 },
  { x: 2.45, y: 0.48, z: -1.45 },
  // Front row (3 holes)
  { x: -2.55, y: 0.16, z: 1.25 },
  { x: 0.0, y: 0.18, z: 1.55 },
  { x: 2.55, y: 0.16, z: 1.25 },
];
const HOLE_LAYOUT = TOPO_HOLE_POSITIONS;

function makeMeadowGrassTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(512, 460, 80, 512, 512, 620);
    grad.addColorStop(0, '#A3EC3E');
    grad.addColorStop(0.5, '#7DD924');
    grad.addColorStop(1, '#4EA813');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 1024);

    // Sunny grass blade strokes
    for (let i = 0; i < 4500; i++) {
      const gx = (i * 197 + (i % 17) * 29) % 1024;
      const gy = (i * 271 + (i % 13) * 41) % 1024;
      ctx.fillStyle =
        i % 3 === 0
          ? 'rgba(235, 255, 145, 0.2)'
          : i % 3 === 1
            ? 'rgba(34, 120, 16, 0.14)'
            : 'rgba(132, 224, 35, 0.18)';
      ctx.fillRect(gx, gy, 3, 9 + (i % 5));
    }

    // Little daisy flowers dotted in the meadow
    for (let i = 0; i < 36; i++) {
      const fx = ((i * 313 + 70) % 920) + 52;
      const fy = ((i * 419 + 90) % 920) + 52;
      ctx.fillStyle = '#FFFFFF';
      for (let p = 0; p < 5; p++) {
        const a = (Math.PI * 2 * p) / 5;
        ctx.beginPath();
        ctx.arc(fx + Math.cos(a) * 5.5, fy + Math.sin(a) * 5.5, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWoodPlankTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#D97706';
    ctx.fillRect(0, 0, 512, 256);

    const planks = 3;
    const ph = 256 / planks;
    for (let i = 0; i < planks; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#E28725' : '#CC6B14';
      ctx.fillRect(0, i * ph + 4, 512, ph - 8);
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 6;
      ctx.strokeRect(2, i * ph + 2, 508, ph - 4);
    }

    // Wood grain lines
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.22)';
    ctx.lineWidth = 3;
    for (let g = 0; g < 18; g++) {
      const gy = 14 + g * 13;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(170, gy + 5, 340, gy - 5, 512, gy);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TopoLocoWorld3D {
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

  private moleRigs: MoleRig[] = [];
  private leftHand!: {
    group: THREE.Group;
    armMat: CartoonMaterial;
    gloveMat: CartoonMaterial;
  };
  private rightHand!: {
    group: THREE.Group;
    armMat: CartoonMaterial;
    gloveMat: CartoonMaterial;
  };
  private particles: BurstParticle[] = [];
  private particleGeo = new THREE.OctahedronGeometry(0.16, 0);
  private cloudGroups: THREE.Group[] = [];
  private cameraShake = 0;
  private disposed = false;
  private onContextLost: ((ev: Event) => void) | null = null;

  constructor(
    container: HTMLElement,
    playerCount: 1 | 2,
    onLost?: () => void,
  ) {
    this.container = container;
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
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(cfg.pixelRatio);
    this.renderer.shadowMap.enabled = cfg.shadows;
    if (cfg.shadows) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.scaler = new AdaptiveResolutionScaler(
      this.renderer,
      cfg.pixelRatio,
      cfg.isTv || cfg.isSoftwareGl ? 0.55 : 0.75,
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
    this.scene.background = new THREE.Color('#38BDF8');
    this.scene.fog = new THREE.Fog('#BAE6FD', 26, 68);

    // First-person POV looking slightly down across the sunny grassy mound
    this.camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.1, 90);
    this.camera.position.set(0, 3.65, 6.2);
    this.camera.lookAt(0, 0.65, -0.4);

    if (cfg.useEnvMap) {
      try {
        this.pmremGen = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGen.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
      } catch {
        // Continue cleanly without env map
      }
    }

    this.setupLighting();
    this.buildMeadowWorld();
    this.buildHolesAndMoles();

    this.leftHand = this.createCartoonWhackHand('left', 0x3b82f6);
    this.rightHand = this.createCartoonWhackHand(
      'right',
      playerCount === 2 ? 0xf03a17 : 0x3b82f6,
    );
    this.scene.add(this.leftHand.group, this.rightHand.group);

    // Pre-allocate pooled whack burst particles (zero runtime Mesh/Material/Shader allocations)
    for (let i = 0; i < 28; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 1,
        }),
      );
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
        maxLife: 0.5,
      });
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

  public setPlayerColors(playerCount: 1 | 2): void {
    if (this.disposed) return;
    this.rightHand.armMat.color.setHex(playerCount === 2 ? 0xf03a17 : 0x3b82f6);
  }

  private setupLighting(): void {
    const isTvLow = this.renderCfg.tier === 'tv-low';
    const hemi = new THREE.HemisphereLight(
      0xe0f2fe,
      0x4d7c0f,
      (this.renderCfg.useEnvMap ? 1.25 : 1.55) + (isTvLow ? 0.18 : 0),
    );
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, this.renderCfg.useEnvMap ? 1.85 : 2.1);
    sun.position.set(8, 16, 9);
    if (this.shadowsEnabled) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -10;
      sun.shadow.camera.right = 10;
      sun.shadow.camera.top = 10;
      sun.shadow.camera.bottom = -10;
      sun.shadow.bias = -0.0005;
    }
    this.scene.add(sun);

    if (!isTvLow) {
      const rim = new THREE.DirectionalLight(0x60a5fa, 0.65);
      rim.position.set(-8, 6, -12);
      this.scene.add(rim);
    }
  }

  private buildMeadowWorld(): void {
    const grassTex = this.trackTex(makeMeadowGrassTexture());
    grassTex.anisotropy = getMaxTextureAnisotropy(this.renderer);
    const woodTex = this.trackTex(makeWoodPlankTexture());

    // 1. Wide Rolling Meadow Mound
    const moundGeo = this.trackGeo(new THREE.SphereGeometry(26, 40, 24));
    moundGeo.scale(1.25, 0.24, 1.0);
    const moundMat = this.trackMat(
      createCartoonMaterial({ map: grassTex, roughness: 0.82, metalness: 0.02 }),
    );
    const mound = new THREE.Mesh(moundGeo, moundMat);
    mound.position.set(0, -5.75, -0.3);
    mound.receiveShadow = this.shadowsEnabled;
    this.scene.add(mound);
    freezeStaticHierarchy(mound);

    // Distant rolling green hills
    const hillMat = this.trackMat(
      createCartoonMaterial({ color: 0x65c41d, roughness: 0.85 }),
    );
    const hillGeo = this.trackGeo(new THREE.SphereGeometry(12, 24, 16));
    hillGeo.scale(1.6, 0.45, 1.0);
    [
      [-14, -2.5, -24],
      [14, -2.4, -25],
      [0, -3.2, -32],
    ].forEach(([hx, hy, hz]) => {
      const h = new THREE.Mesh(hillGeo, hillMat);
      h.position.set(hx, hy, hz);
      this.scene.add(h);
      freezeStaticHierarchy(h);
    });

    // 2. Rustic Wooden Fence along back ridge
    const woodMat = this.trackMat(
      createCartoonMaterial({ map: woodTex, roughness: 0.72 }),
    );
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 1.15, 8));
    const railGeo = this.trackGeo(new THREE.BoxGeometry(2.1, 0.14, 0.1));
    [-5.6, -3.6, 3.6, 5.6].forEach((fx) => {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(fx, 0.78, -4.4);
      post.castShadow = this.shadowsEnabled;
      this.scene.add(post);
      freezeStaticHierarchy(post);
    });
    [-4.6, 4.6].forEach((rx) => {
      for (const ry of [0.68, 1.05]) {
        const rail = new THREE.Mesh(railGeo, woodMat);
        rail.position.set(rx, ry, -4.4);
        this.scene.add(rail);
        freezeStaticHierarchy(rail);
      }
    });

    // 3. Center Wooden Signpost Backdrop (behind center tree)
    const signPost = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 3.2, 10)),
      woodMat,
    );
    signPost.position.set(0, 1.4, -5.1);
    const signBoard = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.8, 1.55, 0.24)),
      woodMat,
    );
    signBoard.position.set(0, 2.75, -4.95);
    this.scene.add(signPost, signBoard);
    freezeStaticHierarchy(signPost);
    freezeStaticHierarchy(signBoard);

    // 4. Rounded Smooth Meadow Rocks on Left & Right edges
    const rockMat = this.trackMat(
      createCartoonMaterial({ color: 0x94a3b8, roughness: 0.78 }),
    );
    const rockGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.55, 1));
    [
      [-4.6, 0.32, 0.4, 1.1],
      [-4.9, 0.22, -1.6, 0.85],
      [4.6, 0.34, 0.2, 1.15],
      [4.95, 0.22, -1.5, 0.85],
    ].forEach(([rx, ry, rz, rs]) => {
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.set(rx, ry, rz);
      rock.scale.set(rs * 1.25, rs * 0.78, rs);
      rock.castShadow = this.shadowsEnabled;
      this.scene.add(rock);
      freezeStaticHierarchy(rock);
    });

    // 5. Lush Trees + Storybook Cottage (left) + Fairy-Tale Castle (right)
    const trunkMat = this.trackMat(
      createCartoonMaterial({ color: 0x92400e, roughness: 0.85 }),
    );
    const leafMat = this.trackMat(
      createCartoonMaterial({ color: 0x22c55e, roughness: 0.65 }),
    );
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.45, 2.4, 8));
    const crownGeo = this.trackGeo(new THREE.SphereGeometry(1.45, 14, 12));

    [
      [-2.1, 0.2, -5.6, 1.15],
      [2.1, 0.2, -5.6, 1.15],
      [-7.2, 0.1, -6.5, 1.2],
      [7.4, 0.1, -6.5, 1.15],
    ].forEach(([tx, ty, tz, ts]) => {
      const tr = new THREE.Mesh(trunkGeo, trunkMat);
      tr.position.set(tx, ty + 1.1, tz);
      const cr1 = new THREE.Mesh(crownGeo, leafMat);
      cr1.position.set(tx, ty + 2.8, tz);
      cr1.scale.setScalar(ts);
      const cr2 = new THREE.Mesh(crownGeo, leafMat);
      cr2.position.set(tx + 0.7, ty + 2.3, tz + 0.2);
      cr2.scale.setScalar(ts * 0.72);
      this.scene.add(tr, cr1, cr2);
      freezeStaticHierarchy(tr);
      freezeStaticHierarchy(cr1);
      freezeStaticHierarchy(cr2);
    });

    // Storybook Cottage on far left hill
    const wallMat = this.trackMat(
      createCartoonMaterial({ color: 0xfef3c7, roughness: 0.7 }),
    );
    const roofPinkMat = this.trackMat(
      createCartoonMaterial({ color: 0xf43f5e, roughness: 0.5 }),
    );
    const cottageBody = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.2, 1.8, 2.0)),
      wallMat,
    );
    cottageBody.position.set(-8.8, 1.1, -13.5);
    cottageBody.rotation.y = 0.35;
    const cottageRoof = new THREE.Mesh(
      this.trackGeo(new THREE.ConeGeometry(1.85, 1.5, 4)),
      roofPinkMat,
    );
    cottageRoof.position.set(-8.8, 2.7, -13.5);
    cottageRoof.rotation.y = Math.PI / 4 + 0.35;
    this.scene.add(cottageBody, cottageRoof);
    freezeStaticHierarchy(cottageBody);
    freezeStaticHierarchy(cottageRoof);

    // Fairy-Tale Castle on far right hill
    const castleStoneMat = this.trackMat(
      createCartoonMaterial({ color: 0xf1f5f9, roughness: 0.65 }),
    );
    const castleKeep = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.8, 2.2, 2.2)),
      castleStoneMat,
    );
    castleKeep.position.set(9.2, 1.3, -15.5);
    castleKeep.rotation.y = -0.35;
    this.scene.add(castleKeep);
    freezeStaticHierarchy(castleKeep);

    const spireCylGeo = this.trackGeo(new THREE.CylinderGeometry(0.45, 0.52, 2.8, 10));
    const spireConeGeo = this.trackGeo(new THREE.ConeGeometry(0.62, 1.3, 10));
    [
      [8.0, 1.6, -15.2],
      [10.4, 1.6, -15.2],
      [9.2, 2.2, -16.2],
    ].forEach(([cx, cy, cz]) => {
      const tower = new THREE.Mesh(spireCylGeo, castleStoneMat);
      tower.position.set(cx, cy, cz);
      const spire = new THREE.Mesh(spireConeGeo, roofPinkMat);
      spire.position.set(cx, cy + 1.95, cz);
      this.scene.add(tower, spire);
      freezeStaticHierarchy(tower);
      freezeStaticHierarchy(spire);
    });

    // Fluffy clouds drifting gently
    const cloudMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.9 }),
    );
    const cGeo1 = this.trackGeo(new THREE.SphereGeometry(1.1, 12, 10));
    const cGeo2 = this.trackGeo(new THREE.SphereGeometry(0.85, 12, 10));
    [
      [-8, 7.2, -22, 1.2],
      [7.5, 7.5, -24, 1.3],
      [0, 8.4, -28, 1.1],
    ].forEach(([cx, cy, cz, cs]) => {
      const cg = new THREE.Group();
      const c1 = new THREE.Mesh(cGeo1, cloudMat);
      const c2 = new THREE.Mesh(cGeo2, cloudMat);
      c2.position.set(-1.05, -0.15, 0);
      const c3 = new THREE.Mesh(cGeo2, cloudMat);
      c3.position.set(1.05, -0.15, 0);
      cg.add(c1, c2, c3);
      cg.position.set(cx, cy, cz);
      cg.userData.baseY = cy;
      cg.scale.setScalar(cs);
      this.scene.add(cg);
      freezeStaticHierarchy(cg, true);
      this.cloudGroups.push(cg);
    });
  }

  private buildHolesAndMoles(): void {
    const dirtRimMat = this.trackMat(
      createCartoonMaterial({ color: 0xb45309, roughness: 0.9 }),
    );
    const dirtPebbleMat = this.trackMat(
      createCartoonMaterial({ color: 0xd97706, roughness: 0.85 }),
    );
    const pitMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x241104 }),
    );
    const blueSkinMat = this.trackMat(
      createCartoonMaterial({ color: 0x1166ff, roughness: 0.34, metalness: 0.04 }),
    );
    const redSkinMat = this.trackMat(
      createCartoonMaterial({ color: 0xf03a17, roughness: 0.36, metalness: 0.04 }),
    );
    const goldSkinMat = this.trackMat(
      createCartoonMaterial({
        color: 0xfacc15,
        emissive: 0xd97706,
        emissiveIntensity: 0.25,
        roughness: 0.24,
        metalness: 0.35,
      }),
    );
    const whiteMat = this.trackMat(
      createCartoonMaterial({ color: 0xffffff, roughness: 0.2 }),
    );
    const darkMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x0f172a }),
    );
    const tongueMat = this.trackMat(
      createCartoonMaterial({ color: 0xfb7185, roughness: 0.45 }),
    );

    const pitGeo = this.trackGeo(new THREE.CircleGeometry(0.84, 24));
    pitGeo.rotateX(-Math.PI / 2);
    const rimTorusGeo = this.trackGeo(new THREE.TorusGeometry(0.88, 0.18, 10, 24));
    rimTorusGeo.rotateX(Math.PI / 2);
    const pebbleGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.95, 1.12, 28));
    ringGeo.rotateX(-Math.PI / 2);

    const coreGeo = this.trackGeo(new THREE.SphereGeometry(0.56, 20, 16));
    const spikeGeo = this.trackGeo(new THREE.ConeGeometry(0.19, 0.42, 9));
    const puffGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 12, 10));
    const pawGeo = this.trackGeo(new THREE.SphereGeometry(0.16, 10, 8));
    const scleraGeo = this.trackGeo(new THREE.SphereGeometry(0.145, 12, 10));
    scleraGeo.scale(0.88, 1.12, 0.5);
    const pupilGeo = this.trackGeo(new THREE.SphereGeometry(0.082, 10, 8));
    pupilGeo.scale(0.95, 1.05, 0.5);
    const mouthGeo = this.trackGeo(new THREE.SphereGeometry(0.13, 10, 8));
    mouthGeo.scale(1.1, 0.9, 0.45);
    const dizzyBarGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.045, 0.04));
    const crownGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.24, 0.26, 6));

    HOLE_LAYOUT.forEach((pos) => {
      const group = new THREE.Group();
      group.position.set(pos.x, pos.y, pos.z);
      group.updateMatrix();
      group.matrixAutoUpdate = false;
      this.scene.add(group);

      // Dark Pit
      const pit = new THREE.Mesh(pitGeo, pitMat);
      pit.position.y = 0.02;
      group.add(pit);
      freezeStaticHierarchy(pit);

      // Bumpy Dirt Rim
      const rim = new THREE.Mesh(rimTorusGeo, dirtRimMat);
      rim.position.y = 0.05;
      rim.receiveShadow = this.shadowsEnabled;
      group.add(rim);
      freezeStaticHierarchy(rim);

      for (let k = 0; k < 8; k++) {
        const ang = (Math.PI * 2 * k) / 8 + 0.2;
        const peb = new THREE.Mesh(pebbleGeo, k % 2 === 0 ? dirtPebbleMat : dirtRimMat);
        peb.position.set(Math.cos(ang) * 0.9, 0.09, Math.sin(ang) * 0.9);
        peb.scale.set(1.2, 0.65, 1.0);
        group.add(peb);
        freezeStaticHierarchy(peb);
      }

      // Hover target highlight ring
      const ringMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
        }),
      );
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.y = 0.06;
      group.add(ringMesh);

      // Pop-up Mole Container
      const bodyGroup = new THREE.Group();
      bodyGroup.position.y = -0.85;
      group.add(bodyGroup);

      // Variant 1: Blue Spiky Moko Mole (also reused tinted for gold)
      const blueGroup = new THREE.Group();
      const blueCore = new THREE.Mesh(coreGeo, blueSkinMat);
      blueCore.castShadow = this.shadowsEnabled;
      blueGroup.add(blueCore);

      const spikeDirs: Array<[number, number, number]> = [
        [0, 0.62, 0],
        [-0.4, 0.5, 0.58],
        [0.4, 0.5, -0.58],
        [-0.58, 0.14, 1.25],
        [0.58, 0.14, -1.25],
      ];
      for (const [sx, sy, rotZ] of spikeDirs) {
        const sp = new THREE.Mesh(spikeGeo, blueSkinMat);
        sp.position.set(sx, sy, -0.02);
        sp.rotation.z = rotZ;
        blueGroup.add(sp);
      }
      for (const side of [-1, 1]) {
        const paw = new THREE.Mesh(pawGeo, blueSkinMat);
        paw.position.set(side * 0.44, -0.25, 0.44);
        blueGroup.add(paw);
      }
      bodyGroup.add(blueGroup);

      // Variant 2: Red Cloud Moko Mole
      const redGroup = new THREE.Group();
      const redCore = new THREE.Mesh(coreGeo, redSkinMat);
      redCore.castShadow = this.shadowsEnabled;
      redGroup.add(redCore);
      const puffs: Array<[number, number]> = [
        [0, 0.52],
        [-0.36, 0.4],
        [0.36, 0.4],
        [-0.52, 0.06],
        [0.52, 0.06],
      ];
      for (const [px, py] of puffs) {
        const puff = new THREE.Mesh(puffGeo, redSkinMat);
        puff.position.set(px, py, -0.04);
        redGroup.add(puff);
      }
      for (const side of [-1, 1]) {
        const paw = new THREE.Mesh(pawGeo, redSkinMat);
        paw.position.set(side * 0.44, -0.25, 0.44);
        redGroup.add(paw);
      }
      redGroup.visible = false;
      bodyGroup.add(redGroup);

      // Golden Crown for bonus mole
      const goldCrown = new THREE.Mesh(crownGeo, goldSkinMat);
      goldCrown.position.set(0, 0.72, 0);
      goldCrown.visible = false;
      bodyGroup.add(goldCrown);

      // Normal Expressive Eyes
      const normalEyesGroup = new THREE.Group();
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(scleraGeo, whiteMat);
        eye.position.set(side * 0.17, 0.08, 0.5);
        normalEyesGroup.add(eye);

        const pupil = new THREE.Mesh(pupilGeo, darkMat);
        pupil.position.set(side * 0.16, 0.08, 0.55);
        normalEyesGroup.add(pupil);
      }
      bodyGroup.add(normalEyesGroup);

      // Dizzy > < Eyes when whacked!
      const dizzyEyesGroup = new THREE.Group();
      for (const side of [-1, 1]) {
        const topBar = new THREE.Mesh(dizzyBarGeo, darkMat);
        topBar.position.set(side * 0.17, 0.12, 0.56);
        topBar.rotation.z = side * -0.45;
        const botBar = new THREE.Mesh(dizzyBarGeo, darkMat);
        botBar.position.set(side * 0.17, 0.04, 0.56);
        botBar.rotation.z = side * 0.45;
        dizzyEyesGroup.add(topBar, botBar);
      }
      dizzyEyesGroup.visible = false;
      bodyGroup.add(dizzyEyesGroup);

      // Open Cartoon Mouth
      const mouth = new THREE.Mesh(mouthGeo, darkMat);
      mouth.position.set(0, -0.14, 0.5);
      const tongue = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(0.08, 8, 8)),
        tongueMat,
      );
      tongue.position.set(0, -0.18, 0.53);
      bodyGroup.add(mouth, tongue);

      this.moleRigs.push({
        group,
        moundX: pos.x,
        moundY: pos.y,
        moundZ: pos.z,
        bodyGroup,
        blueGroup,
        redGroup,
        goldCrown,
        normalEyesGroup,
        dizzyEyesGroup,
        ringMesh,
        ringMat,
      });
    });
  }

  private createCartoonWhackHand(
    side: 'left' | 'right',
    armColorHex: number,
  ): {
    group: THREE.Group;
    armMat: CartoonMaterial;
    gloveMat: CartoonMaterial;
  } {
    const group = new THREE.Group();

    // Semi-transparent cartoon blue/red Moko forearm + padded white glove (matching Súper Portero & Topo Loco artwork!)
    const armMat = this.trackMat(
      createCartoonMaterial({
        color: armColorHex,
        roughness: 0.28,
        metalness: 0.06,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      }),
    );
    const gloveMat = this.trackMat(
      createCartoonMaterial({
        color: 0xffffff,
        roughness: 0.25,
        metalness: 0.05,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
    );
    const cuffMat = this.trackMat(
      createCartoonMaterial({
        color: 0xe2e8f0,
        roughness: 0.35,
        transparent: true,
        opacity: 0.84,
        depthWrite: false,
      }),
    );

    // Forearm extending back toward bottom-player POV
    const forearm = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.14, 0.19, 1.5, 12)),
      armMat,
    );
    forearm.rotation.x = Math.PI / 2.25;
    forearm.position.set(0, -0.25, 0.82);
    forearm.renderOrder = 10;
    group.add(forearm);

    // Puffy white cuff ring
    const cuff = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.18, 0.06, 8, 16)),
      cuffMat,
    );
    cuff.rotation.x = Math.PI / 2.25;
    cuff.position.set(0, -0.08, 0.28);
    cuff.renderOrder = 11;
    group.add(cuff);

    // Palm
    const palm = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.32, 14, 12)),
      gloveMat,
    );
    palm.scale.set(1.08, 0.65, 1.15);
    palm.position.set(0, 0, 0);
    palm.renderOrder = 12;
    group.add(palm);

    // 4 cartoon glove fingers
    const fingerGeo = this.trackGeo(new THREE.CapsuleGeometry(0.068, 0.22, 6, 8));
    fingerGeo.rotateX(Math.PI / 2);
    [-0.19, -0.065, 0.065, 0.19].forEach((fx, i) => {
      const f = new THREE.Mesh(fingerGeo, gloveMat);
      f.position.set(fx, 0.02, -0.34 - (i === 1 || i === 2 ? 0.04 : 0));
      f.renderOrder = 12;
      group.add(f);
    });

    // Opposable thumb on inner edge
    const thumbSign = side === 'left' ? 1 : -1;
    const thumb = new THREE.Mesh(fingerGeo, gloveMat);
    thumb.position.set(thumbSign * 0.3, -0.02, -0.08);
    thumb.rotation.y = thumbSign * 0.55;
    thumb.renderOrder = 12;
    group.add(thumb);

    return { group, armMat, gloveMat };
  }

  public getHoleScreenAnchors(): HoleScreenAnchor[] {
    if (this.disposed) return [];
    this.camera.updateMatrixWorld();
    return this.moleRigs.map((rig, id) => {
      _projVec.set(rig.moundX, rig.moundY + 0.52, rig.moundZ);
      _projVec.project(this.camera);
      return {
        id,
        normX: (_projVec.x + 1) * 0.5,
        normY: (1 - _projVec.y) * 0.5,
        radius: 0.105,
      };
    });
  }

  public spawnWhackBurst(holeId: number, colorHex: string): void {
    if (this.disposed) return;
    const rig = this.moleRigs[holeId];
    if (!rig) return;
    const ox = rig.moundX;
    const oy = rig.moundY + 0.68;
    const oz = rig.moundZ;

    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < 14; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      p.active = true;
      p.mat.color.set(spawned % 2 === 0 ? '#FACC15' : colorHex);
      p.mat.opacity = 1;
      p.mesh.position.set(ox, oy, oz);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      const ang = (Math.PI * 2 * spawned) / 14 + Math.random() * 0.25;
      const spd = 2.2 + Math.random() * 2.8;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.2 + Math.random() * 2.5;
      p.vz = Math.sin(ang) * spd * 0.65;
      p.rotSpeed = (Math.random() - 0.5) * 12;
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.22;
      spawned++;
    }
    this.cameraShake = 0.09;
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
    holes: MoleHoleVisualState[];
    leftHand: WhackHandTargetState;
    rightHand: WhackHandTargetState;
    nowMs: number;
    dtSec: number;
  }): void {
    if (this.disposed) return;
    const { holes, leftHand, rightHand, nowMs, dtSec } = params;
    this.scaler.recordFrame(dtSec * 1000);

    // Gentle sky cloud drift
    const tSec = nowMs * 0.001;
    for (let i = 0; i < this.cloudGroups.length; i++) {
      const cg = this.cloudGroups[i];
      const baseY = (cg.userData.baseY as number | undefined) ?? cg.position.y;
      cg.userData.baseY = baseY;
      cg.position.y = baseY + Math.sin(tSec * 0.8 + i) * 0.22;
    }

    // Update 6 Moko Moles
    for (let i = 0; i < this.moleRigs.length; i++) {
      const rig = this.moleRigs[i];
      const st = holes[i];
      if (!st) continue;

      const isHidden = st.popAmount <= 0.001 && st.squish <= 0.001;
      if (rig.bodyGroup.visible === isHidden) {
        rig.bodyGroup.visible = !isHidden;
      }

      if (!isHidden) {
        const isRed = st.variant === 'red';
        rig.blueGroup.visible = !isRed;
        rig.redGroup.visible = isRed;
        rig.goldCrown.visible = st.variant === 'gold';

        const isSquished = st.squish > 0.08;
        rig.normalEyesGroup.visible = !isSquished;
        rig.dizzyEyesGroup.visible = isSquished;

        // Pop elevation + comical squash & stretch
        const popY = THREE.MathUtils.lerp(-0.92, 0.48, st.popAmount);
        rig.bodyGroup.position.y = popY - st.squish * 0.22;
        const sx = 1 + st.squish * 0.35;
        const sy = Math.max(0.45, 1 - st.squish * 0.48);
        rig.bodyGroup.scale.set(sx, sy, sx);

        // Gentle cheeky wiggle while popped up
        rig.bodyGroup.rotation.z =
          st.popAmount > 0.3 && !isSquished
            ? Math.sin(nowMs * 0.012 + i * 1.3) * 0.08
            : 0;
      }

      // Target hover ring glow (toggle visible when hidden to skip draw call)
      rig.ringMesh.visible = st.hovered;
      if (st.hovered) {
        rig.ringMat.opacity = 0.85;
        rig.ringMesh.scale.setScalar(1 + Math.sin(nowMs * 0.015) * 0.06);
      }
    }

    // Map Normalized Hand Coordinates (-1..+1) onto tilted meadow whack plane
    const updateHandRig = (
      rig: {
        group: THREE.Group;
        armMat: CartoonMaterial;
        gloveMat: CartoonMaterial;
      },
      target: WhackHandTargetState,
    ) => {
      const worldX = target.x * 3.35;
      const worldZ = 0.15 - target.y * 2.15;
      const basePlaneY = 1.28 + target.y * 0.25 - target.slap * 0.65;

      rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, worldX, 20, dtSec);
      rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, basePlaneY, 22, dtSec);
      rig.group.position.z = THREE.MathUtils.damp(rig.group.position.z, worldZ, 20, dtSec);
      rig.group.rotation.x = THREE.MathUtils.damp(
        rig.group.rotation.x,
        -0.18 - target.slap * 0.55,
        18,
        dtSec,
      );
      rig.group.rotation.z = THREE.MathUtils.damp(rig.group.rotation.z, target.tiltZ, 16, dtSec);

      const s = 1 + target.flash * 0.18;
      rig.group.scale.setScalar(s);
      rig.gloveMat.emissive.setHex(target.flash > 0.05 ? 0xfacc15 : 0x000000);
      rig.gloveMat.emissiveIntensity = target.flash * 0.65;
    };
    updateHandRig(this.leftHand, leftHand);
    updateHandRig(this.rightHand, rightHand);

    // Update pooled impact particles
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

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dtSec * 0.5);
      this.camera.position.x = (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y = 3.65 + (Math.random() - 0.5) * this.cameraShake;
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, 0, 12, dtSec);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, 3.65, 12, dtSec);
    }

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.onContextLost) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    }

    this.particles = [];

    this.particleGeo.dispose();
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
