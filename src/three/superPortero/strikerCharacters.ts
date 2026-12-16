import * as THREE from 'three';
import {
  createBlueSpiky3D,
  createRedCloud3D,
  createYellowStar3D,
  type Character3DRig,
} from '../speedRun/characters3d';
import { createSpeedRunMaterials, type SpeedRunMaterials } from '../speedRun/materials';
import { createCartoonMaterial, type CartoonMaterial } from '../../utils/tvPerformance';

export type StrikerState = 'idle' | 'windup' | 'kick' | 'celebrate' | 'surprised';

interface StrikerActor {
  index: 0 | 1 | 2;
  rig: Character3DRig;
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  facingY: number;
  currentYaw: number;
  state: StrikerState;
  stateElapsed: number;
  stateDuration: number;
  isGolden: boolean;
  kickSide: 1 | -1; // 1 = right leg, -1 = left leg
  stagedBallPosX: number;
  stagedBallPosZ: number;
  stagedBall: THREE.Mesh;
  stagedShadow: THREE.Mesh;
  chargeRing: THREE.Mesh;
  chargeRingMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

interface KickBurst {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const STRIKER_SCALE = 1.32;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(t, 0, 1) - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

export class MokoStrikersController {
  private scene: THREE.Scene;
  private mats: SpeedRunMaterials;
  private actors: StrikerActor[] = [];
  private stagedBallGeo: THREE.SphereGeometry;
  private stagedShadowGeo: THREE.PlaneGeometry;
  private chargeRingGeo: THREE.RingGeometry;
  private burstGeo: THREE.OctahedronGeometry;
  private bursts: KickBurst[] = [];
  private trackedMats: THREE.Material[] = [];
  private thirdStrikerUnlocked = false;

  constructor(
    scene: THREE.Scene,
    ballTex: THREE.CanvasTexture,
    goldBallTex: THREE.CanvasTexture,
    shadowTex: THREE.CanvasTexture,
  ) {
    this.scene = scene;
    this.mats = createSpeedRunMaterials();

    this.stagedBallGeo = new THREE.SphereGeometry(0.42, 20, 16);
    this.stagedShadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
    this.chargeRingGeo = new THREE.RingGeometry(0.55, 0.85, 28);
    this.chargeRingGeo.rotateX(-Math.PI / 2);
    this.burstGeo = new THREE.OctahedronGeometry(0.14, 0);

    const normalBallMat: CartoonMaterial = createCartoonMaterial({
      map: ballTex,
      roughness: 0.28,
      metalness: 0.05,
    });
    const goldBallMat: CartoonMaterial = createCartoonMaterial({
      map: goldBallTex,
      roughness: 0.22,
      metalness: 0.35,
      emissive: new THREE.Color('#F59E0B'),
      emissiveIntensity: 0.35,
    });
    const stagedShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    this.trackedMats.push(normalBallMat, goldBallMat, stagedShadowMat);

    // Pre-allocate grass/spark kick impact burst pool
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.burstGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.bursts.push({
        mesh,
        mat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.45,
      });
    }

    const configs: Array<{
      index: 0 | 1 | 2;
      homeX: number;
      homeZ: number;
      rig: Character3DRig;
      phaseOffset: number;
    }> = [
      {
        index: 0,
        homeX: -2.65,
        homeZ: -13.0,
        rig: createBlueSpiky3D(this.mats),
        phaseOffset: 0,
      },
      {
        index: 1,
        homeX: 2.65,
        homeZ: -13.4,
        rig: createRedCloud3D(this.mats),
        phaseOffset: Math.PI * 0.85,
      },
      {
        index: 2,
        homeX: 0,
        homeZ: -14.2,
        rig: createYellowStar3D(this.mats),
        phaseOffset: Math.PI * 1.45,
      },
    ];

