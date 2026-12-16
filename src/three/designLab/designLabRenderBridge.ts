import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setDesignLabHostElement } from '../tvToonInkPipeline';

export type ShowcaseRenderStyleId =
  | '3d-ultra-pbr'
  | '3d-cartoon-toon'
  | '3d-lowpoly-notex'
  | '3d-isometric-diorama'
  | '3d-neon-synthwave'
  | '2d-cartoon-vector'
  | '2d-hybrid-art'
  | '2d-pixel-retro'
  | '2d-papercraft'
  | '2d-neon-minimal';

export interface LiveRenderStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  textures: number;
  isWebGLActive: boolean;
}

type RenderFn = (scene: THREE.Scene, camera: THREE.Camera) => void;

export class DesignLabRenderBridge {
  private host: HTMLElement | null = null;
  private active = false;
  private styleId: ShowcaseRenderStyleId = '3d-ultra-pbr';
  private tvSimMode = false;

  private origRender: RenderFn | null = null;
  private toonGrad: THREE.DataTexture | null = null;
  private outlineMat: THREE.MeshBasicMaterial | null = null;
  private neonBgColor = new THREE.Color(0x120b2e);
  private neonFog = new THREE.FogExp2(0x120b2e, 0.018);

  // Per-material style cache so we never allocate per frame
  private matCache = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
  private allocatedMats: THREE.Material[] = [];
  private createdOutlines: Array<{ parent: THREE.Object3D; outline: THREE.Mesh }> = [];
  private lastDprByRenderer = new WeakMap<THREE.WebGLRenderer, number>();

  // Shared RoomEnvironment for Ultra PBR override
  private envRTByRenderer = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget>();
  private allocatedRTs: THREE.WebGLRenderTarget[] = [];

  // Live performance stats
  private lastFrameMs = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentStats: LiveRenderStats = {
    fps: 60,
    drawCalls: 0,
    triangles: 0,
    textures: 0,
    isWebGLActive: false,
  };

  private pendingCapture: ((dataUrl: string) => void) | null = null;

  public activate(host: HTMLElement): void {
    this.host = host;
    setDesignLabHostElement(host);
    if (this.active) return;
    this.active = true;

    const gradColors = new Uint8Array([90, 180, 255]);
    this.toonGrad = new THREE.DataTexture(gradColors, 3, 1, THREE.RedFormat);
    this.toonGrad.unpackAlignment = 1;
    this.toonGrad.minFilter = THREE.NearestFilter;
    this.toonGrad.magFilter = THREE.NearestFilter;
    this.toonGrad.needsUpdate = true;

    this.outlineMat = new THREE.MeshBasicMaterial({
      color: 0x090d16,
      side: THREE.BackSide,
    });

    const proto = THREE.WebGLRenderer.prototype;
    this.origRender = proto.render as RenderFn;

    const bridge = this;
    proto.render = function patchedRender(
      this: THREE.WebGLRenderer,
      scene: THREE.Scene,
      camera: THREE.Camera,
    ) {
      if (
        !bridge.active ||
        !bridge.host ||
        !bridge.origRender ||
        !bridge.host.contains(this.domElement)
      ) {
        return bridge.origRender?.call(this, scene, camera);
      }

      bridge.renderWithStyle(this, scene, camera, bridge.origRender);
    };
  }

  public setConfig(styleId: ShowcaseRenderStyleId, tvSimMode: boolean): void {
    this.styleId = styleId;
    this.tvSimMode = tvSimMode;
  }

  public getStats(): LiveRenderStats {
    return this.currentStats;
  }

