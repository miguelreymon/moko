import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AdaptiveResolutionScaler,
  type CartoonMaterial,
  computeCappedRenderSize,
  createCartoonMaterial,
  createSafeWebGLRenderer,
  getThreeRenderConfig,
  type ThreeRenderConfig,
} from '../../utils/tvPerformance';

export interface ArBlockRenderItem {
  id: number;
  x: number; // normalized 0..1 (left)
  y: number; // normalized 0..1 (top)
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  fill: string;
  accent: string;
  darkShadow: string;
  faceMood: 'cheeky' | 'grumpy' | 'dizzy';
}

export type ArBlocksJudgeOutcome = 'SAFE' | 'HIT_P1' | 'HIT_P2' | 'HIT_BOTH';

interface BlockMeshRig {
  root: THREE.Group;
  bodyMesh: THREE.Mesh;
  bodyMat: CartoonMaterial;
  trimMesh: THREE.Mesh;
  trimMat: CartoonMaterial;
  faceGroup: THREE.Group;
  pupilL: THREE.Mesh;
  pupilR: THREE.Mesh;
  browL: THREE.Mesh;
  browR: THREE.Mesh;
  mouthHappy: THREE.Mesh;
  mouthShock: THREE.Mesh;
  studs: THREE.Mesh[];
  lastWidth: number;
  lastHeight: number;
  lastFill: string;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  rotSpeed: number;
  life: number;
  maxLife: number;
}

const WORLD_W = 16;
const WORLD_H = 9;

function makeRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const rr = Math.min(r, hw * 0.48, hh * 0.48);
  const s = new THREE.Shape();
  s.moveTo(-hw + rr, -hh);
  s.lineTo(hw - rr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + rr);
  s.lineTo(hw, hh - rr);
  s.quadraticCurveTo(hw, hh, hw - rr, hh);
  s.lineTo(-hw + rr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - rr);
  s.lineTo(-hw, -hh + rr);
  s.quadraticCurveTo(-hw, -hh, -hw + rr, -hh);
  return s;
}

function createBeveledBlockGeometry(w: number, h: number): THREE.ExtrudeGeometry {
  const radius = Math.min(w, h) * 0.16;
  const depth = Math.max(0.28, Math.min(0.55, Math.min(w, h) * 0.28));
  const bevel = Math.min(0.08, Math.min(w, h) * 0.045);
  const shape = makeRoundedRectShape(Math.max(0.2, w - bevel * 2), Math.max(0.2, h - bevel * 2), radius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  });
  geo.center();
  return geo;
}

function createTrimFrameGeometry(w: number, h: number): THREE.ExtrudeGeometry {
  const outerW = Math.max(0.24, w * 0.84);
  const outerH = Math.max(0.24, h * 0.84);
  const thickness = Math.min(outerW, outerH) * 0.08;
  const outer = makeRoundedRectShape(outerW, outerH, Math.min(outerW, outerH) * 0.14);
  const hole = makeRoundedRectShape(
    Math.max(0.1, outerW - thickness * 2),
    Math.max(0.1, outerH - thickness * 2),
    Math.min(outerW, outerH) * 0.08,
  );
  outer.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(outer, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
    curveSegments: 5,
  });
  geo.center();
  return geo;
}