    for (const cfg of configs) {
      cfg.rig.root.scale.setScalar(STRIKER_SCALE);
      cfg.rig.root.position.set(cfg.homeX, 0, cfg.homeZ);
      cfg.rig.root.visible = cfg.index !== 2;
      this.scene.add(cfg.rig.root);

      const stagedBall = new THREE.Mesh(this.stagedBallGeo, normalBallMat);
      stagedBall.userData = { normalBallMat, goldBallMat };
      stagedBall.visible = false;
      this.scene.add(stagedBall);

      const stagedShadow = new THREE.Mesh(this.stagedShadowGeo, stagedShadowMat);
      stagedShadow.rotation.x = -Math.PI / 2;
      stagedShadow.position.y = 0.03;
      stagedShadow.visible = false;
      this.scene.add(stagedShadow);

      const chargeRingMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.trackedMats.push(chargeRingMat);
      const chargeRing = new THREE.Mesh(this.chargeRingGeo, chargeRingMat);
      chargeRing.position.y = 0.04;
      chargeRing.visible = false;
      this.scene.add(chargeRing);

      this.actors.push({
        index: cfg.index,
        rig: cfg.rig,
        homeX: cfg.homeX,
        homeZ: cfg.homeZ,
        x: cfg.homeX,
        z: cfg.homeZ,
        startX: cfg.homeX,
        startZ: cfg.homeZ,
        targetX: cfg.homeX,
        targetZ: cfg.homeZ,
        facingY: Math.atan2(-cfg.homeX, 2.6 - cfg.homeZ),
        currentYaw: Math.atan2(-cfg.homeX, 2.6 - cfg.homeZ),
        state: 'idle',
        stateElapsed: 0,
        stateDuration: 1,
        isGolden: false,
        kickSide: cfg.index === 0 ? 1 : -1,
        stagedBallPosX: cfg.homeX,
        stagedBallPosZ: cfg.homeZ + 1.0,
        stagedBall,
        stagedShadow,
        chargeRing,
        chargeRingMat,
        phaseOffset: cfg.phaseOffset,
      });
    }
  }

  public setThirdStrikerUnlocked(unlocked: boolean): void {
    if (this.thirdStrikerUnlocked === unlocked) return;
    this.thirdStrikerUnlocked = unlocked;
    const yellowActor = this.actors[2];
    if (!yellowActor) return;
    yellowActor.rig.root.visible = unlocked;
    if (unlocked) {
      yellowActor.state = 'celebrate';
      yellowActor.stateElapsed = 0;
      yellowActor.stateDuration = 0.72;
      yellowActor.startX = yellowActor.homeX;
      yellowActor.startZ = yellowActor.homeZ - 2.2;
      yellowActor.targetX = yellowActor.homeX;
      yellowActor.targetZ = yellowActor.homeZ;
      yellowActor.x = yellowActor.homeX;
      yellowActor.z = yellowActor.homeZ - 2.2;
      this.spawnKickBurst(yellowActor.homeX, yellowActor.homeZ, true);
    } else {
      yellowActor.stagedBall.visible = false;
      yellowActor.stagedShadow.visible = false;
      yellowActor.chargeRing.visible = false;
    }
  }