  public captureNextWebGLFrame(): Promise<string | null> {
    if (!this.currentStats.isWebGLActive) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        if (this.pendingCapture === finish) {
          this.pendingCapture = null;
          resolve(null);
        }
      }, 600);
      const finish = (url: string) => {
        window.clearTimeout(timeout);
        resolve(url);
      };
      this.pendingCapture = finish;
    });
  }

  public resetStats(): void {
    this.currentStats = {
      fps: 60,
      drawCalls: 0,
      triangles: 0,
      textures: 0,
      isWebGLActive: false,
    };
    this.lastFrameMs = 0;
    this.fpsFrames = 0;
    this.fpsAccum = 0;
  }

  private getStyledMaterial(
    origMat: THREE.Material,
    style: ShowcaseRenderStyleId,
  ): THREE.Material | null {
    if (
      origMat instanceof THREE.ShaderMaterial ||
      origMat instanceof THREE.PointsMaterial ||
      origMat instanceof THREE.LineBasicMaterial ||
      origMat instanceof THREE.SpriteMaterial
    ) {
      return null;
    }

    let styleMap = this.matCache.get(origMat);
    if (!styleMap) {
      styleMap = new Map();
      this.matCache.set(origMat, styleMap);
    }
    const existing = styleMap.get(style);
    if (existing) return existing;

    const anyOrig = origMat as THREE.MeshStandardMaterial;
    const baseColor = anyOrig.color ? anyOrig.color.clone() : new THREE.Color(0xffffff);
    let derived: THREE.Material | null = null;

    if (style === '3d-ultra-pbr' && origMat instanceof THREE.MeshToonMaterial) {
      derived = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: anyOrig.map ?? null,
        emissive: anyOrig.emissive ? anyOrig.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: anyOrig.emissiveIntensity ?? 0,
        roughness: 0.42,
        metalness: 0.08,
        transparent: origMat.transparent,
        opacity: origMat.opacity,
        side: origMat.side,
      });
    } else if (style === '3d-cartoon-toon' || style === '2d-cartoon-vector') {
      derived = new THREE.MeshToonMaterial({
        color: baseColor,
        map: style === '2d-cartoon-vector' ? null : anyOrig.map ?? null,
        gradientMap: this.toonGrad,
        emissive: anyOrig.emissive ? anyOrig.emissive.clone() : new THREE.Color(0x000000),
        emissiveIntensity: anyOrig.emissiveIntensity ?? 0,
        transparent: origMat.transparent,
        opacity: origMat.opacity,
        side: origMat.side,
      });
    } else if (style === '3d-lowpoly-notex') {
      derived = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: null,
        flatShading: true,
        roughness: 0.78,
        metalness: 0.05,
        transparent: origMat.transparent,
        opacity: origMat.opacity,
        side: origMat.side,
      });
    } else if (style === '3d-neon-synthwave') {
      derived = new THREE.MeshStandardMaterial({
        color: baseColor,
        map: null,
        emissive: baseColor,
        emissiveIntensity: 0.58,
        roughness: 0.25,
        metalness: 0.65,
        transparent: origMat.transparent,
        opacity: origMat.opacity,
        side: origMat.side,
      });
    } else if (style === '2d-papercraft') {
      derived = new THREE.MeshLambertMaterial({
        color: baseColor,
        map: null,
        transparent: origMat.transparent,
        opacity: origMat.opacity,
        side: origMat.side,
      });
    } else if (style === '2d-neon-minimal') {
      derived = new THREE.MeshBasicMaterial({
        color: baseColor,
        map: null,
        transparent: origMat.transparent,
        opacity: origMat.opacity,
        side: origMat.side,
      });
    }

    if (derived) {
      styleMap.set(style, derived);
      this.allocatedMats.push(derived);
    }
    return derived;
  }

  private ensureOutline(mesh: THREE.Mesh): THREE.Mesh | null {
    if (
      mesh instanceof THREE.InstancedMesh ||
      mesh instanceof THREE.SkinnedMesh ||
      !this.outlineMat ||
      mesh.userData.__isMokoOutline
    ) {
      return null;
    }

    const existing = mesh.userData.__mokoOutline as THREE.Mesh | undefined;
    if (existing) return existing;

    if (!mesh.geometry.boundingSphere) {
      mesh.geometry.computeBoundingSphere();
    }
    const radius = mesh.geometry.boundingSphere?.radius ?? 0;
    // Skip sky domes, floors, and tiny specks
    if (radius <= 0.12 || radius > 11) {
      return null;
    }

    const outline = new THREE.Mesh(mesh.geometry, this.outlineMat);
    outline.userData.__isMokoOutline = true;
    outline.scale.setScalar(1.06);
    outline.castShadow = false;
    outline.receiveShadow = false;
    mesh.add(outline);
    mesh.userData.__mokoOutline = outline;
    this.createdOutlines.push({ parent: mesh, outline });
    return outline;
  }

  private renderWithStyle(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    origRender: RenderFn,
  ): void {
    const style = this.styleId;
    const now = performance.now();
    if (this.lastFrameMs > 0) {
      const dt = Math.min(0.2, (now - this.lastFrameMs) / 1000);
      this.fpsFrames++;
      this.fpsAccum += dt;
      if (this.fpsAccum >= 0.4) {
        this.currentStats.fps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsFrames = 0;
        this.fpsAccum = 0;
      }
    }
    this.lastFrameMs = now;

    // 1. Dynamic Resolution / Pixelation override
    const targetDpr =
      style === '2d-pixel-retro'
        ? 0.22
        : this.tvSimMode
          ? 0.85
          : style === '3d-ultra-pbr'
            ? Math.min(window.devicePixelRatio || 1, 2)
            : 1.0;

    const prevDpr = this.lastDprByRenderer.get(renderer);
    if (prevDpr === undefined || Math.abs(prevDpr - targetDpr) > 0.04) {
      const cw = renderer.domElement.clientWidth || 960;
      const ch = renderer.domElement.clientHeight || 540;
      renderer.setPixelRatio(targetDpr);
      renderer.setSize(cw, ch, false);
      this.lastDprByRenderer.set(renderer, targetDpr);
      renderer.domElement.style.imageRendering =
        style === '2d-pixel-retro' ? 'pixelated' : 'auto';
    }

    // Snapshot original states to restore cleanly in `finally`
    const origShadow = renderer.shadowMap.enabled;
    const origTone = renderer.toneMapping;
    const origEnv = scene.environment;
    const origBg = scene.background;
    const origFog = scene.fog;

    const swappedMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.Material }> = [];
    const visibleOutlines: THREE.Mesh[] = [];

    let savedCam = false;
    let origFov = 50;
    let origFar = 100;
    const origCamPos = camera.position.clone();
    const origCamQuat = camera.quaternion.clone();

    try {
      // 2. Renderer quality & shadows
      if (style === '3d-ultra-pbr' && !this.tvSimMode) {
        renderer.shadowMap.enabled = true;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        if (!scene.environment) {
          let envRT = this.envRTByRenderer.get(renderer);
          if (!envRT) {
            const pmrem = new THREE.PMREMGenerator(renderer);
            const roomEnv = new RoomEnvironment();
            envRT = pmrem.fromScene(roomEnv, 0.04);
            roomEnv.dispose();
            pmrem.dispose();
            this.envRTByRenderer.set(renderer, envRT);
            this.allocatedRTs.push(envRT);
          }
          scene.environment = envRT.texture;
        }
      } else if (
        this.tvSimMode ||
        style === '3d-lowpoly-notex' ||
        style === '3d-cartoon-toon' ||
        style === '3d-neon-synthwave' ||
        style === '2d-pixel-retro'
      ) {
        renderer.shadowMap.enabled = false;
      }

      // 3. Scene backdrop & fog overrides
      if (style === '3d-neon-synthwave') {
        scene.background = this.neonBgColor;
        scene.fog = this.neonFog;
      }

      // 4. Camera angle override for Isometric Diorama 2.5D
      if (style === '3d-isometric-diorama' && camera instanceof THREE.PerspectiveCamera) {
        savedCam = true;
        origFov = camera.fov;
        origFar = camera.far;
        camera.fov = Math.max(24, Math.min(30, origFov * 0.65));
        camera.far = Math.max(origFar, 220);
        camera.position.set(origCamPos.x + 2.4, origCamPos.y + 2.2, origCamPos.z + 1.4);
        camera.lookAt(origCamPos.x * 0.3, 0.9, origCamPos.z - 5.5);
        camera.updateProjectionMatrix();
      }

      // 5. Material & Outline overrides on real scene meshes
      const needsMatSwap =
        style === '3d-ultra-pbr' ||
        style === '3d-cartoon-toon' ||
        style === '3d-lowpoly-notex' ||
        style === '3d-neon-synthwave' ||
        style === '2d-cartoon-vector' ||
        style === '2d-papercraft' ||
        style === '2d-neon-minimal';

      const wantOutlines = style === '3d-cartoon-toon' || style === '2d-cartoon-vector';

      if (needsMatSwap) {
        scene.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || obj.userData.__isMokoOutline || !obj.visible) {
            return;
          }
          if (obj.material && !Array.isArray(obj.material)) {
            const styled = this.getStyledMaterial(obj.material, style);
            if (styled) {
              swappedMeshes.push({ mesh: obj, mat: obj.material });
              obj.material = styled;
            }
          }
          if (wantOutlines) {
            const outline = this.ensureOutline(obj);
            if (outline) {
              outline.visible = true;
              visibleOutlines.push(outline);
            }
          }
        });
      }

      // Perform actual render of the real game frame
      origRender.call(renderer, scene, camera);

      // Update real GPU telemetry right after draw
      this.currentStats = {
        fps: this.currentStats.fps,
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        textures: style === '3d-lowpoly-notex' ? 0 : renderer.info.memory.textures,
        isWebGLActive: true,
      };

      // Fulfill pending live PNG capture right inside the WebGL draw pass
      if (this.pendingCapture) {
        const cb = this.pendingCapture;
        this.pendingCapture = null;
        try {
          cb(renderer.domElement.toDataURL('image/png'));
        } catch {
          cb('');
        }
      }
    } finally {
      // Restore everything cleanly so the real game's internal state stays untouched
      for (const item of swappedMeshes) {
        item.mesh.material = item.mat;
      }
      for (const ol of visibleOutlines) {
        ol.visible = false;
      }
      if (savedCam && camera instanceof THREE.PerspectiveCamera) {
        camera.fov = origFov;
        camera.far = origFar;
        camera.position.copy(origCamPos);
        camera.quaternion.copy(origCamQuat);
        camera.updateProjectionMatrix();
      }
      renderer.shadowMap.enabled = origShadow;
      renderer.toneMapping = origTone;
      scene.environment = origEnv;
      scene.background = origBg;
      scene.fog = origFog;
    }
  }

  public deactivate(): void {
    setDesignLabHostElement(null);
    if (!this.active) return;
    this.active = false;
    this.host = null;
    this.pendingCapture = null;

    if (this.origRender) {
      THREE.WebGLRenderer.prototype.render = this.origRender;
      this.origRender = null;
    }

    for (const { parent, outline } of this.createdOutlines) {
      parent.remove(outline);
      if (parent.userData.__mokoOutline === outline) {
        delete parent.userData.__mokoOutline;
      }
    }
    this.createdOutlines = [];

    for (const m of this.allocatedMats) m.dispose();
    this.allocatedMats = [];

    for (const rt of this.allocatedRTs) rt.dispose();
    this.allocatedRTs = [];

    this.toonGrad?.dispose();
    this.toonGrad = null;
    this.outlineMat?.dispose();
    this.outlineMat = null;
  }
}
