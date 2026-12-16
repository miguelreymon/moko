import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { createCartoonMaterial } from '../../utils/tvPerformance';

export interface TRex3DRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  lowerJaw: THREE.Group;
  tailGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  shadow: THREE.Mesh;
  update: (cycle: number, elapsedSec: number, dangerRatio: number) => void;
  dispose: () => void;
}

const D_REX_OBJ_URL = '/D_Rex.obj';
const D_REX_TARGET_HEIGHT = 3.85;
const D_REX_TARGET_SNOUT_Z = 2.72;

interface NormalizedDRexTemplate {
  group: THREE.Group;
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
}

let cachedDRexTemplatePromise: Promise<NormalizedDRexTemplate | null> | null = null;

function loadDRexTemplate(): Promise<NormalizedDRexTemplate | null> {
  if (cachedDRexTemplatePromise) return cachedDRexTemplatePromise;

  cachedDRexTemplatePromise = new Promise<NormalizedDRexTemplate | null>((resolve) => {
    const loader = new OBJLoader();
    loader.load(
      D_REX_OBJ_URL,
      (obj) => {
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            if (!child.geometry.attributes.normal) {
              child.geometry.computeVertexNormals();
            }
            child.geometry.computeBoundingBox();
            child.geometry.computeBoundingSphere();
          }
        });

        const box = new THREE.Box3().setFromObject(obj);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const safeHeight = Math.max(0.01, size.y);
        const scale = D_REX_TARGET_HEIGHT / safeHeight;
        const offsetX = -center.x * scale;
        const offsetY = -box.min.y * scale;
        const offsetZ = D_REX_TARGET_SNOUT_Z - box.max.z * scale;

        resolve({
          group: obj,
          scale,
          offsetX,
          offsetY,
          offsetZ,
        });
      },
      undefined,
      (err) => {
        console.warn('[JurassicTRex3D] No se pudo cargar /D_Rex.obj, usando T-Rex procedural:', err);
        cachedDRexTemplatePromise = null;
        resolve(null);
      },
    );
  });

  return cachedDRexTemplatePromise;
}

