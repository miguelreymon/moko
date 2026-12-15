import * as THREE from 'three';
import { createCartoonMaterial, freezeStaticHierarchy } from '../../utils/tvPerformance';

export interface DojoForeground3D {
  root: THREE.Group;
  hologramAnchor: THREE.Group;
  hologramOuterRing: THREE.Mesh;
  p1RingGroup: THREE.Group;
  p1RingMat: THREE.MeshBasicMaterial;
  p2RingGroup: THREE.Group;
  p2RingMat: THREE.MeshBasicMaterial;
  sakuraPetals: Array<{
    mesh: THREE.Mesh;
    baseX: number;
    phase: number;
    speed: number;
    fallRate: number;
  }>;
  dispose: () => void;
}

function makeSoftShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    g.addColorStop(0, 'rgba(60, 22, 6, 0.42)');
    g.addColorStop(0.6, 'rgba(60, 22, 6, 0.16)');
    g.addColorStop(1, 'rgba(60, 22, 6, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHoloPadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 124);
    g.addColorStop(0, 'rgba(186, 230, 253, 0.85)');
    g.addColorStop(0.55, 'rgba(56, 189, 248, 0.38)');
    g.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildDojoForeground3D(): DojoForeground3D {
  const root = new THREE.Group();
  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    trackedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    trackedTex.push(t);
    return t;
  };

  const shadowTex = trackTex(makeSoftShadowTexture());
  const holoPadTex = trackTex(makeHoloPadTexture());
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    }),
  );
  const shadowDiscGeo = trackGeo(new THREE.CircleGeometry(1.18, 28));

  // Player Floor Rings + soft contact shadows
  const makeFloorRing = (primaryHex: number, secondaryHex: number, xPos: number) => {
    const grp = new THREE.Group();
    grp.position.set(xPos, 0.018, 1.55);

    const contactShadow = new THREE.Mesh(shadowDiscGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -0.008;
    grp.add(contactShadow);

    const outerMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: primaryHex,
        transparent: true,
        opacity: 0.92,
      }),
    );
    const innerMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: secondaryHex,
        transparent: true,
        opacity: 0.85,
      }),
    );

    const outerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(1.12, 1.32, 42)),
      outerMat,
    );
    outerRing.rotation.x = -Math.PI / 2;
    grp.add(outerRing);

    const innerRing = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.98, 1.08, 42)),
      innerMat,
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.004;
    grp.add(innerRing);

    root.add(grp);
    freezeStaticHierarchy(grp, true);
    return { grp, outerMat };
  };

  const p1Ring = makeFloorRing(0x2563eb, 0xfacc15, -2.95);
  const p2Ring = makeFloorRing(0xf03a17, 0xfb923c, 2.95);

  // Center Holographic Pose Portal
  const hologramAnchor = new THREE.Group();
  hologramAnchor.position.set(0, 0, -1.78);
  hologramAnchor.updateMatrix();
  hologramAnchor.matrixAutoUpdate = false;
  root.add(hologramAnchor);

  const hologramPadMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: holoPadTex,
      transparent: true,
      depthWrite: false,
    }),
  );
  const padDisc = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(1.85, 42)), hologramPadMat);
  padDisc.rotation.x = -Math.PI / 2;
  padDisc.position.y = 0.025;
  hologramAnchor.add(padDisc);
  freezeStaticHierarchy(padDisc);

  const baseRingMat = trackMat(
    createCartoonMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.15,
    }),
  );
  const baseTorus = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.42, 0.045, 12, 48)),
    baseRingMat,
  );
  baseTorus.rotation.x = Math.PI / 2;
  baseTorus.position.y = 0.05;
  hologramAnchor.add(baseTorus);
  freezeStaticHierarchy(baseTorus);

  const ringMat = trackMat(
    createCartoonMaterial({
      color: 0xffffff,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.85,
      roughness: 0.1,
    }),
  );
  const hologramRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.56, 0.055, 14, 60)),
    ringMat,
  );
  hologramRing.position.y = 1.55;
  hologramAnchor.add(hologramRing);
  freezeStaticHierarchy(hologramRing);

  const outerAuraMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
    }),
  );
  const hologramOuterRing = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(1.68, 0.11, 12, 60)),
    outerAuraMat,
  );
  hologramOuterRing.position.y = 1.55;
  hologramAnchor.add(hologramOuterRing);

  const tickGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.03, 0.04));
  for (const [tx, ty, rz] of [
    [-1.56, 1.55, 0],
    [1.56, 1.55, 0],
    [0, 3.11, Math.PI / 2],
  ]) {
    const tick = new THREE.Mesh(tickGeo, baseRingMat);
    tick.position.set(tx, ty, 0.03);
    tick.rotation.z = rz;
    hologramAnchor.add(tick);
    freezeStaticHierarchy(tick);
  }

  // Drifting Pink 3D Sakura Petals
  const petalMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xf9a8d4, side: THREE.DoubleSide }),
  );
  const petalGeo = trackGeo(new THREE.CircleGeometry(0.08, 6));
  const sakuraPetals: DojoForeground3D['sakuraPetals'] = [];

  for (let i = 0; i < 16; i++) {
    const mesh = new THREE.Mesh(petalGeo, petalMat);
    const baseX = (Math.random() - 0.5) * 12;
    const baseZ = -2.5 + Math.random() * 5;
    mesh.position.set(baseX, 0.6 + Math.random() * 4.2, baseZ);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    root.add(mesh);
    sakuraPetals.push({
      mesh,
      baseX,
      phase: Math.random() * Math.PI * 2,
      speed: 0.7 + Math.random() * 0.8,
      fallRate: 0.35 + Math.random() * 0.35,
    });
  }

  return {
    root,
    hologramAnchor,
    hologramOuterRing,
    p1RingGroup: p1Ring.grp,
    p1RingMat: p1Ring.outerMat,
    p2RingGroup: p2Ring.grp,
    p2RingMat: p2Ring.outerMat,
    sakuraPetals,
    dispose: () => {
      for (const g of trackedGeos) g.dispose();
      for (const m of trackedMats) m.dispose();
      for (const t of trackedTex) t.dispose();
    },
  };
}