export class MokoBlocks3DRenderer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private pmremGen: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private rigs = new Map<number, BlockMeshRig>();
  private particles: BurstParticle[] = [];
  private disposed = false;

  // Shared geometries for faces & particles
  private eyeGeo = new THREE.SphereGeometry(0.16, 16, 12);
  private pupilGeo = new THREE.SphereGeometry(0.085, 12, 10);
  private glossGeo = new THREE.SphereGeometry(0.032, 8, 8);
  private browGeo = new THREE.BoxGeometry(0.24, 0.06, 0.05);
  private mouthHappyGeo = new THREE.TorusGeometry(0.13, 0.038, 8, 16, Math.PI);
  private mouthShockGeo = new THREE.SphereGeometry(0.11, 12, 10);
  private studGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.08, 12);
  private particleGeo = new THREE.OctahedronGeometry(0.14, 0);

  private eyeWhiteMat = createCartoonMaterial({
    color: 0xffffff,
    roughness: 0.15,
    metalness: 0,
  });
  private inkMat = createCartoonMaterial({
    color: 0x0f172a,
    roughness: 0.25,
    metalness: 0.05,
  });
  private studMat = createCartoonMaterial({
    color: 0xfde047,
    roughness: 0.25,
    metalness: 0.25,
  });

  private onContextLost: ((ev: Event) => void) | null = null;
  private renderCfg: ThreeRenderConfig;
  private scaler: AdaptiveResolutionScaler;

  constructor(container: HTMLElement, onLost?: () => void) {
    this.container = container;
    const cfg = getThreeRenderConfig();
    this.renderCfg = cfg;

    this.renderer = createSafeWebGLRenderer({
      alpha: true,
      stencil: false,
      antialias: cfg.antialias,
      powerPreference: cfg.tier === 'tv-low' ? 'low-power' : 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(cfg.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = cfg.useACES ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.scaler = new AdaptiveResolutionScaler(
      this.renderer,
      cfg.pixelRatio,
      cfg.isTv || cfg.isSoftwareGl ? 0.55 : 0.75,
    );
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.pointerEvents = 'none';

    this.container.appendChild(this.renderer.domElement);

    if (onLost) {
      this.onContextLost = (ev: Event) => {
        ev.preventDefault();
        onLost();
      };
      this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(0, WORLD_W, WORLD_H, 0, 0.1, 40);
    this.camera.position.set(0, 0, 14);
    this.camera.lookAt(0, 0, 0);

    if (cfg.useEnvMap) {
      try {
        this.pmremGen = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = this.pmremGen.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
      } catch {
        // Fallback smoothly without environment map if unsupported
      }
    }

    // Three-point studio toy lighting
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x1e3a8a, 1.1);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.65);
    keyLight.position.set(6, 12, 14);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.85);
    rimLight.position.set(-10, -4, 8);
    this.scene.add(rimLight);

    this.resize();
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
    this.renderer.setSize(width, height, false);
  }

  private getOrCreateRig(block: ArBlockRenderItem): BlockMeshRig {
    const wWorld = block.w * WORLD_W;
    const hWorld = block.h * WORLD_H;
    const existing = this.rigs.get(block.id);

    if (existing) {
      if (
        Math.abs(existing.lastWidth - wWorld) > 0.02 ||
        Math.abs(existing.lastHeight - hWorld) > 0.02
      ) {
        existing.bodyMesh.geometry.dispose();
        existing.bodyMesh.geometry = createBeveledBlockGeometry(wWorld, hWorld);
        existing.trimMesh.geometry.dispose();
        existing.trimMesh.geometry = createTrimFrameGeometry(wWorld, hWorld);

        const depth = Math.max(0.28, Math.min(0.55, Math.min(wWorld, hWorld) * 0.28));
        const frontZ = depth * 0.5 + 0.06;
        existing.trimMesh.position.z = frontZ;
        existing.faceGroup.position.z = frontZ + 0.05;

        const sx = wWorld * 0.36;
        const sy = hWorld * 0.36;
        const studCoords: Array<[number, number]> = [
          [-sx, sy],
          [sx, sy],
          [-sx, -sy],
          [sx, -sy],
        ];
        existing.studs.forEach((stud, idx) => {
          const [cx, cy] = studCoords[idx];
          stud.position.set(cx, cy, frontZ + 0.02);
        });

        const faceScale = Math.min(1.05, Math.max(0.52, Math.min(wWorld, hWorld) * 0.42));
        existing.faceGroup.scale.setScalar(faceScale);

        existing.lastWidth = wWorld;
        existing.lastHeight = hWorld;
      }

      if (existing.lastFill !== block.fill) {
        existing.bodyMat.color.set(block.fill);
        existing.lastFill = block.fill;
      }
      return existing;
    }

    const root = new THREE.Group();
    const bodyGeo = createBeveledBlockGeometry(wWorld, hWorld);
    const bodyMat = createCartoonMaterial({
      color: new THREE.Color(block.fill),
      roughness: 0.26,
      metalness: 0.08,
      transparent: true,
      opacity: 0.92,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    root.add(bodyMesh);

    const depth = Math.max(0.28, Math.min(0.55, Math.min(wWorld, hWorld) * 0.28));
    const frontZ = depth * 0.5 + 0.06;

    const trimGeo = createTrimFrameGeometry(wWorld, hWorld);
    const trimMat = createCartoonMaterial({
      color: 0xfffdf8,
      roughness: 0.22,
      metalness: 0.05,
    });
    const trimMesh = new THREE.Mesh(trimGeo, trimMat);
    trimMesh.position.z = frontZ;
    root.add(trimMesh);

    // 4 cute toy corner studs
    const studs: THREE.Mesh[] = [];
    const sx = wWorld * 0.36;
    const sy = hWorld * 0.36;
    const studCoords: Array<[number, number]> = [
      [-sx, sy],
      [sx, sy],
      [-sx, -sy],
      [sx, -sy],
    ];
    for (const [cx, cy] of studCoords) {
      const stud = new THREE.Mesh(this.studGeo, this.studMat);
      stud.rotation.x = Math.PI * 0.5;
      stud.position.set(cx, cy, frontZ + 0.02);
      root.add(stud);
      studs.push(stud);
    }

    // Expressive Moko Face on front
    const faceGroup = new THREE.Group();
    faceGroup.position.z = frontZ + 0.05;
    const faceScale = Math.min(1.05, Math.max(0.52, Math.min(wWorld, hWorld) * 0.42));
    faceGroup.scale.setScalar(faceScale);

    const eyeL = new THREE.Mesh(this.eyeGeo, this.eyeWhiteMat);
    eyeL.scale.set(0.95, 1.15, 0.55);
    eyeL.position.set(-0.22, 0.08, 0);
    const eyeR = new THREE.Mesh(this.eyeGeo, this.eyeWhiteMat);
    eyeR.scale.set(0.95, 1.15, 0.55);
    eyeR.position.set(0.22, 0.08, 0);

    const pupilL = new THREE.Mesh(this.pupilGeo, this.inkMat);
    pupilL.position.set(-0.21, 0.08, 0.08);
    const pupilR = new THREE.Mesh(this.pupilGeo, this.inkMat);
    pupilR.position.set(0.21, 0.08, 0.08);

    const glossL = new THREE.Mesh(this.glossGeo, this.eyeWhiteMat);
    glossL.position.set(-0.25, 0.13, 0.14);
    const glossR = new THREE.Mesh(this.glossGeo, this.eyeWhiteMat);
    glossR.position.set(0.17, 0.13, 0.14);

    const browL = new THREE.Mesh(this.browGeo, this.inkMat);
    browL.position.set(-0.22, 0.28, 0.05);
    browL.rotation.z = -0.22;
    const browR = new THREE.Mesh(this.browGeo, this.inkMat);
    browR.position.set(0.22, 0.28, 0.05);
    browR.rotation.z = 0.22;

    const mouthHappy = new THREE.Mesh(this.mouthHappyGeo, this.inkMat);
    mouthHappy.rotation.z = Math.PI;
    mouthHappy.position.set(0, -0.14, 0.04);

    const mouthShock = new THREE.Mesh(this.mouthShockGeo, this.inkMat);
    mouthShock.scale.set(1.15, 0.9, 0.5);
    mouthShock.position.set(0, -0.2, 0.04);
    mouthShock.visible = false;

    faceGroup.add(
      eyeL,
      eyeR,
      pupilL,
      pupilR,
      glossL,
      glossR,
      browL,
      browR,
      mouthHappy,
      mouthShock,
    );
    root.add(faceGroup);

    this.scene.add(root);

    const rig: BlockMeshRig = {
      root,
      bodyMesh,
      bodyMat,
      trimMesh,
      trimMat,
      faceGroup,
      pupilL,
      pupilR,
      browL,
      browR,
      mouthHappy,
      mouthShock,
      studs,
      lastWidth: wWorld,
      lastHeight: hWorld,
      lastFill: block.fill,
    };
    this.rigs.set(block.id, rig);
    return rig;
  }

  public spawnBurst(normX: number, normY: number, colorHex: string, count = 10): void {
    if (this.disposed) return;
    const wx = normX * WORLD_W;
    const wy = (1 - normY) * WORLD_H;

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(i % 2 === 0 ? colorHex : '#FACC15'),
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(wx, wy, 2.2);
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 1.8 + Math.random() * 2.8;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed + 1.2,
        vz: (Math.random() - 0.5) * 1.5,
        rotSpeed: (Math.random() - 0.5) * 9,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.25,
      });
    }
  }

  public render(params: {
    blocks: ArBlockRenderItem[];
    visible: boolean;
    touchedIds: number[];
    showSafeGreen: boolean;
    outcome: ArBlocksJudgeOutcome;
    popScale: number;
    nowMs: number;
    dtSec: number;
  }): void {
    if (this.disposed) return;

    const { blocks, visible, touchedIds, showSafeGreen, popScale, nowMs, dtSec } = params;
    const activeIds = new Set(blocks.map((b) => b.id));

    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        rig.root.visible = false;
      }
    }

    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.022);

    if (visible) {
      blocks.forEach((blk, idx) => {
        const rig = this.getOrCreateRig(blk);
        rig.root.visible = true;

        const cx = (blk.x + blk.w * 0.5) * WORLD_W;
        const cy = (1 - (blk.y + blk.h * 0.5)) * WORLD_H;
        const isTouched = touchedIds.includes(blk.id);

        const floatY = Math.sin(nowMs * 0.0032 + idx * 1.4) * 0.08;
        const shakeX = isTouched ? Math.sin(nowMs * 0.065 + idx) * 0.09 : 0;

        rig.root.position.set(cx + shakeX, cy + floatY, 0);
        rig.root.scale.setScalar(popScale * (isTouched ? 1.05 + pulse * 0.03 : 1));

        // Subtle 3D perspective tilt so beveled sides catch studio light
        const dxFromCenter = (blk.x + blk.w * 0.5 - 0.5) * -0.26;
        const dyFromCenter = (blk.y + blk.h * 0.5 - 0.5) * 0.22;
        rig.root.rotation.y = dxFromCenter + Math.sin(nowMs * 0.002 + idx) * 0.07;
        rig.root.rotation.x = dyFromCenter + Math.cos(nowMs * 0.0024 + idx) * 0.05;

        if (showSafeGreen) {
          rig.bodyMat.color.set('#10B981');
          rig.bodyMat.emissive.set('#059669');
          rig.bodyMat.emissiveIntensity = 0.35;
          rig.trimMat.color.set('#FEF08A');
          rig.mouthHappy.visible = true;
          rig.mouthShock.visible = false;
          rig.browL.rotation.z = 0.2;
          rig.browR.rotation.z = -0.2;
        } else if (isTouched) {
          rig.bodyMat.color.set(pulse > 0.5 ? '#FF1744' : '#DC2626');
          rig.bodyMat.emissive.set('#FF1744');
          rig.bodyMat.emissiveIntensity = 0.55;
          rig.trimMat.color.set('#FACC15');
          rig.mouthHappy.visible = false;
          rig.mouthShock.visible = true;
          rig.browL.rotation.z = -0.42;
          rig.browR.rotation.z = 0.42;
        } else {
          rig.bodyMat.color.set(blk.fill);
          rig.bodyMat.emissive.set('#000000');
          rig.bodyMat.emissiveIntensity = 0;
          rig.trimMat.color.set('#FFFDF8');
          rig.mouthHappy.visible = true;
          rig.mouthShock.visible = false;
          rig.browL.rotation.z = -0.22;
          rig.browR.rotation.z = 0.22;
        }
      });
    } else {
      for (const rig of this.rigs.values()) {
        rig.root.visible = false;
      }
    }

    // Update burst particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.life / p.maxLife;
      p.vy -= 5.8 * dtSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y += p.vy * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      p.mesh.rotation.x += p.rotSpeed * dtSec;
      p.mesh.rotation.y += p.rotSpeed * dtSec;
      p.mesh.scale.setScalar(1 - t * 0.65);
      p.mat.opacity = 1 - t;
    }

    this.scaler.recordFrame(dtSec * 1000);
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.onContextLost) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    }

    for (const rig of this.rigs.values()) {
      rig.bodyMesh.geometry.dispose();
      rig.bodyMat.dispose();
      rig.trimMesh.geometry.dispose();
      rig.trimMat.dispose();
      this.scene.remove(rig.root);
    }
    this.rigs.clear();

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles = [];

    this.eyeGeo.dispose();
    this.pupilGeo.dispose();
    this.glossGeo.dispose();
    this.browGeo.dispose();
    this.mouthHappyGeo.dispose();
    this.mouthShockGeo.dispose();
    this.studGeo.dispose();
    this.particleGeo.dispose();
    this.eyeWhiteMat.dispose();
    this.inkMat.dispose();
    this.studMat.dispose();

    this.envRT?.dispose();
    this.pmremGen?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
