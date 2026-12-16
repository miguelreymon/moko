import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  type CartoonMaterial,
  computeCappedRenderSize,
  createCartoonMaterial,
  createSafeWebGLRenderer,
  freezeStaticHierarchy,
  getMaxTextureAnisotropy,
  getThreeRenderConfig,
  type ThreeRenderConfig,
} from '../../utils/tvPerformance';

const _vPos = new THREE.Vector3();
const _vTan = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vUp = new THREE.Vector3(0, 1, 0);
const _vNext = new THREE.Vector3();
const _vLookTarget = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export interface PaddleVisualTarget {
  /** Horizontal offset relative to center (-1.5 .. -0.35 for left, +0.35 .. +1.5 for right) */
  x: number;
  /** Vertical height offset (-0.42 .. +0.68) */
  y: number;
  /** Forward/backward reach during stroke (-0.55 .. +0.55) */
  pullZ: number;
  /** Dipping angle into water (0 = resting, 1 = deep water stroke) */
  dip: number;
  /** Highlight flash when executing strong stroke (0..1) */
  flash: number;
}

interface PaddleRig {
  group: THREE.Group;
  bladePivot: THREE.Group;
  geos: THREE.BufferGeometry[];
  materials: CartoonMaterial[];
  bladeMat: CartoonMaterial;
  cuffMat: CartoonMaterial;
  side: 'left' | 'right';
}

interface SplashDrop {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface WaterRippleRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
}

export interface RiverGateDef {
  id: number;
  u: number;
  distanceM: number;
  kind: 'whirlpool' | 'flower-arch';
}

interface AnimatedGateVisual {
  def: RiverGateDef;
  group: THREE.Group;
  spinner: THREE.Object3D;
  baseY: number;
  phase: number;
}

interface AnimatedBalloonVisual {
  group: THREE.Group;
  baseY: number;
  phase: number;
}

interface AnimatedDinoCameo {
  group: THREE.Group;
  baseY: number;
  baseRotY: number;
  baseScale: number;
  phase: number;
}

const RIVER_HALF_WIDTH = 8.4;
const BANK_OUTER_HALF_WIDTH = 56;
const LOOP_SAMPLES = 280;

function makeRiverWaterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich sunlit turquoise river gradient across width (banks lighter teal, center deep vibrant cyan-blue)
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0.0, '#67E8F9');
    grad.addColorStop(0.14, '#22D3EE');
    grad.addColorStop(0.5, '#0284C7');
    grad.addColorStop(0.86, '#22D3EE');
    grad.addColorStop(1.0, '#67E8F9');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Soft longitudinal stream ribbons
    for (let i = 0; i < 42; i++) {
      const x = ((i * 89) % 440) + 36;
      const y = (i * 137) % 512;
      const h = 75 + (i % 5) * 28;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(224, 242, 254, 0.22)' : 'rgba(14, 165, 233, 0.22)';
      ctx.beginPath();
      ctx.roundRect(x - 6, y, 12, h, 6);
      ctx.fill();
      if (y + h > 512) {
        ctx.beginPath();
        ctx.roundRect(x - 6, y - 512, 12, h, 6);
        ctx.fill();
      }
    }

    // Subtle sunlit caustics sparkles
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    for (let i = 0; i < 120; i++) {
      const sx = ((i * 193) % 460) + 26;
      const sy = (i * 271) % 512;
      const r = 2 + (i % 4);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gentle white foam along shoreline edges
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.fillRect(0, 0, 12, 512);
    ctx.fillRect(500, 0, 12, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeRiverbankMeadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Sandy pebble edge at left (u=0 -> water edge), rising into lush sunny meadow & forest moss
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0.0, '#FDE68A');
    grad.addColorStop(0.06, '#D9C382');
    grad.addColorStop(0.11, '#84CC16');
    grad.addColorStop(0.32, '#4ADE80');
    grad.addColorStop(0.68, '#22C55E');
    grad.addColorStop(1.0, '#15803D');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle meadow grass & wildflower flecks
    for (let i = 0; i < 900; i++) {
      const gx = 48 + ((i * 179) % 460);
      const gy = (i * 241) % 512;
      ctx.fillStyle =
        i % 9 === 0
          ? 'rgba(254, 240, 138, 0.45)'
          : i % 3 === 0
            ? 'rgba(190, 242, 100, 0.22)'
            : 'rgba(20, 83, 45, 0.16)';
      ctx.fillRect(gx, gy, 3, 5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeWaterfallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0.0, '#7DD3FC');
    grad.addColorStop(0.2, '#38BDF8');
    grad.addColorStop(0.5, '#E0F2FE');
    grad.addColorStop(0.8, '#38BDF8');
    grad.addColorStop(1.0, '#7DD3FC');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 512);

    for (let i = 0; i < 48; i++) {
      const x = ((i * 53) % 224) + 16;
      const y = (i * 119) % 512;
      const h = 60 + (i % 5) * 32;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.62)' : 'rgba(186,230,253,0.45)';
      ctx.beginPath();
      ctx.roundRect(x - 5, y, 10, h, 5);
      ctx.fill();
      if (y + h > 512) {
        ctx.beginPath();
        ctx.roundRect(x - 5, y - 512, 10, h, 5);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeMokoBalloonFaceTexture(primaryHex: string, stripeHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = primaryHex;
    ctx.fillRect(0, 0, 512, 256);

    // Colorful vertical balloon gores
    ctx.fillStyle = stripeHex;
    for (let i = 0; i < 8; i++) {
      if (i % 2 === 1) {
        ctx.fillRect(i * 64, 0, 64, 256);
      }
    }

    // Draw cheerful Moko faces on both front & back hemispheres
    const drawFace = (cx: number) => {
      // Soft medallion backdrop so Moko's face pops crisply
      ctx.fillStyle = primaryHex;
      ctx.beginPath();
      ctx.arc(cx, 128, 66, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      // Big expressive cartoon eyes
      for (const ex of [-22, 22]) {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(cx + ex, 114, 15, 20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(cx + ex, 116, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(cx + ex - 3, 111, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rosy cheeks
      ctx.fillStyle = 'rgba(244, 63, 94, 0.45)';
      ctx.beginPath();
      ctx.ellipse(cx - 38, 138, 9, 6, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 38, 138, 9, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wide happy Moko smile
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, 136, 26, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    };

    drawFace(128);
    drawFace(384);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createFirstPersonPaddleModel(
  side: 'left' | 'right',
  primaryColorHex: number,
  isSemiTransparent = true,
): PaddleRig {
  const group = new THREE.Group();
  const bladePivot = new THREE.Group();
  group.add(bladePivot);

  const geos: THREE.BufferGeometry[] = [];
  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const materials: CartoonMaterial[] = [];
  const opacity = isSemiTransparent ? 0.92 : 1;

  const woodShaftMat = createCartoonMaterial({
    color: 0xd97706,
    roughness: 0.45,
    metalness: 0.06,
    transparent: isSemiTransparent,
    opacity,
  });
  const bladeMat = createCartoonMaterial({
    color: primaryColorHex,
    roughness: 0.25,
    metalness: 0.08,
    transparent: isSemiTransparent,
    opacity: isSemiTransparent ? 0.88 : 1,
  });
  const tipStripeMat = createCartoonMaterial({
    color: 0xfacc15,
    roughness: 0.22,
    metalness: 0.16,
  });
  const gripMat = createCartoonMaterial({
    color: 0x0f172a,
    roughness: 0.6,
    metalness: 0.05,
  });
  const gloveMat = createCartoonMaterial({
    color: primaryColorHex,
    roughness: 0.3,
    metalness: 0.05,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  const cuffMat = createCartoonMaterial({
    color: 0xffffff,
    roughness: 0.35,
    metalness: 0.05,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });

  materials.push(woodShaftMat, bladeMat, tipStripeMat, gripMat, gloveMat, cuffMat);

  // Paddle rests in bladePivot so pitching bladePivot swings the entire oar naturally around the rower's shoulder/hand!
  // Local +Y goes up toward rower's upper hand, local -Y goes down into the water!
  const sideSign = side === 'left' ? -1 : 1;

  // 1. Main Wooden/Carbon Shaft
  const shaft = new THREE.Mesh(
    trackG(new THREE.CylinderGeometry(0.036, 0.034, 1.95, 10)),
    woodShaftMat,
  );
  shaft.position.set(0, -0.05, 0);
  bladePivot.add(shaft);

  // 2. Top T-Grip / Handle Knob
  const tGrip = new THREE.Mesh(
    trackG(new THREE.CapsuleGeometry(0.044, 0.16, 4, 8)),
    gripMat,
  );
  tGrip.rotation.z = Math.PI / 2;
  tGrip.position.set(0, 0.92, 0);
  bladePivot.add(tGrip);

  // 3. Ergonomic Lower Rubber Grip Sleeve
  const midGrip = new THREE.Mesh(
    trackG(new THREE.CylinderGeometry(0.044, 0.044, 0.32, 10)),
    gripMat,
  );
  midGrip.position.set(0, 0.32, 0);
  bladePivot.add(midGrip);

  // 4. First-Person Hand / Moko Glove gripping the oar! (Goalkeeper style)
  const handGroup = new THREE.Group();
  handGroup.position.set(sideSign * 0.01, 0.34, 0.02);
  handGroup.renderOrder = 10;

  const fistPalm = new THREE.Mesh(
    trackG(new THREE.BoxGeometry(0.16, 0.17, 0.14)),
    gloveMat,
  );
  fistPalm.renderOrder = 10;
  const wristCuff = new THREE.Mesh(
    trackG(new THREE.CylinderGeometry(0.075, 0.088, 0.12, 10)),
    cuffMat,
  );
  wristCuff.position.set(sideSign * -0.02, 0.11, 0.05);
  wristCuff.rotation.x = 0.35;
  wristCuff.renderOrder = 10;
  const cuffTrim = new THREE.Mesh(
    trackG(new THREE.CylinderGeometry(0.08, 0.08, 0.035, 10)),
    tipStripeMat,
  );
  cuffTrim.position.copy(wristCuff.position).add(new THREE.Vector3(0, -0.04, 0));
  cuffTrim.rotation.copy(wristCuff.rotation);
  cuffTrim.renderOrder = 11;
  handGroup.add(fistPalm, wristCuff, cuffTrim);
  bladePivot.add(handGroup);

  // 5. Golden Collar Ring where blade joins shaft
  const collar = new THREE.Mesh(
    trackG(new THREE.CylinderGeometry(0.052, 0.046, 0.11, 10)),
    tipStripeMat,
  );
  collar.position.set(0, -0.58, 0);
  bladePivot.add(collar);

  // 6. Sculpted Asymmetric Extruded Paddle Blade
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.04, 0);
  bladeShape.quadraticCurveTo(-0.22, -0.18, -0.2, -0.52);
  bladeShape.quadraticCurveTo(-0.18, -0.68, 0, -0.71);
  bladeShape.quadraticCurveTo(0.18, -0.68, 0.2, -0.52);
  bladeShape.quadraticCurveTo(0.22, -0.18, 0.04, 0);
  bladeShape.closePath();

  const bladeGeo = trackG(
    new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    }),
  );
  bladeGeo.translate(0, 0, -0.014);
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.position.set(0, -0.61, 0);
  bladePivot.add(blade);

  // 7. Center Reinforcement Spine + Bright Yellow Tip Accent
  const spine = new THREE.Mesh(
    trackG(new THREE.BoxGeometry(0.045, 0.56, 0.048)),
    woodShaftMat,
  );
  spine.position.set(0, -0.9, 0);
  const tipAccent = new THREE.Mesh(
    trackG(new THREE.BoxGeometry(0.26, 0.09, 0.044)),
    tipStripeMat,
  );
  tipAccent.position.set(0, -1.24, 0);
  bladePivot.add(spine, tipAccent);

  // Comfortable natural oar slant outward into the water
  bladePivot.rotation.z = -sideSign * 0.42;

  return { group, bladePivot, geos, materials, bladeMat, cuffMat, side };
}

function createMokoBoatBowGroup(isTwoPlayers: boolean): {
  group: THREE.Group;
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  leftWake: THREE.Mesh;
  rightWake: THREE.Mesh;
  leftWakeMat: THREE.MeshBasicMaterial;
  rightWakeMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const trackG = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackM = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const hullMat = trackM(
    createCartoonMaterial({
      color: 0x0284c7,
      roughness: 0.35,
      metalness: 0.08,
    }),
  );
  const redStripeMat = trackM(
    createCartoonMaterial({
      color: 0xef4444,
      roughness: 0.35,
      metalness: 0.06,
    }),
  );
  const woodDeckMat = trackM(
    createCartoonMaterial({
      color: 0xd97706,
      roughness: 0.55,
      metalness: 0.04,
    }),
  );
  const creamInteriorMat = trackM(
    createCartoonMaterial({
      color: 0xfef3c7,
      roughness: 0.7,
      metalness: 0.02,
    }),
  );
  const goldTrimMat = trackM(
    createCartoonMaterial({
      color: 0xfacc15,
      roughness: 0.22,
      metalness: 0.18,
    }),
  );

  // 1. Sleek Extruded Kayak/Canoe Bow Pointed Forward (-Z)
  const hullPlan = new THREE.Shape();
  hullPlan.moveTo(0, 3.6); // Front tip (mapped later along -Z)
  hullPlan.quadraticCurveTo(0.74, 2.2, 0.78, 0.1);
  hullPlan.lineTo(0.68, -1.6);
  hullPlan.lineTo(-0.68, -1.6);
  hullPlan.lineTo(-0.78, 0.1);
  hullPlan.quadraticCurveTo(-0.74, 2.2, 0, 3.6);
  hullPlan.closePath();

  const hullGeo = trackG(
    new THREE.ExtrudeGeometry(hullPlan, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    }),
  );
  // Rotate so shape +Y points along -Z (forward!) and depth goes upward +Y
  hullGeo.rotateX(-Math.PI / 2);

  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.position.set(0, 0.02, -0.4);
  group.add(hullMesh);

  // 2. Cream Recessed Cockpit Floor & Gunwale Trim
  const deckPlateGeo = trackG(new THREE.BoxGeometry(0.92, 0.08, 1.55));
  const deckPlate = new THREE.Mesh(deckPlateGeo, creamInteriorMat);
  deckPlate.position.set(0, 0.44, -1.1);
  group.add(deckPlate);

  // 3. Wooden Foredeck Cap (classic canoe front triangle)
  const foreDeckShape = new THREE.Shape();
  foreDeckShape.moveTo(0, 1.85);
  foreDeckShape.quadraticCurveTo(0.62, 0.9, 0.65, 0);
  foreDeckShape.lineTo(-0.65, 0);
  foreDeckShape.quadraticCurveTo(-0.62, 0.9, 0, 1.85);
  foreDeckShape.closePath();

  const foreDeckGeo = trackG(
    new THREE.ExtrudeGeometry(foreDeckShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 1,
    }),
  );
  foreDeckGeo.rotateX(-Math.PI / 2);
  const foreDeck = new THREE.Mesh(foreDeckGeo, woodDeckMat);
  foreDeck.position.set(0, 0.48, -2.05);
  group.add(foreDeck);

  // 4. Center Racing Stripe (Yellow for 1P, Dual Blue+Red stripes for 2P)
  const centerStripeGeo = trackG(new THREE.BoxGeometry(isTwoPlayers ? 0.16 : 0.14, 0.03, 1.65));
  const centerStripe = new THREE.Mesh(
    centerStripeGeo,
    isTwoPlayers ? redStripeMat : goldTrimMat,
  );
  centerStripe.position.set(isTwoPlayers ? 0.11 : 0, 0.59, -2.85);
  group.add(centerStripe);

  if (isTwoPlayers) {
    const p1Stripe = new THREE.Mesh(centerStripeGeo, goldTrimMat);
    p1Stripe.position.set(-0.11, 0.59, -2.85);
    group.add(p1Stripe);
  }

  // 5. Golden Nose Medallion + Left/Right Wooden Gunwale Rails
  const noseCap = new THREE.Mesh(
    trackG(new THREE.SphereGeometry(0.12, 10, 8)),
    goldTrimMat,
  );
  noseCap.scale.set(1.0, 0.75, 1.5);
  noseCap.position.set(0, 0.52, -3.88);
  group.add(noseCap);

  const railGeo = trackG(new THREE.CapsuleGeometry(0.045, 2.0, 4, 8));
  railGeo.rotateX(Math.PI / 2);
  const leftRail = new THREE.Mesh(railGeo, woodDeckMat);
  leftRail.position.set(-0.74, 0.5, -1.05);
  const rightRail = new THREE.Mesh(railGeo, woodDeckMat);
  rightRail.position.set(0.74, 0.5, -1.05);
  group.add(leftRail, rightRail);

  // 6. Dynamic White-Water Bow V-Wakes (hidden/thin when slow, big foaming spray when rowing fast!)
  const wakeGeo = trackG(new THREE.PlaneGeometry(0.42, 4.4));
  wakeGeo.rotateX(-Math.PI / 2);
  wakeGeo.translate(0, 0, 2.1);

  const leftWakeMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );
  const rightWakeMat = trackM(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );

  const leftWake = new THREE.Mesh(wakeGeo, leftWakeMat);
  leftWake.position.set(-0.22, 0.04, -3.7);
  leftWake.rotation.y = -0.34;
  leftWake.userData.__noOutline = true;

  const rightWake = new THREE.Mesh(wakeGeo, rightWakeMat);
  rightWake.position.set(0.22, 0.04, -3.7);
  rightWake.rotation.y = 0.34;
  rightWake.userData.__noOutline = true;

  group.add(leftWake, rightWake);

  return { group, geos, mats, leftWake, rightWake, leftWakeMat, rightWakeMat };
}

export class RemoWorld3D {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private renderCfg: ThreeRenderConfig;
  private disposed = false;
  private onContextLost: ((ev: Event) => void) | null = null;

  private riverCurve: THREE.CatmullRomCurve3;
  private riverLengthM: number;
  private waterTex: THREE.CanvasTexture;
  private bankTex: THREE.CanvasTexture;
  private waterfallTex: THREE.CanvasTexture;
  private trackedTextures: THREE.Texture[] = [];

  private boatRig: ReturnType<typeof createMokoBoatBowGroup>;
  private duckRig: THREE.Group;
  private duckWakeLeft: THREE.Mesh;
  private duckWakeRight: THREE.Mesh;
  private p1LeftPaddle: PaddleRig;
  private p1RightPaddle: PaddleRig;
  private p2LeftPaddle: PaddleRig;
  private p2RightPaddle: PaddleRig;
  private isTwoPlayers: boolean;

  private drops: SplashDrop[] = [];
  private ripples: WaterRippleRing[] = [];
  private clouds: THREE.Group[] = [];
  private balloons: AnimatedBalloonVisual[] = [];
  private dinoCameos: AnimatedDinoCameo[] = [];
  private gateVisuals: AnimatedGateVisual[] = [];
  private riverGates: RiverGateDef[] = [];
  private flags: Array<{ mesh: THREE.Mesh; baseRotY: number; phase: number }> = [];
  private trackedGeos: THREE.BufferGeometry[] = [];
  private trackedMats: THREE.Material[] = [];

  private dropGeo = new THREE.SphereGeometry(0.085, 6, 6);
  private rippleGeo = new THREE.RingGeometry(0.18, 0.28, 18);

  constructor(
    container: HTMLElement,
    playerCount: 1 | 2,
    onLost?: () => void,
  ) {
    this.container = container;
    this.isTwoPlayers = playerCount === 2;
    const cfg = getThreeRenderConfig();
    this.renderCfg = cfg;

    this.renderer = createSafeWebGLRenderer({
      alpha: false,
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
    this.renderer.shadowMap.enabled = false;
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
    this.scene.background = new THREE.Color('#7DD3FC');
    this.scene.fog = new THREE.Fog('#BAE6FD', 45, 148);

    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.12, 220);

    if (cfg.useEnvMap) {
      try {
        this.pmremGen = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGen.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
      } catch {
        // Optional on TV
      }
    }

    // Bright Sunny Outdoor Lighting Rig
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x15803d, 1.28);
    hemi.position.set(0, 60, 0);
    const sun = new THREE.DirectionalLight(0xfffbeb, 1.65);
    sun.position.set(45, 72, 25);
    const rim = new THREE.DirectionalLight(0xbae6fd, 0.55);
    rim.position.set(-40, 22, -35);
    this.scene.add(hemi, sun, rim);

    // Closed Scenic Winding River Spline (~720m loop with graceful river bends!)
    const controlPts = [
      new THREE.Vector3(0, 0, 110),
      new THREE.Vector3(-24, 0, 82),
      new THREE.Vector3(-68, 0, 56),
      new THREE.Vector3(-104, 0, 16),
      new THREE.Vector3(-112, 0, -34),
      new THREE.Vector3(-82, 0, -80),
      new THREE.Vector3(-34, 0, -108),
      new THREE.Vector3(24, 0, -112),
      new THREE.Vector3(76, 0, -86),
      new THREE.Vector3(112, 0, -42),
      new THREE.Vector3(106, 0, 14),
      new THREE.Vector3(82, 0, 62),
      new THREE.Vector3(44, 0, 98),
    ];
    this.riverCurve = new THREE.CatmullRomCurve3(controlPts, true, 'catmullrom', 0.5);
    this.riverLengthM = this.riverCurve.getLength();

    const maxAniso = getMaxTextureAnisotropy(this.renderer);
    this.waterTex = makeRiverWaterTexture();
    this.waterTex.anisotropy = maxAniso;
    this.waterTex.repeat.set(1, Math.round(this.riverLengthM / 8));

    this.bankTex = makeRiverbankMeadowTexture();
    this.bankTex.anisotropy = maxAniso;
    this.bankTex.repeat.set(1, Math.round(this.riverLengthM / 12));

    this.waterfallTex = makeWaterfallTexture();
    this.waterfallTex.anisotropy = maxAniso;
    this.waterfallTex.repeat.set(1, 2.2);

    this.buildRiverAndBanks();
    this.buildScenicLandscape();
    this.buildThematicZonesAndGates();
    this.loadDinosaurCameos();

    // First-Person Boat Bow & Paddles
    this.boatRig = createMokoBoatBowGroup(this.isTwoPlayers);
    this.scene.add(this.boatRig.group);

    // Friendly Giant Duck Rival ("Liebre") with Moko Rider
    const duckBuilt = this.createMokoDuckRacer();
    this.duckRig = duckBuilt.group;
    this.duckWakeLeft = duckBuilt.wakeLeft;
    this.duckWakeRight = duckBuilt.wakeRight;
    this.scene.add(this.duckRig);

    this.p1LeftPaddle = createFirstPersonPaddleModel('left', 0x0ea5e9, true);
    this.p1RightPaddle = createFirstPersonPaddleModel('right', 0x0ea5e9, true);
    this.p2LeftPaddle = createFirstPersonPaddleModel('left', 0xef4444, true);
    this.p2RightPaddle = createFirstPersonPaddleModel('right', 0xef4444, true);

    this.boatRig.group.add(
      this.p1LeftPaddle.group,
      this.p1RightPaddle.group,
      this.p2LeftPaddle.group,
      this.p2RightPaddle.group,
    );

    if (!this.isTwoPlayers) {
      this.p2LeftPaddle.group.visible = false;
      this.p2RightPaddle.group.visible = false;
    }

    // Pooled Splash Droplets & Water Ripple Rings
    for (let i = 0; i < 42; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : 0xbae6fd,
        transparent: true,
        opacity: 0,
      });
      const mesh = new THREE.Mesh(this.dropGeo, mat);
      mesh.visible = false;
      mesh.userData.__noOutline = true;
      this.scene.add(mesh);
      this.drops.push({ mesh, mat, active: false, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.5 });
    }

    this.rippleGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.rippleGeo, mat);
      mesh.visible = false;
      mesh.userData.__noOutline = true;
      this.scene.add(mesh);
      this.ripples.push({ mesh, mat, active: false, life: 0, maxLife: 0.7 });
    }

    this.resize();
    this.updatePoseAndCamera(0, 0, 0, {
      p1Left: { x: -0.92, y: 0.08, pullZ: 0, dip: 0.1, flash: 0 },
      p1Right: { x: 0.92, y: 0.08, pullZ: 0, dip: 0.1, flash: 0 },
    }, 0.016);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.trackedGeos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.trackedMats.push(m);
    return m;
  }

  public getRiverLengthM(): number {
    return this.riverLengthM;
  }

  public getGates(): RiverGateDef[] {
    return this.riverGates;
  }

  public sampleRiver(distanceM: number, outPos: THREE.Vector3, outTan: THREE.Vector3, outRight: THREE.Vector3): void {
    const wrapped = ((distanceM % this.riverLengthM) + this.riverLengthM) % this.riverLengthM;
    const u = wrapped / this.riverLengthM;
    this.riverCurve.getPointAt(u, outPos);
    this.riverCurve.getTangentAt(u, outTan);
    outTan.y = 0;
    outTan.normalize();
    outRight.crossVectors(outTan, _vUp).normalize();
  }

  private buildRiverAndBanks(): void {
    const N = LOOP_SAMPLES;
    const posWater: number[] = [];
    const uvWater: number[] = [];
    const idxWater: number[] = [];

    const posLeftBank: number[] = [];
    const uvLeftBank: number[] = [];
    const idxLeftBank: number[] = [];

    const posRightBank: number[] = [];
    const uvRightBank: number[] = [];
    const idxRightBank: number[] = [];

    const pt = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const right = new THREE.Vector3();

    for (let i = 0; i <= N; i++) {
      const u = (i % N) / N;
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();
      const vCoord = i / N;

      // Water surface ribbon (-RIVER_HALF_WIDTH .. +RIVER_HALF_WIDTH)
      const wl = pt.clone().addScaledVector(right, -RIVER_HALF_WIDTH);
      const wr = pt.clone().addScaledVector(right, RIVER_HALF_WIDTH);
      posWater.push(wl.x, 0, wl.z, wr.x, 0, wr.z);
      uvWater.push(0, vCoord, 1, vCoord);

      // Left Bank (-RIVER_HALF_WIDTH+0.2 rising gently to -BANK_OUTER_HALF_WIDTH)
      const lbInner = pt.clone().addScaledVector(right, -RIVER_HALF_WIDTH + 0.35);
      const lbMid = pt.clone().addScaledVector(right, -(RIVER_HALF_WIDTH + 6.5));
      const lbOuter = pt.clone().addScaledVector(right, -BANK_OUTER_HALF_WIDTH);
      posLeftBank.push(
        lbInner.x, -0.04, lbInner.z,
        lbMid.x, 0.95 + Math.sin(u * Math.PI * 10) * 0.35, lbMid.z,
        lbOuter.x, 5.2 + Math.cos(u * Math.PI * 8) * 1.4, lbOuter.z,
      );
      uvLeftBank.push(0, vCoord, 0.25, vCoord, 1, vCoord);

      // Right Bank
      const rbInner = pt.clone().addScaledVector(right, RIVER_HALF_WIDTH - 0.35);
      const rbMid = pt.clone().addScaledVector(right, RIVER_HALF_WIDTH + 6.5);
      const rbOuter = pt.clone().addScaledVector(right, BANK_OUTER_HALF_WIDTH);
      posRightBank.push(
        rbInner.x, -0.04, rbInner.z,
        rbMid.x, 0.95 + Math.cos(u * Math.PI * 10) * 0.35, rbMid.z,
        rbOuter.x, 5.2 + Math.sin(u * Math.PI * 8) * 1.4, rbOuter.z,
      );
      uvRightBank.push(0, vCoord, 0.25, vCoord, 1, vCoord);

      if (i < N) {
        const wi = i * 2;
        idxWater.push(wi, wi + 1, wi + 2, wi + 1, wi + 3, wi + 2);

        const bi = i * 3;
        // Left bank strips (inward -> mid -> outer)
        idxLeftBank.push(bi, bi + 3, bi + 1, bi + 1, bi + 3, bi + 4);
        idxLeftBank.push(bi + 1, bi + 4, bi + 2, bi + 2, bi + 4, bi + 5);

        // Right bank strips
        idxRightBank.push(bi, bi + 1, bi + 3, bi + 1, bi + 4, bi + 3);
        idxRightBank.push(bi + 1, bi + 2, bi + 4, bi + 2, bi + 5, bi + 4);
      }
    }

    const buildRibbonMesh = (
      positions: number[],
      uvs: number[],
      indices: number[],
      mat: THREE.Material,
    ) => {
      const geo = this.trackGeo(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.__noOutline = true;
      freezeStaticHierarchy(mesh);
      this.scene.add(mesh);
      return mesh;
    };

    const waterMat = this.trackMat(
      createCartoonMaterial({
        map: this.waterTex,
        roughness: 0.16,
        metalness: 0.08,
      }),
    );
    const bankMat = this.trackMat(
      createCartoonMaterial({
        map: this.bankTex,
        roughness: 0.85,
        metalness: 0.02,
      }),
    );

    buildRibbonMesh(posWater, uvWater, idxWater, waterMat);
    buildRibbonMesh(posLeftBank, uvLeftBank, idxLeftBank, bankMat);
    buildRibbonMesh(posRightBank, uvRightBank, idxRightBank, bankMat);
  }

  private buildScenicLandscape(): void {
    const pt = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const right = new THREE.Vector3();

    // 1. Pine Forests & Rounded Moko Trees via InstancedMesh (lightweight on Smart TV!)
    const TREE_COUNT = 160;
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.42, 2.2, 7));
    trunkGeo.translate(0, 1.1, 0);
    const crownLowGeo = this.trackGeo(new THREE.ConeGeometry(1.75, 3.2, 8));
    crownLowGeo.translate(0, 3.3, 0);
    const crownTopGeo = this.trackGeo(new THREE.ConeGeometry(1.22, 2.5, 8));
    crownTopGeo.translate(0, 5.0, 0);

    const trunkMat = this.trackMat(createCartoonMaterial({ color: 0x78350f, roughness: 0.9 }));
    const foliageMat = this.trackMat(createCartoonMaterial({ roughness: 0.65 }));

    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, TREE_COUNT);
    const lowInst = new THREE.InstancedMesh(crownLowGeo, foliageMat, TREE_COUNT);
    const topInst = new THREE.InstancedMesh(crownTopGeo, foliageMat, TREE_COUNT);

    const treePalette = [0x16a34a, 0x22c55e, 0x15803d, 0x65a30d, 0x059669];
    for (let i = 0; i < TREE_COUNT; i++) {
      const u = (i / TREE_COUNT + ((i * 17) % 13) * 0.0014) % 1;
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();

      const side = i % 2 === 0 ? -1 : 1;
      const distOut = RIVER_HALF_WIDTH + 5.2 + ((i * 37) % 24);
      const wx = pt.x + right.x * side * distOut;
      const wz = pt.z + right.z * side * distOut;
      const wy = distOut > RIVER_HALF_WIDTH + 12 ? 1.3 : 0.65;
      const sc = 0.85 + ((i * 23) % 10) * 0.065;

      _dummy.position.set(wx, wy, wz);
      _dummy.rotation.set(0, ((i * 73) % 628) / 100, 0);
      _dummy.scale.setScalar(sc);
      _dummy.updateMatrix();

      trunkInst.setMatrixAt(i, _dummy.matrix);
      lowInst.setMatrixAt(i, _dummy.matrix);
      topInst.setMatrixAt(i, _dummy.matrix);

      _color.setHex(treePalette[i % treePalette.length]);
      lowInst.setColorAt(i, _color);
      _color.offsetHSL(0, 0, 0.06);
      topInst.setColorAt(i, _color);
    }
    [trunkInst, lowInst, topInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      freezeStaticHierarchy(inst);
      this.scene.add(inst);
    });
    if (lowInst.instanceColor) lowInst.instanceColor.needsUpdate = true;
    if (topInst.instanceColor) topInst.instanceColor.needsUpdate = true;

    // 2. Instanced Riverbank Rocks & Pebbles
    const ROCK_COUNT = 84;
    const rockGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.95, 0));
    const rockMat = this.trackMat(createCartoonMaterial({ roughness: 0.78 }));
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, ROCK_COUNT);
    const rockPalette = [0x94a3b8, 0x64748b, 0x78716c, 0xa8a29e];

    for (let i = 0; i < ROCK_COUNT; i++) {
      const u = (i / ROCK_COUNT + 0.013) % 1;
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();

      const side = i % 3 === 0 ? -1 : 1;
      const distOut = RIVER_HALF_WIDTH + 0.4 + ((i * 19) % 7) * 0.65;
      _dummy.position.set(
        pt.x + right.x * side * distOut,
        0.18,
        pt.z + right.z * side * distOut,
      );
      _dummy.rotation.set((i % 5) * 0.4, (i % 7) * 0.7, (i % 3) * 0.3);
      const sx = 0.7 + (i % 5) * 0.28;
      const sy = 0.45 + (i % 3) * 0.18;
      _dummy.scale.set(sx, sy, sx * 0.9);
      _dummy.updateMatrix();
      rockInst.setMatrixAt(i, _dummy.matrix);
      _color.setHex(rockPalette[i % rockPalette.length]);
      rockInst.setColorAt(i, _color);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    rockInst.computeBoundingSphere();
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    freezeStaticHierarchy(rockInst);
    this.scene.add(rockInst);

    // 3. Distant Snow-Capped Mountain Ring (closes horizon smoothly)
    const mtnMat = this.trackMat(createCartoonMaterial({ color: 0x475569, roughness: 0.88 }));
    const snowMat = this.trackMat(createCartoonMaterial({ color: 0xf8fafc, roughness: 0.5 }));
    const mtnGeo = this.trackGeo(new THREE.ConeGeometry(28, 42, 7));
    const snowGeo = this.trackGeo(new THREE.ConeGeometry(11.5, 17, 7));

    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const radius = 165 + (i % 3) * 18;
      const mGroup = new THREE.Group();
      const base = new THREE.Mesh(mtnGeo, mtnMat);
      base.position.y = 18;
      const cap = new THREE.Mesh(snowGeo, snowMat);
      cap.position.y = 30.8;
      mGroup.add(base, cap);
      mGroup.position.set(Math.cos(ang) * radius, 0, Math.sin(ang) * radius);
      const sc = 0.9 + (i % 4) * 0.25;
      mGroup.scale.set(sc, sc * (0.9 + (i % 3) * 0.18), sc);
      mGroup.rotation.y = ang;
      mGroup.traverse((o) => {
        o.userData.__noOutline = true;
      });
      freezeStaticHierarchy(mGroup);
      this.scene.add(mGroup);
    }

    // 4. Three Scenic Wooden Arch Bridges Spanning the River + Pennant Flags!
    const bridgeWoodMat = this.trackMat(createCartoonMaterial({ color: 0xb45309, roughness: 0.65 }));
    const bridgeDeckMat = this.trackMat(createCartoonMaterial({ color: 0xd97706, roughness: 0.55 }));
    const flagColors = [0xfacc15, 0x0ea5e9, 0xef4444, 0x22c55e];

    [0.2, 0.52, 0.82].forEach((u, bIdx) => {
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();

      const bridge = new THREE.Group();
      bridge.position.copy(pt);
      bridge.rotation.y = Math.atan2(tan.x, tan.z);

      const spanW = RIVER_HALF_WIDTH * 2 + 5.5;
      const deck = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(spanW, 0.45, 2.6)),
        bridgeDeckMat,
      );
      deck.position.set(0, 4.4, 0);
      bridge.add(deck);

      const railGeo = this.trackGeo(new THREE.BoxGeometry(spanW, 0.16, 0.16));
      for (const rz of [-1.15, 1.15]) {
        const rail = new THREE.Mesh(railGeo, bridgeWoodMat);
        rail.position.set(0, 5.25, rz);
        bridge.add(rail);
      }

      // Bridge Piers on riverbanks
      const pierGeo = this.trackGeo(new THREE.CylinderGeometry(0.45, 0.55, 5.6, 8));
      for (const px of [-(RIVER_HALF_WIDTH + 0.6), RIVER_HALF_WIDTH + 0.6]) {
        for (const pz of [-0.95, 0.95]) {
          const pier = new THREE.Mesh(pierGeo, bridgeWoodMat);
          pier.position.set(px, 2.3, pz);
          bridge.add(pier);
        }
      }

      // Cheerful Moko Flag on top of bridge
      const pole = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 2.2, 6)),
        bridgeWoodMat,
      );
      pole.position.set(0, 6.1, -1.15);
      bridge.add(pole);

      const clothGeo = this.trackGeo(new THREE.PlaneGeometry(1.15, 0.7));
      clothGeo.translate(0.58, 0, 0);
      const clothMat = this.trackMat(
        createCartoonMaterial({
          color: flagColors[bIdx % flagColors.length],
          side: THREE.DoubleSide,
          roughness: 0.5,
        }),
      );
      const cloth = new THREE.Mesh(clothGeo, clothMat);
      cloth.position.set(0, 6.85, -1.15);
      cloth.userData.__noOutline = true;
      bridge.add(cloth);
      this.flags.push({ mesh: cloth, baseRotY: 0, phase: bIdx * 1.4 });

      this.scene.add(bridge);
    });

    // 5. Two Cozy Alpine Riverside Cabins
    const cabinWallMat = this.trackMat(createCartoonMaterial({ color: 0xfef3c7, roughness: 0.75 }));
    const cabinRoofMat = this.trackMat(createCartoonMaterial({ color: 0xdc2626, roughness: 0.55 }));
    [0.36, 0.7].forEach((u, idx) => {
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();

      const side = idx === 0 ? -1 : 1;
      const cabin = new THREE.Group();
      const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 3.0, 3.6)), cabinWallMat);
      body.position.y = 1.5;
      const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(3.6, 2.2, 4)), cabinRoofMat);
      roof.position.y = 4.05;
      roof.rotation.y = Math.PI / 4;
      const door = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.9, 1.7, 0.14)), bridgeWoodMat);
      door.position.set(0, 0.85, 1.82);
      cabin.add(body, roof, door);

      cabin.position.copy(pt).addScaledVector(right, side * (RIVER_HALF_WIDTH + 9.2));
      cabin.position.y = 0.85;
      cabin.lookAt(pt.x, 0.85, pt.z);
      freezeStaticHierarchy(cabin);
      this.scene.add(cabin);
    });

    // 6. Sunlit Puffy Sky Clouds
    const cloudMat = this.trackMat(createCartoonMaterial({ color: 0xffffff, roughness: 0.9 }));
    const cMainGeo = this.trackGeo(new THREE.SphereGeometry(4.2, 10, 8));
    const cSideGeo = this.trackGeo(new THREE.SphereGeometry(3.1, 10, 8));
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const r = 115 + (i % 3) * 24;
      const cg = new THREE.Group();
      const m1 = new THREE.Mesh(cMainGeo, cloudMat);
      const m2 = new THREE.Mesh(cSideGeo, cloudMat);
      m2.position.set(-3.8, -0.5, 0);
      const m3 = new THREE.Mesh(cSideGeo, cloudMat);
      m3.position.set(3.8, -0.5, 0);
      [m1, m2, m3].forEach((m) => {
        m.userData.__noOutline = true;
      });
      cg.add(m1, m2, m3);
      cg.position.set(Math.cos(ang) * r, 38 + (i % 4) * 5, Math.sin(ang) * r);
      cg.scale.setScalar(1.0 + (i % 3) * 0.28);
      this.scene.add(cg);
      this.clouds.push(cg);
    }
  }

  private createMokoDuckRacer(): {
    group: THREE.Group;
    wakeLeft: THREE.Mesh;
    wakeRight: THREE.Mesh;
  } {
    const group = new THREE.Group();
    const duckMat = this.trackMat(createCartoonMaterial({ color: 0xfacc15, roughness: 0.28 }));
    const beakMat = this.trackMat(createCartoonMaterial({ color: 0xf97316, roughness: 0.35 }));
    const whiteMat = this.trackMat(createCartoonMaterial({ color: 0xffffff, roughness: 0.35 }));
    const darkMat = this.trackMat(createCartoonMaterial({ color: 0x0f172a, roughness: 0.4 }));
    const mokoRedMat = this.trackMat(createCartoonMaterial({ color: 0xef4444, roughness: 0.32 }));

    // Giant Duck Floaty Hull (faces -Z)
    const body = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(1.1, 14, 10)), duckMat);
    body.scale.set(0.95, 0.52, 1.35);
    body.position.set(0, 0.34, 0.1);
    group.add(body);

    const neck = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.42, 0.85, 10)), duckMat);
    neck.position.set(0, 0.85, -0.92);
    neck.rotation.x = 0.22;
    group.add(neck);

    const head = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.5, 12, 10)), duckMat);
    head.position.set(0, 1.42, -1.08);
    group.add(head);

    const beak = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.16, 0.28, 0.55, 10)), beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.scale.set(1.2, 1, 0.55);
    beak.position.set(0, 1.32, -1.58);
    group.add(beak);

    const eyeGeo = this.trackGeo(new THREE.SphereGeometry(0.085, 8, 8));
    const pupilGeo = this.trackGeo(new THREE.SphereGeometry(0.045, 6, 6));
    for (const sx of [-0.22, 0.22]) {
      const ew = new THREE.Mesh(eyeGeo, whiteMat);
      ew.position.set(sx, 1.54, -1.42);
      const ep = new THREE.Mesh(pupilGeo, darkMat);
      ep.position.set(sx * 1.02, 1.54, -1.48);
      group.add(ew, ep);
    }

    // Side Wings + Cute Upward Tail
    const wingGeo = this.trackGeo(new THREE.SphereGeometry(0.45, 10, 8));
    for (const sx of [-1, 1]) {
      const wing = new THREE.Mesh(wingGeo, duckMat);
      wing.scale.set(0.35, 0.65, 1.45);
      wing.position.set(sx * 0.98, 0.5, 0.15);
      wing.rotation.z = -sx * 0.25;
      group.add(wing);
    }
    const tail = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.34, 0.72, 7)), duckMat);
    tail.position.set(0, 0.76, 1.46);
    tail.rotation.x = 0.7;
    group.add(tail);

    // Cheerful Moko Rojo Rider sitting inside duck floaty
    const riderBody = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.48, 12, 10)), mokoRedMat);
    riderBody.position.set(0, 0.92, 0.05);
    group.add(riderBody);

    for (const sx of [-0.14, 0.14]) {
      const rEye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.075, 8, 8)), whiteMat);
      rEye.position.set(sx, 1.05, 0.44);
      const rPupil = new THREE.Mesh(pupilGeo, darkMat);
      rPupil.position.set(sx, 1.05, 0.49);
      group.add(rEye, rPupil);
    }

    // Duck V-Wake Foam behind tail
    const wakeGeo = this.trackGeo(new THREE.PlaneGeometry(0.38, 2.8));
    wakeGeo.rotateX(-Math.PI / 2);
    wakeGeo.translate(0, 0, 1.4);
    const wakeMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    const wakeLeft = new THREE.Mesh(wakeGeo, wakeMat);
    wakeLeft.position.set(-0.62, 0.04, 1.15);
    wakeLeft.rotation.y = -0.3;
    wakeLeft.userData.__noOutline = true;

    const wakeRight = new THREE.Mesh(wakeGeo, wakeMat);
    wakeRight.position.set(0.62, 0.04, 1.15);
    wakeRight.rotation.y = 0.3;
    wakeRight.userData.__noOutline = true;

    group.add(wakeLeft, wakeRight);
    return { group, wakeLeft, wakeRight };
  }

  private buildThematicZonesAndGates(): void {
    const pt = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const right = new THREE.Vector3();

    // ZONE 2 (u ~ 0.29 - 0.34): Towering Cliff Waterfall + Giant Rainbow Arch across River!
    this.riverCurve.getPointAt(0.29, pt);
    this.riverCurve.getTangentAt(0.29, tan);
    tan.y = 0;
    tan.normalize();
    right.crossVectors(tan, _vUp).normalize();

    const cliffGroup = new THREE.Group();
    const cliffPos = pt.clone().addScaledVector(right, RIVER_HALF_WIDTH + 6.2);
    cliffGroup.position.set(cliffPos.x, 0, cliffPos.z);
    cliffGroup.lookAt(pt.x, 0, pt.z);

    const cliffMat = this.trackMat(createCartoonMaterial({ color: 0x64748b, roughness: 0.88 }));
    const cliffCapMat = this.trackMat(createCartoonMaterial({ color: 0x22c55e, roughness: 0.72 }));
    const cliffRock = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(14, 15.5, 8)), cliffMat);
    cliffRock.position.set(0, 7.2, -3.4);
    const cliffGrass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(14.6, 1.2, 8.6)), cliffCapMat);
    cliffGrass.position.set(0, 15.1, -3.4);
    cliffGroup.add(cliffRock, cliffGrass);

    // Animated Waterfall Ribbon cascading down the cliff into the river
    const wfMat = this.trackMat(
      createCartoonMaterial({
        map: this.waterfallTex,
        roughness: 0.2,
        metalness: 0.05,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.2,
      }),
    );
    const wfMesh = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(5.6, 15.6)), wfMat);
    wfMesh.position.set(0, 7.6, 1.05);
    wfMesh.rotation.x = -0.11;
    wfMesh.userData.__noOutline = true;
    cliffGroup.add(wfMesh);

    // White Foam Splash Clouds at waterfall base
    const foamMat = this.trackMat(createCartoonMaterial({ color: 0xf8fafc, roughness: 0.5 }));
    const foamGeo = this.trackGeo(new THREE.SphereGeometry(1.15, 8, 7));
    for (let i = -2; i <= 2; i++) {
      const fMesh = new THREE.Mesh(foamGeo, foamMat);
      fMesh.position.set(i * 1.1, 0.45 + (Math.abs(i) % 2) * 0.3, 2.25);
      fMesh.scale.set(1.1, 0.65, 1.0);
      fMesh.userData.__noOutline = true;
      cliffGroup.add(fMesh);
    }
    this.scene.add(cliffGroup);

    // Giant Rainbow Arch spanning river at u = 0.34
    this.riverCurve.getPointAt(0.34, pt);
    this.riverCurve.getTangentAt(0.34, tan);
    tan.y = 0;
    tan.normalize();

    const rainbowGroup = new THREE.Group();
    rainbowGroup.position.copy(pt);
    rainbowGroup.rotation.y = Math.atan2(-tan.x, -tan.z);

    const rainbowColors = [0xef4444, 0xf97316, 0xfacc15, 0x22c55e, 0x38bdf8, 0xa855f7];
    rainbowColors.forEach((hex, idx) => {
      const radius = 15.6 - idx * 0.72;
      const bandGeo = this.trackGeo(new THREE.TorusGeometry(radius, 0.36, 8, 28, Math.PI));
      const bandMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.9,
        }),
      );
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.userData.__noOutline = true;
      rainbowGroup.add(band);
    });

    // Fluffy cloud bases on both riverbanks holding the rainbow
    const rbCloudGeo = this.trackGeo(new THREE.SphereGeometry(2.1, 10, 8));
    for (const sx of [-13.5, 13.5]) {
      const c1 = new THREE.Mesh(rbCloudGeo, foamMat);
      c1.position.set(sx, 0.9, 0);
      const c2 = new THREE.Mesh(rbCloudGeo, foamMat);
      c2.position.set(sx * 0.86, 0.6, 1.3);
      c2.scale.setScalar(0.78);
      c1.userData.__noOutline = true;
      c2.userData.__noOutline = true;
      rainbowGroup.add(c1, c2);
    }
    freezeStaticHierarchy(rainbowGroup);
    this.scene.add(rainbowGroup);

    // ZONE 3 (u ~ 0.50 - 0.71): Hot-Air Balloons with Moko Smiling Faces!
    const balloonSpecs = [
      { u: 0.5, side: -9.5, y: 15.5, primary: '#0EA5E9', stripe: '#FACC15', scale: 1.05 },
      { u: 0.56, side: 10.5, y: 18.0, primary: '#EF4444', stripe: '#FFFFFF', scale: 1.15 },
      { u: 0.61, side: -8.5, y: 14.5, primary: '#22C55E', stripe: '#FDE047', scale: 0.98 },
      { u: 0.66, side: 9.0, y: 16.5, primary: '#F59E0B', stripe: '#0284C7', scale: 1.1 },
      { u: 0.71, side: -10.5, y: 19.0, primary: '#A855F7', stripe: '#F472B6', scale: 1.05 },
    ];
    const balloonSphereGeo = this.trackGeo(new THREE.SphereGeometry(3.2, 16, 12));
    const balloonConeGeo = this.trackGeo(new THREE.CylinderGeometry(1.9, 0.85, 1.8, 12));
    const basketGeo = this.trackGeo(new THREE.BoxGeometry(1.35, 1.05, 1.35));
    const ropeGeo = this.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 4));
    const wickerMat = this.trackMat(createCartoonMaterial({ color: 0xb45309, roughness: 0.75 }));
    const ropeMat = this.trackMat(createCartoonMaterial({ color: 0xfef3c7, roughness: 0.8 }));

    balloonSpecs.forEach((b, idx) => {
      this.riverCurve.getPointAt(b.u, pt);
      this.riverCurve.getTangentAt(b.u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();

      const faceTex = makeMokoBalloonFaceTexture(b.primary, b.stripe);
      this.trackedTextures.push(faceTex);

      const envMat = this.trackMat(createCartoonMaterial({ map: faceTex, roughness: 0.42 }));
      const bGroup = new THREE.Group();

      const envelope = new THREE.Mesh(balloonSphereGeo, envMat);
      envelope.scale.set(1, 1.15, 1);
      envelope.position.y = 2.6;
      const skirt = new THREE.Mesh(balloonConeGeo, envMat);
      skirt.position.y = 0.2;

      const basket = new THREE.Mesh(basketGeo, wickerMat);
      basket.position.y = -2.25;
      bGroup.add(envelope, skirt, basket);

      for (const rx of [-0.52, 0.52]) {
        for (const rz of [-0.52, 0.52]) {
          const rope = new THREE.Mesh(ropeGeo, ropeMat);
          rope.position.set(rx, -0.95, rz);
          bGroup.add(rope);
        }
      }

      bGroup.position.copy(pt).addScaledVector(right, b.side);
      bGroup.position.y = b.y;
      bGroup.rotation.y = Math.atan2(-tan.x, -tan.z);
      bGroup.scale.setScalar(b.scale);
      this.scene.add(bGroup);
      this.balloons.push({ group: bGroup, baseY: b.y, phase: idx * 1.3 });
    });

    // ZONE 4 (u ~ 0.79 - 0.91): Festive Wooden Pier + Hanging Color Garlands + Lanterns!
    const pierWoodMat = this.trackMat(createCartoonMaterial({ color: 0x92400e, roughness: 0.7 }));
    const pierDeckMat = this.trackMat(createCartoonMaterial({ color: 0xd97706, roughness: 0.55 }));
    const lanternColors = [0xfacc15, 0xef4444, 0x38bdf8, 0x4ade80, 0xf472b6];
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 2.8, 7));
    const lanternGeo = this.trackGeo(new THREE.SphereGeometry(0.32, 8, 8));
    const deckGeo = this.trackGeo(new THREE.BoxGeometry(3.2, 0.28, 7.2));

    for (let i = 0; i < 8; i++) {
      const u = 0.795 + i * 0.015;
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();
      right.crossVectors(tan, _vUp).normalize();
      const rotY = Math.atan2(-tan.x, -tan.z);

      for (const side of [-1, 1]) {
        const pierPiece = new THREE.Group();
        pierPiece.position.copy(pt).addScaledVector(right, side * (RIVER_HALF_WIDTH + 0.5));
        pierPiece.rotation.y = rotY;

        const deck = new THREE.Mesh(deckGeo, pierDeckMat);
        deck.position.y = 0.52;
        const post = new THREE.Mesh(postGeo, pierWoodMat);
        post.position.set(-side * 1.2, 1.4, 0);

        const lCol = lanternColors[(i + (side > 0 ? 2 : 0)) % lanternColors.length];
        const lMat = this.trackMat(
          createCartoonMaterial({ color: lCol, emissive: lCol, emissiveIntensity: 0.35, roughness: 0.25 }),
        );
        const lantern = new THREE.Mesh(lanternGeo, lMat);
        lantern.position.set(-side * 1.2, 2.95, 0);

        pierPiece.add(deck, post, lantern);
        freezeStaticHierarchy(pierPiece);
        this.scene.add(pierPiece);
      }
    }

    // 4 Festive Pennant Garland Strings crossing overhead above the water
    const pennantGeo = this.trackGeo(new THREE.ConeGeometry(0.38, 0.85, 3));
    pennantGeo.rotateX(Math.PI);
    const cordGeo = this.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, RIVER_HALF_WIDTH * 2 + 2.4, 6));
    cordGeo.rotateZ(Math.PI / 2);

    [0.805, 0.84, 0.875, 0.91].forEach((u, gIdx) => {
      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();

      const garland = new THREE.Group();
      garland.position.copy(pt);
      garland.rotation.y = Math.atan2(-tan.x, -tan.z);

      const cord = new THREE.Mesh(cordGeo, ropeMat);
      cord.position.y = 6.1;
      garland.add(cord);

      for (let p = -7; p <= 7; p++) {
        const xOff = p * 1.12;
        const sag = (1 - (xOff / 9.2) ** 2) * 0.72;
        const pCol = lanternColors[(Math.abs(p) + gIdx) % lanternColors.length];
        const pMat = this.trackMat(createCartoonMaterial({ color: pCol, roughness: 0.4 }));
        const pen = new THREE.Mesh(pennantGeo, pMat);
        pen.position.set(xOff, 5.72 - sag, 0);
        pen.userData.__noOutline = true;
        garland.add(pen);
      }
      freezeStaticHierarchy(garland);
      this.scene.add(garland);
    });

    // TURBO GATES ALONG CENTER PATH: Alternating Golden Whirlpools & Flower Arches!
    const gateFractions = [0.11, 0.19, 0.27, 0.37, 0.45, 0.54, 0.63, 0.72, 0.82, 0.92];
    const whirlOuterGeo = this.trackGeo(new THREE.TorusGeometry(2.35, 0.19, 8, 26));
    whirlOuterGeo.rotateX(Math.PI / 2);
    const whirlInnerGeo = this.trackGeo(new THREE.TorusGeometry(1.45, 0.14, 8, 22));
    whirlInnerGeo.rotateX(Math.PI / 2);
    const whirlDiscGeo = this.trackGeo(new THREE.CircleGeometry(1.9, 20));
    whirlDiscGeo.rotateX(-Math.PI / 2);
    const sparkGeo = this.trackGeo(new THREE.OctahedronGeometry(0.24, 0));

    const goldRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9 }),
    );
    const cyanRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 }),
    );
    const swirlDiscMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );

    const vineArchGeo = this.trackGeo(new THREE.TorusGeometry(3.85, 0.2, 8, 22, Math.PI));
    const pontoonGeo = this.trackGeo(new THREE.CylinderGeometry(0.42, 0.48, 1.3, 8));
    const vineMat = this.trackMat(createCartoonMaterial({ color: 0x22c55e, roughness: 0.55 }));
    const flowerGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.32, 0));
    const flowerPalette = [0xf43f5e, 0xfacc15, 0xec4899, 0x38bdf8, 0xfb923c];

    gateFractions.forEach((u, idx) => {
      const kind: RiverGateDef['kind'] = idx % 2 === 0 ? 'whirlpool' : 'flower-arch';
      const def: RiverGateDef = {
        id: idx + 1,
        u,
        distanceM: u * this.riverLengthM,
        kind,
      };
      this.riverGates.push(def);

      this.riverCurve.getPointAt(u, pt);
      this.riverCurve.getTangentAt(u, tan);
      tan.y = 0;
      tan.normalize();

      const gateGroup = new THREE.Group();
      gateGroup.position.copy(pt);
      gateGroup.rotation.y = Math.atan2(-tan.x, -tan.z);

      const spinner = new THREE.Group();

      if (kind === 'whirlpool') {
        gateGroup.position.y = 0.08;
        const outer = new THREE.Mesh(whirlOuterGeo, goldRingMat);
        const inner = new THREE.Mesh(whirlInnerGeo, cyanRingMat);
        const disc = new THREE.Mesh(whirlDiscGeo, swirlDiscMat);
        spinner.add(outer, inner, disc);

        for (let s = 0; s < 4; s++) {
          const ang = (s / 4) * Math.PI * 2;
          const sp = new THREE.Mesh(sparkGeo, goldRingMat);
          sp.position.set(Math.cos(ang) * 2.1, 0.42, Math.sin(ang) * 2.1);
          spinner.add(sp);
        }
        spinner.traverse((o) => {
          o.userData.__noOutline = true;
        });
        gateGroup.add(spinner);
      } else {
        // Flower Arch framing the river center so canoe sails cleanly underneath
        const arch = new THREE.Mesh(vineArchGeo, vineMat);
        arch.position.y = 0.35;
        gateGroup.add(arch);

        for (const px of [-3.85, 3.85]) {
          const buoy = new THREE.Mesh(pontoonGeo, pierWoodMat);
          buoy.position.set(px, 0.25, 0);
          gateGroup.add(buoy);
        }

        for (let f = 0; f <= 8; f++) {
          const ang = (f / 8) * Math.PI;
          const fx = Math.cos(ang) * 3.85;
          const fy = 0.35 + Math.sin(ang) * 3.85;
          const fCol = flowerPalette[(f + idx) % flowerPalette.length];
          const fMat = this.trackMat(
            createCartoonMaterial({ color: fCol, emissive: fCol, emissiveIntensity: 0.18, roughness: 0.35 }),
          );
          const flower = new THREE.Mesh(flowerGeo, fMat);
          flower.position.set(fx, fy, (f % 2 === 0 ? 1 : -1) * 0.22);
          gateGroup.add(flower);
        }

        // Hanging golden star spinner at apex of flower arch
        const star = new THREE.Mesh(sparkGeo, goldRingMat);
        star.scale.setScalar(1.85);
        spinner.position.set(0, 3.35, 0);
        spinner.add(star);
        gateGroup.add(spinner);
      }

      this.scene.add(gateGroup);
      this.gateVisuals.push({
        def,
        group: gateGroup,
        spinner,
        baseY: gateGroup.position.y,
        phase: idx * 0.9,
      });
    });
  }

  private loadDinosaurCameos(): void {
    const loader = new GLTFLoader();
    loader.load(
      '/models/dino-friend-tv.glb',
      (gltf) => {
        if (this.disposed) {
          gltf.scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.geometry?.dispose();
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              mats.forEach((m) => {
                if (m) {
                  const std = m as THREE.MeshStandardMaterial;
                  std.map?.dispose();
                  m.dispose();
                }
              });
            }
          });
          return;
        }

        const template = gltf.scene;
        template.updateMatrixWorld(true);

        // Normalize model height (~3.8m) and shift feet cleanly to y = 0
        const box = new THREE.Box3().setFromObject(template);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(0.01, size.y, size.x, size.z);
        const normScale = 3.8 / maxDim;

        const baseHolder = new THREE.Group();
        template.scale.multiplyScalar(normScale);
        template.position.set(
          -center.x * normScale,
          -box.min.y * normScale,
          -center.z * normScale,
        );

        template.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (mesh.geometry) this.trackedGeos.push(mesh.geometry);
          const orig = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const std = orig as THREE.MeshStandardMaterial | undefined;
          const tex = std?.map ?? null;
          if (tex) {
            tex.colorSpace = THREE.SRGBColorSpace;
            this.trackedTextures.push(tex);
          }
          const toonMat = this.trackMat(
            createCartoonMaterial({
              map: tex ?? undefined,
              color: tex ? 0xffffff : 0x4ade80,
              roughness: 0.72,
              metalness: 0.02,
            }),
          );
          if (orig && orig !== toonMat) orig.dispose();
          mesh.material = toonMat;
          mesh.userData.__noOutline = true;
        });

        baseHolder.add(template);

        // Place 3 cheerful dinosaurs on riverbanks facing the canoe path
        const spots = [
          { u: 0.075, side: -1, distOut: RIVER_HALF_WIDTH + 3.8, scale: 1.05, y: 0.35 },
          { u: 0.315, side: -1, distOut: RIVER_HALF_WIDTH + 4.4, scale: 1.15, y: 0.4 },
          { u: 0.64, side: 1, distOut: RIVER_HALF_WIDTH + 4.2, scale: 1.0, y: 0.38 },
        ];
        const pt = new THREE.Vector3();
        const tan = new THREE.Vector3();
        const right = new THREE.Vector3();

        spots.forEach((sp, idx) => {
          this.riverCurve.getPointAt(sp.u, pt);
          this.riverCurve.getTangentAt(sp.u, tan);
          tan.y = 0;
          tan.normalize();
          right.crossVectors(tan, _vUp).normalize();

          const clone = idx === 0 ? baseHolder : baseHolder.clone(true);
          clone.position.copy(pt).addScaledVector(right, sp.side * sp.distOut);
          clone.position.y = sp.y;
          clone.lookAt(pt.x, sp.y, pt.z);
          clone.scale.setScalar(sp.scale);

          this.scene.add(clone);
          this.dinoCameos.push({
            group: clone,
            baseY: sp.y,
            baseRotY: clone.rotation.y,
            baseScale: sp.scale,
            phase: idx * 1.7,
          });
        });
      },
      undefined,
      () => {
        // Non-blocking optional scenery cameo if asset cannot be fetched
      },
    );
  }

  public spawnWaterSplash(side: 'left' | 'right', strength = 1): void {
    if (this.disposed) return;
    const xSign = side === 'left' ? -1 : 1;
    // Transform paddle water entry relative to boatRig (-Z is forward)
    _vPos.set(xSign * 1.18, 0.08, -2.65).applyMatrix4(this.boatRig.group.matrixWorld);

    // Spawn 1 expanding ripple ring on water surface
    for (let i = 0; i < this.ripples.length; i++) {
      const rp = this.ripples[i];
      if (rp.active) continue;
      rp.active = true;
      rp.life = 0;
      rp.maxLife = 0.65;
      rp.mesh.position.set(_vPos.x, 0.03, _vPos.z);
      rp.mesh.scale.setScalar(0.8);
      rp.mat.opacity = 0.72;
      rp.mesh.visible = true;
      break;
    }

    // Spawn 6 water splash droplets
    let spawned = 0;
    const maxSpawn = strength > 0.7 ? 7 : 4;
    for (let i = 0; i < this.drops.length && spawned < maxSpawn; i++) {
      const d = this.drops[i];
      if (d.active) continue;
      d.active = true;
      d.life = 0;
      d.maxLife = 0.42 + Math.random() * 0.22;
      d.mesh.position.set(
        _vPos.x + (Math.random() - 0.5) * 0.22,
        0.12,
        _vPos.z + (Math.random() - 0.5) * 0.22,
      );
      d.vx = xSign * (0.9 + Math.random() * 1.4) * (0.7 + strength * 0.5);
      d.vy = (2.1 + Math.random() * 1.8) * (0.7 + strength * 0.5);
      d.vz = (Math.random() - 0.5) * 1.6;
      d.mat.opacity = 0.9;
      d.mesh.visible = true;
      spawned++;
    }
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

  private updatePoseAndCamera(
    distanceM: number,
    speedMps: number,
    nowMs: number,
    paddles: {
      p1Left: PaddleVisualTarget;
      p1Right: PaddleVisualTarget;
      p2Left?: PaddleVisualTarget;
      p2Right?: PaddleVisualTarget;
    },
    dtSec: number,
  ): void {
    // 1. Place canoe cleanly on the pre-established river path!
    this.sampleRiver(distanceM, _vPos, _vTan, _vRight);
    this.sampleRiver(distanceM + 7.5, _vNext, _dummy.position, _dummy.scale);

    const waveBobY = Math.sin(nowMs * 0.0042) * 0.032 + Math.min(0.05, speedMps * 0.004) * Math.sin(nowMs * 0.011);
    const rollAngle = Math.sin(nowMs * 0.0034) * 0.018;

    // Align boatRig so local -Z points forward along _vTan and local +X points right along _vRight
    this.boatRig.group.position.set(_vPos.x, waveBobY, _vPos.z);
    this.boatRig.group.rotation.set(0, Math.atan2(-_vTan.x, -_vTan.z), rollAngle);
    this.boatRig.group.updateMatrixWorld(true);

    // Bow foam wake scales with speed
    const wakeStrength = THREE.MathUtils.clamp(speedMps / 10, 0.12, 1.0);
    this.boatRig.leftWake.scale.set(0.55 + wakeStrength * 0.75, 1, 0.35 + wakeStrength * 0.9);
    this.boatRig.rightWake.scale.set(0.55 + wakeStrength * 0.75, 1, 0.35 + wakeStrength * 0.9);
    this.boatRig.leftWakeMat.opacity = 0.15 + wakeStrength * 0.55;
    this.boatRig.rightWakeMat.opacity = 0.15 + wakeStrength * 0.55;

    // 2. First-person camera inside canoe looking ahead down the scenic river
    const camHeight = 1.62 + waveBobY * 0.65;
    this.camera.position.set(_vPos.x, camHeight, _vPos.z);
    _vLookTarget.set(_vNext.x, 1.02 + waveBobY * 0.4, _vNext.z);
    this.camera.lookAt(_vLookTarget);

    // Subtle speed FOV rush (62 deg cruising -> 69 deg fast rowing)
    const targetFov = 61 + THREE.MathUtils.clamp(speedMps * 0.62, 0, 8.5);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dtSec);
      this.camera.updateProjectionMatrix();
    }

    // 3. Position first-person paddles (Goalkeeper gloves style in front of camera!)
    const applyPaddlePose = (
      rig: PaddleRig,
      target: PaddleVisualTarget,
      forwardOffsetZ: number,
    ) => {
      const sideSign = rig.side === 'left' ? -1 : 1;
      const targetX = target.x;
      const targetY = 0.94 + target.y - target.dip * 0.32;
      const targetZ = forwardOffsetZ + target.pullZ * 0.42;

      rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, targetX, 20, dtSec);
      rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, targetY, 20, dtSec);
      rig.group.position.z = THREE.MathUtils.damp(rig.group.position.z, targetZ, 20, dtSec);

      // Pitch paddle forward when reaching ahead (pullZ < 0) and sweep backward during stroke (pullZ > 0)
      const targetPitch = 0.14 - target.dip * 0.24 - target.pullZ * 0.65;
      const targetRoll = -sideSign * (0.42 + target.dip * 0.16);
      rig.bladePivot.rotation.x = THREE.MathUtils.damp(rig.bladePivot.rotation.x, targetPitch, 18, dtSec);
      rig.bladePivot.rotation.z = THREE.MathUtils.damp(rig.bladePivot.rotation.z, targetRoll, 16, dtSec);

      rig.bladeMat.emissive.setHex(target.flash > 0.05 ? 0xfacc15 : 0x000000);
      rig.bladeMat.emissiveIntensity = target.flash * 0.55;
    };

    applyPaddlePose(this.p1LeftPaddle, paddles.p1Left, -2.35);
    applyPaddlePose(this.p1RightPaddle, paddles.p1Right, -2.35);

    if (this.isTwoPlayers && paddles.p2Left && paddles.p2Right) {
      this.p2LeftPaddle.group.visible = true;
      this.p2RightPaddle.group.visible = true;
      applyPaddlePose(this.p2LeftPaddle, paddles.p2Left, -2.92);
      applyPaddlePose(this.p2RightPaddle, paddles.p2Right, -2.92);
    } else {
      this.p2LeftPaddle.group.visible = false;
      this.p2RightPaddle.group.visible = false;
    }
  }

  public render(params: {
    distanceM: number;
    duckDistanceM?: number;
    speedMps: number;
    paddles: {
      p1Left: PaddleVisualTarget;
      p1Right: PaddleVisualTarget;
      p2Left?: PaddleVisualTarget;
      p2Right?: PaddleVisualTarget;
    };
    nowMs: number;
    dtSec: number;
  }): void {
    if (this.disposed) return;
    const { distanceM, duckDistanceM = distanceM + 18, speedMps, paddles, nowMs, dtSec } = params;

    // Gentle scrolling water, waterfall shimmer & drifting clouds
    this.waterTex.offset.y = -((nowMs * 0.00018) % 1);
    this.waterfallTex.offset.y = (nowMs * 0.0014) % 1;

    for (let i = 0; i < this.flags.length; i++) {
      const f = this.flags[i];
      f.mesh.rotation.y = f.baseRotY + Math.sin(nowMs * 0.0055 + f.phase) * 0.24;
    }
    for (let i = 0; i < this.clouds.length; i++) {
      this.clouds[i].rotation.y += dtSec * 0.006;
    }
    for (let i = 0; i < this.balloons.length; i++) {
      const b = this.balloons[i];
      b.group.position.y = b.baseY + Math.sin(nowMs * 0.0014 + b.phase) * 1.1;
      b.group.rotation.z = Math.sin(nowMs * 0.0011 + b.phase) * 0.06;
    }
    for (let i = 0; i < this.dinoCameos.length; i++) {
      const d = this.dinoCameos[i];
      const hop = Math.abs(Math.sin(nowMs * 0.0032 + d.phase)) * 0.28;
      d.group.position.y = d.baseY + hop;
      d.group.rotation.y = d.baseRotY + Math.sin(nowMs * 0.0018 + d.phase) * 0.22;
      d.group.rotation.z = Math.sin(nowMs * 0.0032 + d.phase) * 0.05;
    }
    for (let i = 0; i < this.gateVisuals.length; i++) {
      const g = this.gateVisuals[i];
      if (g.def.kind === 'whirlpool') {
        g.spinner.rotation.y += dtSec * 3.4;
        const pulse = 0.94 + Math.sin(nowMs * 0.005 + g.phase) * 0.08;
        g.group.scale.setScalar(pulse);
      } else {
        g.spinner.rotation.y += dtSec * 2.2;
        g.group.position.y = g.baseY + Math.sin(nowMs * 0.003 + g.phase) * 0.08;
      }
    }

    // Position Giant Duck Rival ("Liebre") along river slightly to the right for clean overtakes
    this.sampleRiver(duckDistanceM, _vPos, _vTan, _vRight);
    const duckLatOffset = 1.65 + Math.sin(nowMs * 0.0013) * 0.55;
    const duckBob = Math.sin(nowMs * 0.0048) * 0.08;
    const duckRoll = Math.sin(nowMs * 0.0036) * 0.055;
    this.duckRig.position.set(
      _vPos.x + _vRight.x * duckLatOffset,
      duckBob,
      _vPos.z + _vRight.z * duckLatOffset,
    );
    this.duckRig.rotation.set(0, Math.atan2(-_vTan.x, -_vTan.z), duckRoll);
    const duckWakePulse = 0.75 + Math.sin(nowMs * 0.009) * 0.15;
    this.duckWakeLeft.scale.set(1, 1, duckWakePulse);
    this.duckWakeRight.scale.set(1, 1, duckWakePulse);

    // Update water droplets
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      d.life += dtSec;
      if (d.life >= d.maxLife || d.mesh.position.y < -0.1) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      d.vy -= 8.8 * dtSec;
      d.mesh.position.x += d.vx * dtSec;
      d.mesh.position.y += d.vy * dtSec;
      d.mesh.position.z += d.vz * dtSec;
      d.mat.opacity = 1 - d.life / d.maxLife;
    }

    // Update surface ripple rings
    for (let i = 0; i < this.ripples.length; i++) {
      const rp = this.ripples[i];
      if (!rp.active) continue;
      rp.life += dtSec;
      if (rp.life >= rp.maxLife) {
        rp.active = false;
        rp.mesh.visible = false;
        continue;
      }
      const p = rp.life / rp.maxLife;
      rp.mesh.scale.setScalar(0.8 + p * 3.8);
      rp.mat.opacity = (1 - p) * 0.68;
    }

    this.updatePoseAndCamera(distanceM, speedMps, nowMs, paddles, dtSec);
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.onContextLost) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    }

    for (const d of this.drops) {
      this.scene.remove(d.mesh);
      d.mat.dispose();
    }
    for (const r of this.ripples) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.dropGeo.dispose();
    this.rippleGeo.dispose();

    this.waterTex.dispose();
    this.bankTex.dispose();
    this.waterfallTex.dispose();
    this.trackedTextures.forEach((t) => t.dispose());
    this.boatRig.geos.forEach((g) => g.dispose());
    this.boatRig.mats.forEach((m) => m.dispose());
    this.trackedGeos.forEach((g) => g.dispose());
    this.trackedMats.forEach((m) => m.dispose());

    [
      this.p1LeftPaddle,
      this.p1RightPaddle,
      this.p2LeftPaddle,
      this.p2RightPaddle,
    ].forEach((p) => {
      p.geos.forEach((g) => g.dispose());
      p.materials.forEach((m) => m.dispose());
    });

    this.envRT?.dispose();
    this.pmremGen?.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