  public reset(): void {
    this.thirdStrikerUnlocked = false;
    for (const a of this.actors) {
      a.state = 'idle';
      a.stateElapsed = 0;
      a.x = a.homeX;
      a.z = a.homeZ;
      a.startX = a.homeX;
      a.startZ = a.homeZ;
      a.targetX = a.homeX;
      a.targetZ = a.homeZ;
      a.isGolden = false;
      a.stagedBall.visible = false;
      a.stagedShadow.visible = false;
      a.chargeRing.visible = false;
      a.rig.root.visible = a.index !== 2;
      a.rig.root.position.set(a.homeX, 0, a.homeZ);
      a.rig.bodyGroup.rotation.set(0, 0, 0);
      a.rig.bodyGroup.position.set(0, 0.96, 0);
      a.rig.leftArm.rotation.set(0, 0, 0);
      a.rig.rightArm.rotation.set(0, 0, 0);
      a.rig.leftLeg.rotation.set(0, 0, 0);
      a.rig.rightLeg.rotation.set(0, 0, 0);
    }
    for (const b of this.bursts) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  public startWindup(params: {
    strikerIndex: 0 | 1 | 2;
    ballX: number;
    ballZ: number;
    goalTargetX: number;
    isGolden: boolean;
    windupSec: number;
  }): void {
    const actor = this.actors[params.strikerIndex];
    if (!actor) return;
    if (params.strikerIndex === 2 && !this.thirdStrikerUnlocked) {
      this.setThirdStrikerUnlocked(true);
    }

    actor.state = 'windup';
    actor.stateElapsed = 0;
    actor.stateDuration = Math.max(0.22, params.windupSec);
    actor.isGolden = params.isGolden;
    actor.kickSide = params.ballX >= actor.x ? 1 : -1;

    actor.stagedBallPosX = params.ballX;
    actor.stagedBallPosZ = params.ballZ;

    // Plant foot slightly behind and to the side of the staged ball before kicking
    actor.startX = actor.x;
    actor.startZ = actor.z;
    actor.targetX = params.ballX - actor.kickSide * 0.38;
    actor.targetZ = params.ballZ - 0.88;
    actor.facingY = Math.atan2(params.goalTargetX - params.ballX, 2.6 - params.ballZ);

    const matsData = actor.stagedBall.userData as {
      normalBallMat: THREE.Material;
      goldBallMat: THREE.Material;
    };
    actor.stagedBall.material = params.isGolden ? matsData.goldBallMat : matsData.normalBallMat;
    actor.stagedBall.position.set(params.ballX, 0.42, params.ballZ);
    actor.stagedBall.visible = true;

    actor.stagedShadow.position.set(params.ballX, 0.03, params.ballZ);
    actor.stagedShadow.visible = true;

    actor.chargeRingMat.color.setHex(
      params.isGolden
        ? 0xfacc15
        : params.strikerIndex === 0
          ? 0x38bdf8
          : params.strikerIndex === 1
            ? 0xfb7185
            : 0xfde047,
    );
    actor.chargeRing.position.set(params.ballX, 0.04, params.ballZ);
    actor.chargeRing.visible = true;
  }

  public triggerKick(strikerIndex: 0 | 1 | 2, ballX: number, ballZ: number, isGolden: boolean): void {
    const actor = this.actors[strikerIndex];
    if (actor) {
      actor.state = 'kick';
      actor.stateElapsed = 0;
      actor.stateDuration = 0.28;
      actor.isGolden = isGolden;
      actor.stagedBall.visible = false;
      actor.stagedShadow.visible = false;
      actor.chargeRing.visible = false;
    }

    this.spawnKickBurst(ballX, ballZ, isGolden);
  }

  private spawnKickBurst(ballX: number, ballZ: number, isGolden: boolean): void {
    let spawned = 0;
    for (let i = 0; i < this.bursts.length && spawned < 10; i++) {
      const b = this.bursts[i];
      if (b.active) continue;
      b.active = true;
      b.life = 0;
      b.maxLife = 0.36 + Math.random() * 0.14;
      b.mat.color.setHex(
        isGolden
          ? spawned % 2 === 0
            ? 0xfacc15
            : 0xffffff
          : spawned % 3 === 0
            ? 0xa3e635
            : 0xffffff,
      );
      b.mat.opacity = 1;
      b.mesh.position.set(ballX, 0.42, ballZ);
      b.mesh.scale.setScalar(isGolden ? 1.25 : 0.95);
      b.mesh.visible = true;
      const angle = (Math.PI * 2 * spawned) / 10 + Math.random() * 0.3;
      const spd = 2.2 + Math.random() * 2.6;
      b.vx = Math.cos(angle) * spd;
      b.vy = 2.4 + Math.random() * 2.4;
      b.vz = 1.6 + Math.random() * 2.2;
      spawned++;
    }
  }

  public notifyOutcome(outcome: 'saved' | 'goal'): void {
    for (const actor of this.actors) {
      if (actor.state === 'idle' || actor.state === 'celebrate') {
        if (outcome === 'goal') {
          actor.state = 'celebrate';
          actor.stateElapsed = 0;
          actor.stateDuration = 0.72;
        } else if (actor.state === 'idle') {
          actor.state = 'surprised';
          actor.stateElapsed = 0;
          actor.stateDuration = 0.55;
        }
      }
    }
  }

  public update(nowMs: number, dtSec: number, freezeMotion = false): void {
    const tSec = nowMs * 0.001;

    // Update kick particles even if strikers are idling
    if (!freezeMotion) {
      for (let i = 0; i < this.bursts.length; i++) {
        const b = this.bursts[i];
        if (!b.active) continue;
        b.life += dtSec;
        if (b.life >= b.maxLife) {
          b.active = false;
          b.mesh.visible = false;
          continue;
        }
        const progress = b.life / b.maxLife;
        b.vy -= 9.5 * dtSec;
        b.mesh.position.x += b.vx * dtSec;
        b.mesh.position.y = Math.max(0.05, b.mesh.position.y + b.vy * dtSec);
        b.mesh.position.z += b.vz * dtSec;
        b.mesh.rotation.x += 8 * dtSec;
        b.mesh.rotation.y += 10 * dtSec;
        b.mesh.scale.setScalar((1 - progress * 0.7) * 1.0);
        b.mat.opacity = 1 - progress;
      }
    }

    for (const a of this.actors) {
      if (a.index === 2 && !this.thirdStrikerUnlocked) continue;
      if (!freezeMotion) {
        a.stateElapsed += dtSec;
      }

      if (a.state === 'windup') {
        const p = clamp(a.stateElapsed / a.stateDuration, 0, 1);
        // First 55% runs into stance behind the ball, then winds leg back for the strike!
        const moveP = clamp(p / 0.58, 0, 1);
        const smoothMove = moveP * moveP * (3 - 2 * moveP);
        a.x = THREE.MathUtils.lerp(a.startX, a.targetX, smoothMove);
        a.z = THREE.MathUtils.lerp(a.startZ, a.targetZ, smoothMove);

        const windP = clamp((p - 0.3) / 0.7, 0, 1);
        const runStep = moveP < 0.98 ? Math.sin(p * Math.PI * 5) : 0;

        // Spin-kick telegraph on golden shots!
        const goldenSpin = a.isGolden ? Math.sin(windP * Math.PI) * Math.PI * 2 : 0;
        a.currentYaw = THREE.MathUtils.damp(a.currentYaw, a.facingY, 12, dtSec);
        a.rig.root.position.set(a.x, Math.abs(runStep) * 0.14 + (a.isGolden ? Math.sin(windP * Math.PI) * 0.35 : 0), a.z);
        a.rig.root.rotation.y = a.currentYaw + goldenSpin;

        // Pull kicking leg far back (+X rotation swings leg toward -Z)
        const legBack = windP * (a.isGolden ? 1.32 : 1.08);
        if (a.kickSide === 1) {
          a.rig.rightLeg.rotation.x = legBack + runStep * 0.35;
          a.rig.leftLeg.rotation.x = -windP * 0.28 - runStep * 0.35;
        } else {
          a.rig.leftLeg.rotation.x = legBack + runStep * 0.35;
          a.rig.rightLeg.rotation.x = -windP * 0.28 - runStep * 0.35;
        }

        // Torso leans back & arms open wide for balance
        a.rig.bodyGroup.position.y = 0.96;
        a.rig.bodyGroup.rotation.x = -windP * 0.24;
        a.rig.bodyGroup.rotation.z = a.kickSide * windP * 0.18;
        a.rig.leftArm.rotation.z = -0.55 * windP;
        a.rig.rightArm.rotation.z = 0.55 * windP;
        a.rig.leftArm.rotation.x = (a.kickSide === 1 ? -0.75 : 0.45) * windP;
        a.rig.rightArm.rotation.x = (a.kickSide === 1 ? 0.45 : -0.75) * windP;

        // Subtle pulse on staged ball and ground charge ring
        const pulse = 1 + Math.sin(p * Math.PI * 6) * 0.08;
        a.stagedBall.scale.setScalar(pulse);
        a.stagedBall.rotation.y += dtSec * (a.isGolden ? 6 : 2.5);
        a.chargeRing.scale.setScalar(1.35 - p * 0.55);
        a.chargeRingMat.opacity = 0.35 + p * 0.55;
      } else if (a.state === 'kick') {
        const p = clamp(a.stateElapsed / a.stateDuration, 0, 1);
        const snap = easeOutBack(Math.min(1, p * 1.45));

        // Explosive follow-through forward (+Z)
        const swingForward = THREE.MathUtils.lerp(0.9, -1.28, snap);
        if (a.kickSide === 1) {
          a.rig.rightLeg.rotation.x = swingForward;
          a.rig.leftLeg.rotation.x = 0.32;
        } else {
          a.rig.leftLeg.rotation.x = swingForward;
          a.rig.rightLeg.rotation.x = 0.32;
        }

        const hopY = Math.sin(p * Math.PI) * (a.isGolden ? 0.55 : 0.28);
        a.rig.root.position.set(a.x, hopY, a.z);
        a.rig.root.rotation.y = a.facingY;
        a.rig.bodyGroup.position.y = 0.96;
        a.rig.bodyGroup.rotation.x = 0.26 * (1 - p * 0.5);
        a.rig.bodyGroup.rotation.z = -a.kickSide * 0.22;

        a.rig.leftArm.rotation.z = -0.85;
        a.rig.rightArm.rotation.z = 0.85;
        a.rig.leftArm.rotation.x = a.kickSide === 1 ? 0.75 : -0.65;
        a.rig.rightArm.rotation.x = a.kickSide === 1 ? -0.65 : 0.75;

        if (!freezeMotion && p >= 1) {
          a.state = 'celebrate';
          a.stateElapsed = 0;
          a.stateDuration = 0.52;
          a.startX = a.x;
          a.startZ = a.z;
          a.targetX = a.homeX + (Math.random() - 0.5) * 1.1;
          a.targetZ = a.homeZ + (Math.random() - 0.5) * 0.8;
        }
      } else if (a.state === 'celebrate') {
        const p = clamp(a.stateElapsed / a.stateDuration, 0, 1);
        // Cheerful victory hop + jog back toward midfield zone
        a.x = THREE.MathUtils.lerp(a.startX, a.targetX, p);
        a.z = THREE.MathUtils.lerp(a.startZ, a.targetZ, p);
        const hop = Math.abs(Math.sin(p * Math.PI * 2)) * 0.42;
        a.rig.root.position.set(a.x, hop, a.z);
        a.rig.root.rotation.y = a.facingY + Math.sin(p * Math.PI * 2) * 0.35;
        a.rig.bodyGroup.position.y = 0.96;
        a.rig.bodyGroup.rotation.set(0, 0, Math.sin(p * Math.PI * 4) * 0.14);
        a.rig.leftArm.rotation.set(-0.35, 0, -1.25);
        a.rig.rightArm.rotation.set(-0.35, 0, 1.25);
        a.rig.leftLeg.rotation.x = Math.sin(p * Math.PI * 4) * 0.35;
        a.rig.rightLeg.rotation.x = -Math.sin(p * Math.PI * 4) * 0.35;

        if (!freezeMotion && p >= 1) {
          a.state = 'idle';
          a.stateElapsed = 0;
        }
      } else if (a.state === 'surprised') {
        const p = clamp(a.stateElapsed / a.stateDuration, 0, 1);
        const shake = Math.sin(p * Math.PI * 6) * (1 - p) * 0.35;
        a.rig.root.position.set(a.x, Math.sin(p * Math.PI) * 0.25, a.z);
        a.rig.root.rotation.y = a.facingY + shake;
        a.rig.bodyGroup.position.y = 0.96;
        a.rig.bodyGroup.rotation.set(-0.18 * (1 - p), 0, shake * 0.5);
        a.rig.leftArm.rotation.set(-0.4, 0, -1.0);
        a.rig.rightArm.rotation.set(-0.4, 0, 1.0);
        a.rig.leftLeg.rotation.x = 0.15;
        a.rig.rightLeg.rotation.x = -0.15;

        if (!freezeMotion && p >= 1) {
          a.state = 'idle';
          a.stateElapsed = 0;
        }
      } else {
        // Lively footballer idle / ready footwork bounce facing the goal
        const bounce = Math.abs(Math.sin(tSec * 4.4 + a.phaseOffset)) * 0.14;
        const swayX = Math.sin(tSec * 2.2 + a.phaseOffset) * 0.28;
        a.rig.root.position.set(a.x + swayX, bounce, a.z);
        const lookAtGoal = Math.atan2(-(a.x + swayX), 2.6 - a.z);
        a.currentYaw = THREE.MathUtils.damp(a.currentYaw, lookAtGoal, 8, dtSec);
        a.rig.root.rotation.y = a.currentYaw;
        a.rig.bodyGroup.position.y = 0.96;
        a.rig.bodyGroup.rotation.set(
          0.06,
          Math.sin(tSec * 1.9 + a.phaseOffset) * 0.18,
          Math.cos(tSec * 4.4 + a.phaseOffset) * 0.08,
        );
        const step = Math.sin(tSec * 8.8 + a.phaseOffset) * 0.32;
        a.rig.leftLeg.rotation.x = step;
        a.rig.rightLeg.rotation.x = -step;
        a.rig.leftArm.rotation.set(step * 0.55, 0, -0.18);
        a.rig.rightArm.rotation.set(-step * 0.55, 0, 0.18);
      }

      // Keep contact shadow anchored on the grass even during jumps
      const jumpHeight = a.rig.root.position.y;
      a.rig.shadow.position.y = 0.03 - jumpHeight / STRIKER_SCALE;
      const shScale = Math.max(0.45, 1 - jumpHeight * 0.25);
      a.rig.shadow.scale.setScalar(shScale);
    }
  }

  public dispose(): void {
    for (const a of this.actors) {
      this.scene.remove(a.rig.root, a.stagedBall, a.stagedShadow, a.chargeRing);
      a.rig.dispose();
    }
    this.actors = [];

    for (const b of this.bursts) {
      this.scene.remove(b.mesh);
      b.mat.dispose();
    }
    this.bursts = [];

    this.stagedBallGeo.dispose();
    this.stagedShadowGeo.dispose();
    this.chargeRingGeo.dispose();
    this.burstGeo.dispose();
    this.trackedMats.forEach((m) => m.dispose());
    this.trackedMats = [];
    this.mats.dispose();
  }
}
