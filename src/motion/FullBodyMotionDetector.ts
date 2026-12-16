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
  hipY: number;
  shoulderWidth: number;
  torsoHeight: number;
  scale: number;
}

interface FrameSample {
  centerX: number;
  noseY: number;
  shoulderY: number;
  hipY: number;
  shoulderWidth: number;
  torsoHeight: number;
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

const CALIBRATION_TARGET_FRAMES = 12;
const SKELETON_INDICES = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26] as const;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function vis(lm?: NormalizedLandmark): number {
  return lm?.visibility ?? 0;
}

export class FullBodyMotionDetector {
  private calibrationSamples: FrameSample[] = [];
  private baseline: BodyMotionBaseline | null = null;

  private prevTimestampMs: number | null = null;
  private prevShoulderY: number | null = null;
  private prevNose: { x: number; y: number } | null = null;
  private prevLWrist: { x: number; y: number } | null = null;
  private prevRWrist: { x: number; y: number } | null = null;

  private jumpLatchUntilMs = 0;
  private lastJumpTriggerMs = 0;
  private jumpCount = 0;
  private duckLatchUntilMs = 0;
  private punchLatchUntilMs = 0;
  private freezeStartMs: number | null = null;

  private runWindow: RunSample[] = [];
  private energyWindow: EnergySample[] = [];