function makeDinoShadowTex(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 5, 32, 32, 30);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.58)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDinoSkinTex(variant: TRexColorVariant): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const isOrange = variant === 'orange';
    const baseHex = isOrange ? '#c84b18' : '#1f7a3f';
    const darkHex = isOrange ? '#7c240c' : '#114424';
    const lightHex = isOrange ? '#f59e0b' : '#4ade80';
    const stripeHex = isOrange ? 'rgba(67, 20, 7, 0.42)' : 'rgba(10, 42, 22, 0.42)';

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    // Organic prehistoric mottling & tiger stripes (seamless wrap across edges)
    let seed = isOrange ? 49157 : 19381;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < 42; i++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rx = 28 + rand() * 58;
      const ry = 14 + rand() * 28;
      const angle = (rand() - 0.5) * 0.9;
      ctx.fillStyle = i % 3 === 0 ? stripeHex : darkHex;
      ctx.globalAlpha = 0.24 + rand() * 0.24;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.save();
          ctx.translate(cx + ox, cy + oy);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // Subtle reptilian scale pebble grid with lit tops and dark crevices
    const step = 16;
    for (let row = 0; row < size / step; row++) {
      const offsetRow = (row % 2) * (step * 0.5);
      for (let col = -1; col <= size / step; col++) {
        const sx = col * step + offsetRow;
        const sy = row * step;
        const jitter = (rand() - 0.5) * 2.4;
        const r = 5.4 + rand() * 1.4;

        ctx.globalAlpha = 0.26;
        ctx.fillStyle = darkHex;
        ctx.beginPath();
        ctx.arc(sx + jitter, sy + 1.4, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.14;
        ctx.fillStyle = lightHex;
        ctx.beginPath();
        ctx.arc(sx + jitter - 1.1, sy - 1.2, r * 0.62, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

export type TRexColorVariant = 'green' | 'orange';

/**
 * Jurassic T-Rex 3D rig powered by /D_Rex.obj with instant procedural fallback while loading.
 * Faces local +Z (so rotation.y = Math.PI faces down-track -Z chasing runners!).
 * Root pivot sits flush at ground level (y = 0).
 */
export function createJurassicTRex3D(variant: TRexColorVariant = 'green'): TRex3DRig {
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

  const isOrange = variant === 'orange';

  // Varied material roughness across scales, belly, horns/claws, teeth, and eyes
  const scaleMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xea580c : 0x16a34a,
      roughness: 0.68,
      metalness: 0.04,
    }),
  );
  const darkScaleMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xb91c1c : 0x14532d,
      roughness: 0.72,
      metalness: 0.04,
    }),
  );
  const bellyMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xfed7aa : 0xfef08a,
      roughness: 0.45,
      metalness: 0.02,
    }),
  );
  const crestMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xfacc15 : 0xf97316,
      roughness: 0.4,
      metalness: 0.08,
    }),
  );
  const toothMat = trackMat(
    createCartoonMaterial({ color: 0xffffff, roughness: 0.16, metalness: 0.05 }),
  );
  const mouthMat = trackMat(
    createCartoonMaterial({ color: 0x991b1b, roughness: 0.52, metalness: 0.02 }),
  );
  const eyeAmberMat = trackMat(
    createCartoonMaterial({
      color: isOrange ? 0xfde047 : 0xfacc15,
      emissive: isOrange ? 0xea580c : 0xd97706,
      emissiveIntensity: 0.52,
      roughness: 0.12,
      metalness: 0.08,
    }),
  );
  const pupilMat = trackMat(
    createCartoonMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.1 }),
  );
  const clawMat = trackMat(
    createCartoonMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.12 }),
  );

  // Textured material specifically for the sculpted D_Rex.obj mesh
  const dRexSkinTex = trackTex(makeDinoSkinTex(variant));
  const dRexSkinMat = trackMat(
    createCartoonMaterial({
      color: 0xffffff,
      map: dRexSkinTex,
      roughness: 0.62,
      metalness: 0.05,
    }),
  );

  const shadowTex = trackTex(makeDinoShadowTex());
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    }),
  );

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 1.85, 0);
  root.add(bodyGroup);

  // Procedural fallback group (visible immediately while /D_Rex.obj streams in, hidden once loaded)
  const fallbackGroup = new THREE.Group();
  bodyGroup.add(fallbackGroup);

  // 1. Primary Torso (tilted forward aggressively)
  const torsoGeo = trackGeo(new THREE.SphereGeometry(1.02, 22, 18));
  torsoGeo.scale(0.92, 1.08, 1.32);
  const torso = new THREE.Mesh(torsoGeo, scaleMat);
  torso.rotation.x = 0.28;
  torso.castShadow = true;
  torso.receiveShadow = true;
  fallbackGroup.add(torso);

  // 2. Belly Armor Plate
  const bellyGeo = trackGeo(new THREE.SphereGeometry(0.76, 18, 14));
  bellyGeo.scale(0.84, 0.96, 1.05);
  const belly = new THREE.Mesh(bellyGeo, bellyMat);
  belly.position.set(0, -0.22, 0.42);
  belly.rotation.x = 0.25;
  fallbackGroup.add(belly);

  // 3. Neck & Dorsal Crest Spikes
  const neckGeo = trackGeo(new THREE.CapsuleGeometry(0.56, 0.55, 8, 14));
  const neck = new THREE.Mesh(neckGeo, scaleMat);
  neck.position.set(0, 0.88, 0.72);
  neck.rotation.x = 0.55;
  neck.castShadow = true;
  fallbackGroup.add(neck);

  const spikeGeo = trackGeo(new THREE.ConeGeometry(0.18, 0.44, 8));
  for (let i = 0; i < 5; i++) {
    const sp = new THREE.Mesh(spikeGeo, crestMat);
    sp.position.set(0, 1.15 - i * 0.25, 0.42 - i * 0.44);
    sp.rotation.x = -0.35 - i * 0.12;
    fallbackGroup.add(sp);
  }

  // 4. Articulated Head + Snapping Lower Jaw
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.48, 1.18);
  fallbackGroup.add(headGroup);

  const craniumGeo = trackGeo(new THREE.BoxGeometry(1.24, 0.88, 1.25));
  const cranium = new THREE.Mesh(craniumGeo, scaleMat);
  cranium.position.set(0, 0.16, 0.1);
  cranium.castShadow = true;
  headGroup.add(cranium);

  const snoutGeo = trackGeo(new THREE.BoxGeometry(1.06, 0.62, 1.15));
  const snout = new THREE.Mesh(snoutGeo, darkScaleMat);
  snout.position.set(0, 0.1, 0.95);
  snout.castShadow = true;
  headGroup.add(snout);

  // Upper gum & tooth row
  const toothGeo = trackGeo(new THREE.ConeGeometry(0.085, 0.22, 6));
  for (let i = -2; i <= 2; i++) {
    const upperTooth = new THREE.Mesh(toothGeo, toothMat);
    upperTooth.rotation.x = Math.PI;
    upperTooth.position.set(i * 0.21, -0.24, 1.38 - Math.abs(i) * 0.08);
    headGroup.add(upperTooth);
  }
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const sideTooth = new THREE.Mesh(toothGeo, toothMat);
      sideTooth.rotation.x = Math.PI;
      sideTooth.position.set(side * 0.45, -0.24, 0.55 + k * 0.28);
      headGroup.add(sideTooth);
    }
  }

  // Brow ridges & fierce glowing amber eyes
  const browGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.16, 0.42));
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.2, 12, 10));
  const slitGeo = trackGeo(new THREE.SphereGeometry(0.11, 10, 8));
  slitGeo.scale(0.45, 1.25, 0.6);

  for (const side of [-1, 1]) {
    const brow = new THREE.Mesh(browGeo, crestMat);
    brow.position.set(side * 0.52, 0.56, 0.48);
    brow.rotation.z = -side * 0.24;
    headGroup.add(brow);

    const eye = new THREE.Mesh(eyeGeo, eyeAmberMat);
    eye.position.set(side * 0.54, 0.36, 0.52);
    headGroup.add(eye);

    const slit = new THREE.Mesh(slitGeo, pupilMat);
    slit.position.set(side * 0.62, 0.36, 0.68);
    headGroup.add(slit);
  }

  // Nostrils
  const nostrilGeo = trackGeo(new THREE.SphereGeometry(0.075, 8, 8));
  for (const side of [-1, 1]) {
    const nos = new THREE.Mesh(nostrilGeo, pupilMat);
    nos.position.set(side * 0.26, 0.32, 1.48);
    headGroup.add(nos);
  }

  // Hinged Lower Jaw
  const lowerJaw = new THREE.Group();
  lowerJaw.position.set(0, -0.24, 0.22);
  headGroup.add(lowerJaw);

  const jawGeo = trackGeo(new THREE.BoxGeometry(0.98, 0.34, 1.45));
  const jawMesh = new THREE.Mesh(jawGeo, bellyMat);
  jawMesh.position.set(0, -0.14, 0.58);
  jawMesh.castShadow = true;
  lowerJaw.add(jawMesh);

  const tongueGeo = trackGeo(new THREE.BoxGeometry(0.64, 0.12, 0.95));
  const tongue = new THREE.Mesh(tongueGeo, mouthMat);
  tongue.position.set(0, 0.02, 0.56);
  lowerJaw.add(tongue);

  for (let i = -2; i <= 2; i++) {
    const lowerTooth = new THREE.Mesh(toothGeo, toothMat);
    lowerTooth.position.set(i * 0.19, 0.08, 1.18 - Math.abs(i) * 0.06);
    lowerJaw.add(lowerTooth);
  }

  // 5. Heavy Articulated 3-Segment Tail
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, -0.12, -1.05);
  fallbackGroup.add(tailGroup);

  const tailSeg1Geo = trackGeo(new THREE.ConeGeometry(0.64, 1.35, 12));
  tailSeg1Geo.rotateX(-Math.PI / 2);
  const tail1 = new THREE.Mesh(tailSeg1Geo, scaleMat);
  tail1.position.set(0, 0.02, -0.58);
  tail1.castShadow = true;
  tailGroup.add(tail1);

  const tailSeg2Geo = trackGeo(new THREE.ConeGeometry(0.42, 1.4, 10));
  tailSeg2Geo.rotateX(-Math.PI / 2);
  const tail2 = new THREE.Mesh(tailSeg2Geo, darkScaleMat);
  tail2.position.set(0, 0.12, -1.52);
  tailGroup.add(tail2);

  // 6. Tiny Waving T-Rex Arms
  const armGeo = trackGeo(new THREE.CapsuleGeometry(0.11, 0.32, 6, 10));
  const armClawGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.18, 6));
  const makeArm = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.72, -0.1, 0.92);
    const arm = new THREE.Mesh(armGeo, scaleMat);
    arm.rotation.x = Math.PI / 2.4;
    arm.position.set(0, -0.12, 0.18);
    pivot.add(arm);

    for (const c of [-0.05, 0.05]) {
      const cl = new THREE.Mesh(armClawGeo, clawMat);
      cl.rotation.x = Math.PI * 0.68;
      cl.position.set(c, -0.26, 0.38);
      pivot.add(cl);
    }
    fallbackGroup.add(pivot);
    return pivot;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 7. Muscular Stomping Hind Legs + 3-Toed Claws
  const thighGeo = trackGeo(new THREE.CapsuleGeometry(0.32, 0.6, 8, 12));
  const shinGeo = trackGeo(new THREE.CapsuleGeometry(0.2, 0.58, 8, 12));
  const footGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.24, 0.68));
  const toeClawGeo = trackGeo(new THREE.ConeGeometry(0.075, 0.24, 6));

  const makeLeg = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.64, -0.35, -0.12);

    const thigh = new THREE.Mesh(thighGeo, darkScaleMat);
    thigh.position.set(0, -0.32, 0.05);
    thigh.rotation.x = -0.25;
    thigh.castShadow = true;
    pivot.add(thigh);

    const shin = new THREE.Mesh(shinGeo, scaleMat);
    shin.position.set(0, -0.92, -0.05);
    shin.rotation.x = 0.22;
    shin.castShadow = true;
    pivot.add(shin);

    const foot = new THREE.Mesh(footGeo, scaleMat);
    foot.position.set(0, -1.36, 0.16);
    foot.castShadow = true;
    pivot.add(foot);

    for (const tc of [-0.16, 0, 0.16]) {
      const claw = new THREE.Mesh(toeClawGeo, clawMat);
      claw.rotation.x = Math.PI / 2;
      claw.position.set(tc, -1.42, 0.56);
      pivot.add(claw);
    }

    fallbackGroup.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // Holder for the sculpted /D_Rex.obj model inside bodyGroup (ground-aligned when bodyGroup.y = 1.85)
  const dRexAnchor = new THREE.Group();
  dRexAnchor.position.set(0, -1.85, 0);
  bodyGroup.add(dRexAnchor);

  let dRexModel: THREE.Group | null = null;
  let dRexBaseScale = 1;
  let disposed = false;

  void loadDRexTemplate().then((tpl) => {
    if (disposed || !tpl) return;

    const clone = tpl.group.clone(true);
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      // Avoid uniform scale-from-origin ink shell artifact on high-detail organic mesh
      child.userData.__noOutline = true;

      if (Array.isArray(child.material)) {
        child.material = child.material.map((m, idx) => {
          const name = (m?.name || '').toLowerCase();
          return name.includes('eye') || idx === 1 ? eyeAmberMat : dRexSkinMat;
        });
      } else {
        const name = (child.material?.name || '').toLowerCase();
        child.material = name.includes('eye') ? eyeAmberMat : dRexSkinMat;
      }
    });

    dRexBaseScale = tpl.scale;
    clone.scale.setScalar(dRexBaseScale);
    clone.position.set(tpl.offsetX, tpl.offsetY, tpl.offsetZ);

    dRexModel = clone;
    dRexAnchor.add(clone);
    fallbackGroup.visible = false;
  });

  // Contact shadow disc (sized to cover the wider D_Rex stance)
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(4.0, 5.2));
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  const update = (cycle: number, elapsedSec: number, dangerRatio: number) => {
    const clampedDanger = THREE.MathUtils.clamp(dangerRatio, 0, 1);

    // Pulse fierce reptilian eyes brighter as the dinosaur closes in
    if ('emissiveIntensity' in eyeAmberMat && typeof eyeAmberMat.emissiveIntensity === 'number') {
      eyeAmberMat.emissiveIntensity =
        0.45 + clampedDanger * 0.65 + Math.abs(Math.sin(elapsedSec * 6.5)) * 0.2;
    }

    if (!dRexModel) return;

    const stomp = Math.abs(Math.sin(cycle));
    // Aggressive forward predator lunge + thunderous stride pitch & sway
    dRexAnchor.rotation.x = 0.03 + clampedDanger * 0.1 + Math.sin(cycle * 2) * 0.055;
    dRexAnchor.rotation.y = Math.sin(cycle) * 0.095;

    // Subtle organic muscle squash-and-stretch on each heavy step
    const sy = 0.965 + stomp * 0.055;
    const sx = 1.025 - stomp * 0.035;
    const sz = 1.02 - stomp * 0.03;
    dRexModel.scale.set(dRexBaseScale * sx, dRexBaseScale * sy, dRexBaseScale * sz);
  };

  return {
    root,
    bodyGroup,
    headGroup,
    lowerJaw,
    tailGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    shadow,
    update,
    dispose: () => {
      disposed = true;
      if (dRexModel) {
        dRexAnchor.remove(dRexModel);
        dRexModel = null;
      }
      texs.forEach((t) => t.dispose());
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

