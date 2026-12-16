import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type {
  CalibrationStatus,
  LanePosition,
  MiniSkeletonPoint,
  MotionAction,
  TelemetryPacket,
} from '../types/game';

export interface BodyMotionBaseline {
  centerX: number;
  noseY: number;
  shoulderY: number;
  coreY: number;
  hipY: number;
  shoulderWidth: number;
  torsoHeight: number;
  scale: number;
}

interface FrameSample {
  centerX: number;
  noseY: number;
  shoulderY: number;
  coreY: number;
  hipY: number;
  shoulderWidth: number;
  torsoHeight: number;
}

interface CoreHistorySample {
  t: number;
  coreY: number;
  shoulderY: number;
}

interface RunSample {
  t: number;
  shoulderY: number;
  kneeDiff: number;
}

interface EnergySample {
  t: number;
  energy: number;
}

const CALIBRATION_TARGET_FRAMES = 16;
const SKELETON_INDICES = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26] as const;

type JumpPhase = 'GROUNDED' | 'AIRBORNE';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function vis(lm?: NormalizedLandmark): number {
  return lm?.visibility ?? 0;
}

function lerp(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

export class FullBodyMotionDetector {
  private calibrationSamples: FrameSample[] = [];
  private baseline: BodyMotionBaseline | null = null;

  // Temporal EMA smoothed upper-body anchors (eliminates MediaPipe jitter)
  private smoothCenterX: number | null = null;
  private smoothShoulderY: number | null = null;
  private smoothNoseY: number | null = null;
  private smoothCoreY: number | null = null;
  private smoothShoulderWidth: number | null = null;

  private prevTimestampMs: number | null = null;
  private prevNose: { x: number; y: number } | null = null;
  private prevLWrist: { x: number; y: number } | null = null;
  private prevRWrist: { x: number; y: number } | null = null;

  private coreHistory: CoreHistorySample[] = [];
  private jumpPhase: JumpPhase = 'GROUNDED';
  private airborneStartMs = 0;
  private lastJumpLandedMs = 0;
  private jumpEmitUntilMs = 0;
  private lastJumpTriggerMs = 0;
  private jumpCount = 0;

  private isDuckLatched = false;
  private duckStartedAtMs = 0;
  private duckStillStartMs: number | null = null;
  private duckLatchUntilMs = 0;
  private reanchorUntilMs = 0;
  private punchLatchUntilMs = 0;
  private freezeStartMs: number | null = null;
  private activeLane: LanePosition = 'CENTER';

  private runWindow: RunSample[] = [];
  private energyWindow: EnergySample[] = [];

  public resetCalibration(): void {
    this.calibrationSamples = [];
    this.baseline = null;
    this.smoothCenterX = null;
    this.smoothShoulderY = null;
    this.smoothNoseY = null;
    this.smoothCoreY = null;
    this.smoothShoulderWidth = null;
    this.prevTimestampMs = null;
    this.prevNose = null;
    this.prevLWrist = null;
    this.prevRWrist = null;
    this.coreHistory = [];
    this.jumpPhase = 'GROUNDED';
    this.airborneStartMs = 0;
    this.lastJumpLandedMs = 0;
    this.jumpEmitUntilMs = 0;
    this.lastJumpTriggerMs = 0;
    this.jumpCount = 0;
    this.isDuckLatched = false;
    this.duckStartedAtMs = 0;
    this.duckStillStartMs = null;
    this.duckLatchUntilMs = 0;
    this.reanchorUntilMs = 0;
    this.punchLatchUntilMs = 0;
    this.freezeStartMs = null;
    this.activeLane = 'CENTER';
    this.runWindow = [];
    this.energyWindow = [];
  }

  public isCalibrated(): boolean {
    return this.baseline !== null;
  }

  public getBaseline(): BodyMotionBaseline | null {
    return this.baseline;
  }

  public process(landmarks: NormalizedLandmark[] | undefined, nowMs: number): TelemetryPacket {
    if (!landmarks || landmarks.length < 27) {
      return {
        ts: nowMs,
        calibrated: this.baseline !== null,
        calibrationProgress: this.baseline
          ? 1
          : this.calibrationSamples.length / CALIBRATION_TARGET_FRAMES,
        calibrationStatus: this.baseline ? 'READY' : 'SEARCHING',
        lane: 'CENTER',
        activeActions: [],
        primaryAction: 'IDLE',
        jumpSeq: this.jumpCount,
        energy: 0,
      };
    }

    const nose = landmarks[0];
    const lEye = landmarks[2];
    const rEye = landmarks[5];
    const lShoulder = landmarks[11];
    const rShoulder = landmarks[12];
    const lWrist = landmarks[15];
    const rWrist = landmarks[16];
    const lHip = landmarks[23];
    const rHip = landmarks[24];
    const lKnee = landmarks[25];
    const rKnee = landmarks[26];

    // Build clean compact skeleton; mask off-frame hallucinated hips/knees with low confidence
    const skeleton: MiniSkeletonPoint[] = SKELETON_INDICES.map((idx) => {
      const lm = landmarks[idx];
      let v = lm.visibility ?? 0;
      if (idx >= 23 && (v < 0.42 || lm.y > 0.99 || lm.y < 0.05)) {
        v = 0;
      }
      return {
        x: Math.round(lm.x * 10000) / 10000,
        y: Math.round(lm.y * 10000) / 10000,
        v: Math.round(v * 100) / 100,
      };
    });

    const shouldersVisible = vis(lShoulder) >= 0.36 && vis(rShoulder) >= 0.36;
    const headVisible =
      vis(nose) >= 0.34 || (vis(lEye) >= 0.34 && vis(rEye) >= 0.34);
    const coreVisible = shouldersVisible && headVisible;

    // Fallback head Y using eyes if nose briefly occluded
    const rawNoseY =
      vis(nose) >= 0.3
        ? nose.y
        : vis(lEye) >= 0.3 && vis(rEye) >= 0.3
          ? (lEye.y + rEye.y) * 0.5 + 0.018
          : lShoulder.y - 0.1;
    const rawNoseX =
      vis(nose) >= 0.3 ? nose.x : (lShoulder.x + rShoulder.x) * 0.5;

    // Upper-body-first anchor: NEVER jumps abruptly when hips enter/leave bottom of frame!
    const rawShoulderCenterX = (lShoulder.x + rShoulder.x) * 0.5;
    const rawShoulderY = (lShoulder.y + rShoulder.y) * 0.5;
    const rawShoulderWidth = clamp(Math.abs(lShoulder.x - rShoulder.x), 0.08, 0.52);
    const rawCoreY = rawShoulderY * 0.62 + rawNoseY * 0.38;

    const hipsTrulyVisible =
      vis(lHip) >= 0.48 &&
      vis(rHip) >= 0.48 &&
      lHip.y > rawShoulderY + 0.08 &&
      lHip.y < 0.98 &&
      rHip.y < 0.98;
    const hipY = hipsTrulyVisible
      ? (lHip.y + rHip.y) * 0.5
      : rawShoulderY + rawShoulderWidth * 1.32;
    const torsoHeight = Math.max(hipY - rawShoulderY, rawShoulderWidth * 1.12);

    // Smooth upper-body core signals cleanly (responsive EMA, ~1 frame lag, kills MediaPipe jitter)
    if (coreVisible) {
      if (this.smoothCenterX === null) {
        this.smoothCenterX = rawShoulderCenterX;
        this.smoothShoulderY = rawShoulderY;
        this.smoothNoseY = rawNoseY;
        this.smoothCoreY = rawCoreY;
        this.smoothShoulderWidth = rawShoulderWidth;
      } else {
        this.smoothCenterX = lerp(this.smoothCenterX, rawShoulderCenterX, 0.48);
        this.smoothShoulderY = lerp(this.smoothShoulderY!, rawShoulderY, 0.52);
        this.smoothNoseY = lerp(this.smoothNoseY!, rawNoseY, 0.5);
        this.smoothCoreY = lerp(this.smoothCoreY!, rawCoreY, 0.52);
        this.smoothShoulderWidth = lerp(this.smoothShoulderWidth!, rawShoulderWidth, 0.24);
      }
    }

    const centerX = this.smoothCenterX ?? rawShoulderCenterX;
    const shoulderY = this.smoothShoulderY ?? rawShoulderY;
    const noseY = this.smoothNoseY ?? rawNoseY;
    const coreY = this.smoothCoreY ?? rawCoreY;
    const shoulderWidth = this.smoothShoulderWidth ?? rawShoulderWidth;

    // A) Real upright upper-body calibration (works waist-up, chest-up, or full-body!)
    if (!this.baseline) {
      let calStatus: CalibrationStatus = 'SEARCHING';

      if (coreVisible) {
        const uprightHeadAboveShoulders = shoulderY > noseY + 0.028;
        const shouldersLevel =
          Math.abs(lShoulder.y - rShoulder.y) < Math.max(0.1, shoulderWidth * 0.55);
        const insideFrame =
          centerX >= 0.08 &&
          centerX <= 0.92 &&
          noseY >= 0.04 &&
          shoulderY <= 0.92;

        if (!uprightHeadAboveShoulders || !shouldersLevel || !insideFrame) {
          calStatus = 'NOT_VERTICAL';
          if (this.calibrationSamples.length > 0) {
            this.calibrationSamples.pop();
          }
        } else {
          const prev = this.calibrationSamples[this.calibrationSamples.length - 1];
          const isSteady =
            !prev ||
            (Math.abs(coreY - prev.coreY) < 0.018 &&
              Math.abs(centerX - prev.centerX) < 0.028 &&
              Math.abs(shoulderWidth - prev.shoulderWidth) < 0.022);

          calStatus = 'HOLD_STILL';
          if (!isSteady) {
            this.calibrationSamples = this.calibrationSamples.slice(-4);
          } else {
            this.calibrationSamples.push({
              centerX,
              noseY,
              shoulderY,
              coreY,
              hipY,
              shoulderWidth,
              torsoHeight,
            });
          }
        }
      }

      const progress = clamp(
        this.calibrationSamples.length / CALIBRATION_TARGET_FRAMES,
        0,
        1,
      );

      if (this.calibrationSamples.length >= CALIBRATION_TARGET_FRAMES) {
        const count = this.calibrationSamples.length;
        const avg = this.calibrationSamples.reduce(
          (acc, s) => ({
            centerX: acc.centerX + s.centerX / count,
            noseY: acc.noseY + s.noseY / count,
            shoulderY: acc.shoulderY + s.shoulderY / count,
            coreY: acc.coreY + s.coreY / count,
            hipY: acc.hipY + s.hipY / count,
            shoulderWidth: acc.shoulderWidth + s.shoulderWidth / count,
            torsoHeight: acc.torsoHeight + s.torsoHeight / count,
          }),
          {
            centerX: 0,
            noseY: 0,
            shoulderY: 0,
            coreY: 0,
            hipY: 0,
            shoulderWidth: 0,
            torsoHeight: 0,
          },
        );

        this.baseline = {
          ...avg,
          scale: clamp(avg.shoulderWidth * 1.45, 0.14, 0.45),
        };
        this.prevTimestampMs = nowMs;
        this.coreHistory = [{ t: nowMs, coreY: avg.coreY, shoulderY: avg.shoulderY }];
        this.prevNose = { x: rawNoseX, y: noseY };
        this.prevLWrist = { x: lWrist.x, y: lWrist.y };
        this.prevRWrist = { x: rWrist.x, y: rWrist.y };
        calStatus = 'READY';
      }

      return {
        ts: nowMs,
        calibrated: this.baseline !== null,
        calibrationProgress: this.baseline ? 1 : progress,
        calibrationStatus: calStatus,
        lane: 'CENTER',
        activeActions: [],
        primaryAction: 'IDLE',
        jumpSeq: this.jumpCount,
        energy: 0,
        skeleton,
      };
    }

    // If person briefly steps completely out of camera view, emit safe IDLE without false actions
    if (!coreVisible) {
      this.prevTimestampMs = nowMs;
      return {
        ts: nowMs,
        calibrated: true,
        calibrationProgress: 1,
        calibrationStatus: 'READY',
        lane: this.activeLane,
        activeActions: [],
        primaryAction: 'IDLE',
        jumpSeq: this.jumpCount,
        energy: 0,
        skeleton,
      };
    }

    const ref = this.baseline;
    const dtSec = this.prevTimestampMs
      ? clamp((nowMs - this.prevTimestampMs) / 1000, 0.008, 0.25)
      : 0.033;

    // 1. Lateral lane (MOVE_LEFT, CENTER, MOVE_RIGHT) with hysteresis so leaning/stepping never flickers
    const deltaX = centerX - ref.centerX;
    const enterLaneThreshold = clamp(ref.shoulderWidth * 0.42, 0.062, 0.135);
    const exitLaneThreshold = enterLaneThreshold * 0.64;

    if (this.activeLane === 'CENTER') {
      if (deltaX < -enterLaneThreshold) this.activeLane = 'MOVE_LEFT';
      else if (deltaX > enterLaneThreshold) this.activeLane = 'MOVE_RIGHT';
    } else if (this.activeLane === 'MOVE_LEFT') {
      if (deltaX > enterLaneThreshold) this.activeLane = 'MOVE_RIGHT';
      else if (deltaX > -exitLaneThreshold) this.activeLane = 'CENTER';
    } else if (this.activeLane === 'MOVE_RIGHT') {
      if (deltaX < -enterLaneThreshold) this.activeLane = 'MOVE_LEFT';
      else if (deltaX < exitLaneThreshold) this.activeLane = 'CENTER';
    }
    const lane = this.activeLane;

    // Maintain ~160ms core history window for noise-free upward/downward vertical velocity
    this.coreHistory.push({ t: nowMs, coreY, shoulderY });
    while (this.coreHistory.length > 2 && nowMs - this.coreHistory[0].t > 160) {
      this.coreHistory.shift();
    }
    const oldest = this.coreHistory[0];
    const windowDtSec = Math.max(0.03, (nowMs - oldest.t) / 1000);
    const upwardVel = (oldest.coreY - coreY) / windowDtSec;
    const shoulderUpVel = (oldest.shoulderY - shoulderY) / windowDtSec;
    const effectiveUpVel = Math.max(upwardVel, shoulderUpVel * 0.9);
    const downwardVel = -upwardVel;
    const shoulderDownVel = -shoulderUpVel;

    // Wrist speeds + 500ms motion energy window (used by Punch, Freeze, and upright stillness recovery)
    let lWristSpeed = 0;
    let rWristSpeed = 0;

    if (this.prevLWrist) {
      lWristSpeed =
        Math.hypot(lWrist.x - this.prevLWrist.x, lWrist.y - this.prevLWrist.y) / dtSec;
    }
    if (this.prevRWrist) {
      rWristSpeed =
        Math.hypot(rWrist.x - this.prevRWrist.x, rWrist.y - this.prevRWrist.y) / dtSec;
    }

    const noseDelta = this.prevNose
      ? Math.abs(rawNoseX - this.prevNose.x) + Math.abs(noseY - this.prevNose.y)
      : 0;
    const shoulderDelta =
      this.coreHistory.length >= 2
        ? Math.abs(shoulderY - this.coreHistory[this.coreHistory.length - 2].shoulderY)
        : 0;
    const frameEnergy =
      noseDelta + shoulderDelta + (lWristSpeed + rWristSpeed) * dtSec * 0.25;

    this.energyWindow.push({ t: nowMs, energy: frameEnergy });
    while (this.energyWindow.length > 0 && nowMs - this.energyWindow[0].t > 500) {
      this.energyWindow.shift();
    }
    const avgEnergy =
      this.energyWindow.reduce((sum, s) => sum + s.energy, 0) /
      Math.max(this.energyWindow.length, 1);

    // 2. Real Jump Detection (works upper-body only OR full-body, ZERO continuous false jumping!)
    // Scale thresholds off always-visible shoulderWidth (~0.048..0.11 of frame height)
    const jumpLiftThreshold = clamp(ref.shoulderWidth * 0.24, 0.048, 0.11);
    const coreLift = ref.coreY - coreY;
    const shoulderLift = ref.shoulderY - shoulderY;
    const noseLift = ref.noseY - noseY;

    // Both shoulders AND head must rise together, AND there must be genuine upward jump velocity
    const bodyRoseTogether =
      coreLift >= jumpLiftThreshold &&
      shoulderLift >= jumpLiftThreshold * 0.72 &&
      noseLift >= jumpLiftThreshold * 0.68;

    const strongImpulseJump =
      effectiveUpVel >= 0.24 &&
      coreLift >= jumpLiftThreshold * 0.78 &&
      shoulderLift >= jumpLiftThreshold * 0.58;

    if (this.jumpPhase === 'GROUNDED') {
      if (
        (bodyRoseTogether && effectiveUpVel >= 0.16) ||
        strongImpulseJump
      ) {
        if (nowMs - this.lastJumpTriggerMs >= 280) {
          this.jumpCount += 1;
          this.lastJumpTriggerMs = nowMs;
          this.jumpEmitUntilMs = nowMs + 220;
          this.jumpPhase = 'AIRBORNE';
          this.airborneStartMs = nowMs;
        }
      }
    } else {
      // AIRBORNE: Wait until body lands back near baseline OR timeout if camera/posture shifted permanently
      const landed =
        coreLift < jumpLiftThreshold * 0.42 && effectiveUpVel < 0.12;
      const staleAirborne = nowMs - this.airborneStartMs > 900;
      if ((landed && nowMs - this.airborneStartMs > 150) || staleAirborne) {
        this.jumpPhase = 'GROUNDED';
        this.lastJumpLandedMs = nowMs;
        if (staleAirborne && coreLift > jumpLiftThreshold * 0.5) {
          // User permanently moved higher/closer; smoothly re-anchor baseline so it never locks
          ref.coreY = lerp(ref.coreY, coreY, 0.45);
          ref.shoulderY = lerp(ref.shoulderY, shoulderY, 0.45);
          ref.noseY = lerp(ref.noseY, noseY, 0.45);
        }
      }
    }

    const isJumping = nowMs <= this.jumpEmitUntilMs;

    // 3. Duck / Squat (DUCK) — requires real shoulder+head drop & auto-releases if user stands still upright
    const duckEnterThreshold = clamp(ref.shoulderWidth * 0.46, 0.095, 0.2);
    const duckExitThreshold = duckEnterThreshold * 0.65;
    const coreDrop = coreY - ref.coreY;
    const shoulderDrop = shoulderY - ref.shoulderY;
    const noseDrop = noseY - ref.noseY;

    const uprightHeadAboveShoulders =
      shoulderY > noseY + 0.025 &&
      Math.abs(lShoulder.y - rShoulder.y) < Math.max(0.11, shoulderWidth * 0.55);

    if (!this.isDuckLatched) {
      const canStartDuck =
        this.jumpPhase === 'GROUNDED' &&
        !isJumping &&
        nowMs - this.lastJumpLandedMs >= 320;
      const hasDownwardMotion = downwardVel >= 0.14 || shoulderDownVel >= 0.12;
      const deepSquatDrop =
        coreDrop >= duckEnterThreshold * 1.25 &&
        shoulderDrop >= duckEnterThreshold * 0.98;

      if (
        canStartDuck &&
        coreDrop >= duckEnterThreshold &&
        shoulderDrop >= duckEnterThreshold * 0.8 &&
        noseDrop >= duckEnterThreshold * 0.6 &&
        (hasDownwardMotion || deepSquatDrop)
      ) {
        this.isDuckLatched = true;
        this.duckStartedAtMs = nowMs;
        this.duckStillStartMs = null;
        this.duckLatchUntilMs = nowMs + 260;
      }
    } else if (isJumping || this.jumpPhase === 'AIRBORNE') {
      this.isDuckLatched = false;
      this.duckLatchUntilMs = 0;
      this.duckStillStartMs = null;
      this.duckStartedAtMs = 0;
    } else {
      const isVerticallyStill =
        Math.abs(upwardVel) < 0.055 &&
        Math.abs(shoulderUpVel) < 0.055 &&
        avgEnergy < 0.022;
      const distanceShifted =
        Math.abs(shoulderWidth - ref.shoulderWidth) /
          Math.max(ref.shoulderWidth, 0.08) >
        0.16;

      if (isVerticallyStill) {
        if (this.duckStillStartMs === null) {
          this.duckStillStartMs = nowMs;
        }
      } else {
        this.duckStillStartMs = null;
      }

      const stillStandingRelease =
        (this.duckStillStartMs !== null &&
          nowMs - this.duckStillStartMs >= 850 &&
          uprightHeadAboveShoulders) ||
        (this.duckStillStartMs !== null &&
          distanceShifted &&
          nowMs - this.duckStillStartMs >= 320) ||
        (this.duckStartedAtMs > 0 &&
          nowMs - this.duckStartedAtMs >= 1650 &&
          Math.abs(upwardVel) < 0.06 &&
          Math.abs(shoulderUpVel) < 0.06);

      if (stillStandingRelease) {
        // Player is standing calmly at a shifted distance/camera angle — unlock DUCK & re-anchor!
        this.isDuckLatched = false;
        this.duckLatchUntilMs = 0;
        this.duckStillStartMs = null;
        this.duckStartedAtMs = 0;
        this.reanchorUntilMs = nowMs + 700;
        ref.noseY = lerp(ref.noseY, noseY, 0.55);
        ref.shoulderY = lerp(ref.shoulderY, shoulderY, 0.55);
        ref.coreY = lerp(ref.coreY, coreY, 0.55);
        ref.hipY = lerp(ref.hipY, hipY, 0.45);
        ref.shoulderWidth = lerp(ref.shoulderWidth, shoulderWidth, 0.45);
        ref.torsoHeight = lerp(ref.torsoHeight, torsoHeight, 0.45);
        ref.scale = clamp(ref.shoulderWidth * 1.45, 0.14, 0.45);
      } else if (coreDrop < duckExitThreshold && nowMs > this.duckLatchUntilMs) {
        this.isDuckLatched = false;
        this.duckStillStartMs = null;
        this.duckStartedAtMs = 0;
      } else if (coreDrop >= duckExitThreshold) {
        this.duckLatchUntilMs = nowMs + 150;
      }
    }
    const isDucking = !isJumping && this.isDuckLatched;

    // 4. Punch (PUNCH) with 420ms latch
    const lArmReach = Math.hypot(lWrist.x - lShoulder.x, lWrist.y - lShoulder.y);
    const rArmReach = Math.hypot(rWrist.x - rShoulder.x, rWrist.y - rShoulder.y);

    const lPunch =
      vis(lWrist) > 0.35 &&
      vis(lShoulder) > 0.35 &&
      lWristSpeed > 0.85 &&
      lArmReach > ref.shoulderWidth * 0.72 &&
      lWrist.y < ref.hipY + 0.08;

    const rPunch =
      vis(rWrist) > 0.35 &&
      vis(rShoulder) > 0.35 &&
      rWristSpeed > 0.85 &&
      rArmReach > ref.shoulderWidth * 0.72 &&
      rWrist.y < ref.hipY + 0.08;

    if (lPunch || rPunch) {
      this.punchLatchUntilMs = nowMs + 420;
    }
    const isPunching = nowMs <= this.punchLatchUntilMs;

    // 5. Hands Up (HANDS_UP)
    const isHandsUp =
      vis(lWrist) > 0.35 &&
      vis(rWrist) > 0.35 &&
      lWrist.y < lShoulder.y - 0.045 &&
      rWrist.y < rShoulder.y - 0.045;

    // 6. Run In Place (RUN_IN_PLACE) - rhythmic bounce or visible knee alternation
    const kneeDiff =
      vis(lKnee) > 0.42 && vis(rKnee) > 0.42 ? Math.abs(lKnee.y - rKnee.y) : 0;
    this.runWindow.push({ t: nowMs, shoulderY, kneeDiff });
    while (this.runWindow.length > 0 && nowMs - this.runWindow[0].t > 650) {
      this.runWindow.shift();
    }

    let minShoulder = shoulderY;
    let maxShoulder = shoulderY;
    let maxKneeDiff = 0;
    let dirChanges = 0;
    let prevDir = 0;
    for (let i = 0; i < this.runWindow.length; i++) {
      const sample = this.runWindow[i];
      if (sample.shoulderY < minShoulder) minShoulder = sample.shoulderY;
      if (sample.shoulderY > maxShoulder) maxShoulder = sample.shoulderY;
      if (sample.kneeDiff > maxKneeDiff) maxKneeDiff = sample.kneeDiff;
      if (i > 0) {
        const diff = sample.shoulderY - this.runWindow[i - 1].shoulderY;
        const dir = diff > 0.0025 ? 1 : diff < -0.0025 ? -1 : 0;
        if (dir !== 0 && prevDir !== 0 && dir !== prevDir) {
          dirChanges += 1;
        }
        if (dir !== 0) prevDir = dir;
      }
    }
    const shoulderAmp = maxShoulder - minShoulder;
    const runMinAmp = clamp(ref.shoulderWidth * 0.11, 0.02, 0.04);
    const isRunningInPlace =
      !isJumping &&
      !isDucking &&
      ((shoulderAmp >= runMinAmp && shoulderAmp <= 0.11 && dirChanges >= 2) ||
        maxKneeDiff > 0.055);

    // 7. Freeze (FREEZE) - >= 420ms continuous still
    if (avgEnergy < 0.022 && !isJumping && !isDucking && !isPunching) {
      if (this.freezeStartMs === null) {
        this.freezeStartMs = nowMs;
      }
    } else {
      this.freezeStartMs = null;
    }
    const isFrozen =
      this.freezeStartMs !== null && nowMs - this.freezeStartMs >= 420;

    // Gentle baseline adaptation whenever player stands calm upright vertically (prevents slow drift locks!)
    const isReanchoring = nowMs <= this.reanchorUntilMs;
    const calmVertical =
      this.jumpPhase === 'GROUNDED' &&
      !isJumping &&
      !isDucking &&
      uprightHeadAboveShoulders &&
      Math.abs(upwardVel) < 0.06 &&
      Math.abs(shoulderUpVel) < 0.06 &&
      (avgEnergy < 0.02 || isReanchoring);

    if (calmVertical) {
      const adaptAlpha = isReanchoring
        ? 0.22
        : Math.abs(coreDrop) >= duckEnterThreshold * 0.45 ||
            Math.abs(coreLift) >= jumpLiftThreshold * 0.55
          ? 0.055
          : 0.018;
      ref.noseY = lerp(ref.noseY, noseY, adaptAlpha);
      ref.shoulderY = lerp(ref.shoulderY, shoulderY, adaptAlpha);
      ref.coreY = lerp(ref.coreY, coreY, adaptAlpha);
      ref.hipY = lerp(ref.hipY, hipY, adaptAlpha * 0.85);
      ref.shoulderWidth = lerp(ref.shoulderWidth, shoulderWidth, adaptAlpha * 0.7);
      ref.torsoHeight = lerp(ref.torsoHeight, torsoHeight, adaptAlpha * 0.7);
      ref.scale = clamp(ref.shoulderWidth * 1.45, 0.14, 0.45);
      if (lane === 'CENTER' && avgEnergy < 0.016) {
        ref.centerX = lerp(ref.centerX, centerX, 0.012);
      }
    }

    // Update previous frame state
    this.prevTimestampMs = nowMs;
    this.prevNose = { x: rawNoseX, y: noseY };
    this.prevLWrist = { x: lWrist.x, y: lWrist.y };
    this.prevRWrist = { x: rWrist.x, y: rWrist.y };

    const activeActions: MotionAction[] = [];
    if (isJumping) activeActions.push('JUMP');
    if (isDucking) activeActions.push('DUCK');
    if (isPunching) activeActions.push('PUNCH');
    if (isHandsUp) activeActions.push('HANDS_UP');
    if (lane === 'MOVE_LEFT') activeActions.push('MOVE_LEFT');
    if (lane === 'MOVE_RIGHT') activeActions.push('MOVE_RIGHT');
    if (isRunningInPlace) activeActions.push('RUN_IN_PLACE');
    if (isFrozen) activeActions.push('FREEZE');

    let primaryAction: MotionAction | 'IDLE' = 'IDLE';
    if (isJumping) primaryAction = 'JUMP';
    else if (isDucking) primaryAction = 'DUCK';
    else if (isPunching) primaryAction = 'PUNCH';
    else if (isHandsUp) primaryAction = 'HANDS_UP';
    else if (lane === 'MOVE_LEFT') primaryAction = 'MOVE_LEFT';
    else if (lane === 'MOVE_RIGHT') primaryAction = 'MOVE_RIGHT';
    else if (isRunningInPlace) primaryAction = 'RUN_IN_PLACE';
    else if (isFrozen) primaryAction = 'FREEZE';

    return {
      ts: nowMs,
      calibrated: true,
      calibrationProgress: 1,
      calibrationStatus: 'READY',
      lane,
      activeActions,
      primaryAction,
      jumpSeq: this.jumpCount,
      energy: Math.round(avgEnergy * 1000) / 1000,
      skeleton,
    };
  }
}