  public resetCalibration(): void {
    this.calibrationSamples = [];
    this.baseline = null;
    this.prevTimestampMs = null;
    this.prevShoulderY = null;
    this.prevNose = null;
    this.prevLWrist = null;
    this.prevRWrist = null;
    this.jumpLatchUntilMs = 0;
    this.lastJumpTriggerMs = 0;
    this.jumpCount = 0;
    this.duckLatchUntilMs = 0;
    this.punchLatchUntilMs = 0;
    this.freezeStartMs = null;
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
        energy: 0,
      };
    }

    const nose = landmarks[0];
    const lShoulder = landmarks[11];
    const rShoulder = landmarks[12];
    const lWrist = landmarks[15];
    const rWrist = landmarks[16];
    const lHip = landmarks[23];
    const rHip = landmarks[24];
    const lKnee = landmarks[25];
    const rKnee = landmarks[26];

    const skeleton: MiniSkeletonPoint[] = SKELETON_INDICES.map((idx) => {
      const lm = landmarks[idx];
      return {
        x: Math.round(lm.x * 10000) / 10000,
        y: Math.round(lm.y * 10000) / 10000,
        v: Math.round((lm.visibility ?? 0) * 100) / 100,
      };
    });

    const coreVisible =
      vis(lShoulder) >= 0.28 && vis(rShoulder) >= 0.28 && vis(nose) >= 0.28;

    const shoulderCenterX = (lShoulder.x + rShoulder.x) / 2;
    const hipsVisible = vis(lHip) >= 0.25 && vis(rHip) >= 0.25;
    const centerX = hipsVisible
      ? (shoulderCenterX + (lHip.x + rHip.x) / 2) / 2
      : shoulderCenterX;
    const shoulderY = (lShoulder.y + rShoulder.y) / 2;
    const shoulderWidth = Math.max(Math.abs(lShoulder.x - rShoulder.x), 0.10);
    const hipY = hipsVisible
      ? (lHip.y + rHip.y) / 2
      : shoulderY + shoulderWidth * 1.35;
    const torsoHeight = Math.max(hipY - shoulderY, shoulderWidth * 1.1);

    // A) Real vertical upright posture calibration
    if (!this.baseline) {
      let calStatus: CalibrationStatus = 'SEARCHING';

      if (coreVisible) {
        const uprightHeadAboveShoulders = shoulderY > nose.y + 0.02;
        const shouldersLevel =
          Math.abs(lShoulder.y - rShoulder.y) < Math.max(0.14, shoulderWidth * 0.72);
        const insideFrame = centerX >= 0.05 && centerX <= 0.95;

        if (!uprightHeadAboveShoulders || !shouldersLevel || !insideFrame) {
          calStatus = 'NOT_VERTICAL';
          // Decay partial samples if child is crooked or stepping out of frame
          if (this.calibrationSamples.length > 0) {
            this.calibrationSamples.pop();
          }
        } else {
          const prev = this.calibrationSamples[this.calibrationSamples.length - 1];
          const isSteady =
            !prev ||
            (Math.abs(shoulderY - prev.shoulderY) < 0.045 &&
              Math.abs(centerX - prev.centerX) < 0.055);

          if (!isSteady) {
            calStatus = 'HOLD_STILL';
            // Keep latest steady anchor so kid doesn't lose everything on tiny fidget
            this.calibrationSamples = this.calibrationSamples.slice(-4);
          } else {
            calStatus = 'HOLD_STILL';
            this.calibrationSamples.push({
              centerX,
              noseY: nose.y,
              shoulderY,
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
            hipY: acc.hipY + s.hipY / count,
            shoulderWidth: acc.shoulderWidth + s.shoulderWidth / count,
            torsoHeight: acc.torsoHeight + s.torsoHeight / count,
          }),
          {
            centerX: 0,
            noseY: 0,
            shoulderY: 0,
            hipY: 0,
            shoulderWidth: 0,
            torsoHeight: 0,
          },
        );

        this.baseline = {
          ...avg,
          scale: clamp(Math.max(avg.torsoHeight, avg.shoulderWidth * 1.2), 0.12, 0.45),
        };
        this.prevTimestampMs = nowMs;
        this.prevShoulderY = shoulderY;
        this.prevNose = { x: nose.x, y: nose.y };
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
        energy: 0,
        skeleton,
      };
    }

    const ref = this.baseline;
    const dtSec = this.prevTimestampMs
      ? clamp((nowMs - this.prevTimestampMs) / 1000, 0.008, 0.25)
      : 0.033;

    // 1. Lateral lane (MOVE_LEFT, CENTER, MOVE_RIGHT)
    const deltaX = centerX - ref.centerX;
    const laneThreshold = clamp(ref.shoulderWidth * 0.42, 0.06, 0.135);
    let lane: LanePosition = 'CENTER';
    if (deltaX < -laneThreshold) lane = 'MOVE_LEFT';
    else if (deltaX > laneThreshold) lane = 'MOVE_RIGHT';

    // 2. Jump (JUMP) with responsive event counter (jumpSeq) + 220ms latch
    const upwardVelocity =
      this.prevShoulderY !== null ? (this.prevShoulderY - shoulderY) / dtSec : 0;
    const jumpLiftThreshold = clamp(ref.scale * 0.1, 0.02, 0.07);
    const shoulderLift = ref.shoulderY - shoulderY;
    const noseLift = ref.noseY - nose.y;

    const jumpTrigger =
      (shoulderLift > jumpLiftThreshold ||
        (vis(nose) > 0.35 && noseLift > jumpLiftThreshold * 1.02)) &&
      (upwardVelocity > 0.088 || shoulderLift > jumpLiftThreshold * 1.15);

    // Release latch quickly once child lands back down so consecutive hops count every time
    if (
      nowMs - this.lastJumpTriggerMs > 120 &&
      shoulderLift < jumpLiftThreshold * 0.48 &&
      noseLift < jumpLiftThreshold * 0.5
    ) {
      this.jumpLatchUntilMs = 0;
    }

    if (jumpTrigger) {
      if (nowMs > this.jumpLatchUntilMs && nowMs - this.lastJumpTriggerMs >= 200) {
        this.jumpCount += 1;
        this.lastJumpTriggerMs = nowMs;
      }
      this.jumpLatchUntilMs = nowMs + 220;
    }
    const isJumping = nowMs <= this.jumpLatchUntilMs;

    // 3. Duck / Squat (DUCK) with 280ms latch
    const duckDropThreshold = clamp(ref.scale * 0.22, 0.050, 0.14);
    const shoulderDrop = shoulderY - ref.shoulderY;
    const noseDrop = nose.y - ref.noseY;
    const isDuckPose =
      shoulderDrop > duckDropThreshold &&
      (vis(nose) < 0.3 || noseDrop > duckDropThreshold * 0.85);

    if (isDuckPose) {
      this.duckLatchUntilMs = nowMs + 280;
    }
    const isDucking = !isJumping && (isDuckPose || nowMs <= this.duckLatchUntilMs);

    // 4. Punch (PUNCH) with 420ms latch
    let lWristSpeed = 0;
    let rWristSpeed = 0;

    if (this.prevLWrist) {
      lWristSpeed = Math.hypot(lWrist.x - this.prevLWrist.x, lWrist.y - this.prevLWrist.y) / dtSec;
    }
    if (this.prevRWrist) {
      rWristSpeed = Math.hypot(rWrist.x - this.prevRWrist.x, rWrist.y - this.prevRWrist.y) / dtSec;
    }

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
      lWrist.y < lShoulder.y - 0.04 &&
      rWrist.y < rShoulder.y - 0.04;

    // 6. Run In Place (RUN_IN_PLACE) - 650ms sliding window
    const kneeDiff =
      vis(lKnee) > 0.25 && vis(rKnee) > 0.25 ? Math.abs(lKnee.y - rKnee.y) : 0;
    this.runWindow.push({ t: nowMs, shoulderY, kneeDiff });
    while (this.runWindow.length > 0 && nowMs - this.runWindow[0].t > 650) {
      this.runWindow.shift();
    }

    let minShoulder = shoulderY;
    let maxShoulder = shoulderY;
    let maxKneeDiff = 0;
    for (const sample of this.runWindow) {
      if (sample.shoulderY < minShoulder) minShoulder = sample.shoulderY;
      if (sample.shoulderY > maxShoulder) maxShoulder = sample.shoulderY;
      if (sample.kneeDiff > maxKneeDiff) maxKneeDiff = sample.kneeDiff;
    }
    const shoulderAmp = maxShoulder - minShoulder;
    const isRunningInPlace =
      !isDucking &&
      ((shoulderAmp >= 0.018 && shoulderAmp <= 0.11) || maxKneeDiff > 0.045);

    // 7. Freeze (FREEZE) - 500ms energy window, >= 420ms continuous still
    const noseDelta = this.prevNose
      ? Math.abs(nose.x - this.prevNose.x) + Math.abs(nose.y - this.prevNose.y)
      : 0;
    const shoulderDelta =
      this.prevShoulderY !== null ? Math.abs(shoulderY - this.prevShoulderY) : 0;
    const frameEnergy =
      noseDelta + shoulderDelta + (lWristSpeed + rWristSpeed) * dtSec * 0.25;

    this.energyWindow.push({ t: nowMs, energy: frameEnergy });
    while (this.energyWindow.length > 0 && nowMs - this.energyWindow[0].t > 500) {
      this.energyWindow.shift();
    }
    const avgEnergy =
      this.energyWindow.reduce((sum, s) => sum + s.energy, 0) /
      Math.max(this.energyWindow.length, 1);

    if (avgEnergy < 0.022 && !isJumping && !isDucking && !isPunching) {
      if (this.freezeStartMs === null) {
        this.freezeStartMs = nowMs;
      }
    } else {
      this.freezeStartMs = null;
    }
    const isFrozen =
      this.freezeStartMs !== null && nowMs - this.freezeStartMs >= 420;

    // Slow baseline adaptation when child stands still in center
    if (
      coreVisible &&
      avgEnergy < 0.015 &&
      !isJumping &&
      !isDucking &&
      lane === 'CENTER'
    ) {
      ref.centerX = 0.992 * ref.centerX + 0.008 * centerX;
      ref.noseY = 0.992 * ref.noseY + 0.008 * nose.y;
      ref.shoulderY = 0.992 * ref.shoulderY + 0.008 * shoulderY;
      ref.hipY = 0.992 * ref.hipY + 0.008 * hipY;
      ref.shoulderWidth = 0.992 * ref.shoulderWidth + 0.008 * shoulderWidth;
      ref.torsoHeight = 0.992 * ref.torsoHeight + 0.008 * torsoHeight;
      ref.scale = clamp(Math.max(ref.torsoHeight, ref.shoulderWidth * 1.2), 0.12, 0.45);
    }

    // Update previous frame state
    this.prevTimestampMs = nowMs;
    this.prevShoulderY = shoulderY;
    this.prevNose = { x: nose.x, y: nose.y };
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

    // Priority order for primary visual indicator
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
