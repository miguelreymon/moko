import type { MiniSkeletonPoint } from '../types/game';

export interface StabilizedHandFrame {
  left: MiniSkeletonPoint | null;
  right: MiniSkeletonPoint | null;
  shCenterX: number;
  shCenterY: number;
}

const WRIST_MIN_VIS = 0.24;
const ELBOW_FALLBACK_MIN_VIS = 0.34;
const WRIST_HOLD_MS = 150;

export class StabilizedHandChannel {
  private lastLeftWrist: { pt: MiniSkeletonPoint; at: number } | null = null;
  private lastRightWrist: { pt: MiniSkeletonPoint; at: number } | null = null;
  private lockedDualSide: 'left' | 'right' = 'right';

  public reset(): void {
    this.lastLeftWrist = null;
    this.lastRightWrist = null;
    this.lockedDualSide = 'right';
  }

  public extractRaw(
    pts: MiniSkeletonPoint[] | undefined,
    nowMs: number,
  ): StabilizedHandFrame {
    if (!pts || pts.length < 7) {
      return { left: null, right: null, shCenterX: 0.5, shCenterY: 0.45 };
    }

    let ls = pts[1];
    let rs = pts[2];
    let le = pts[3];
    let re = pts[4];
    let lw = pts[5];
    let rw = pts[6];

    // Extra defensive left/right guard in case of cross-device/older telemetry
    if (
      (ls?.v ?? 0) >= 0.24 &&
      (rs?.v ?? 0) >= 0.24 &&
      ls.x > rs.x + 0.05
    ) {
      [ls, rs] = [rs, ls];
      [le, re] = [re, le];
      [lw, rw] = [rw, lw];
    }

    let left: MiniSkeletonPoint | null = null;
    if ((lw?.v ?? 0) >= WRIST_MIN_VIS) {
      this.lastLeftWrist = { pt: lw, at: nowMs };
      left = lw;
    } else if (
      this.lastLeftWrist &&
      nowMs - this.lastLeftWrist.at <= WRIST_HOLD_MS
    ) {
      left = this.lastLeftWrist.pt;
    } else if ((le?.v ?? 0) >= ELBOW_FALLBACK_MIN_VIS) {
      left = le;
    }

    let right: MiniSkeletonPoint | null = null;
    if ((rw?.v ?? 0) >= WRIST_MIN_VIS) {
      this.lastRightWrist = { pt: rw, at: nowMs };
      right = rw;
    } else if (
      this.lastRightWrist &&
      nowMs - this.lastRightWrist.at <= WRIST_HOLD_MS
    ) {
      right = this.lastRightWrist.pt;
    } else if ((re?.v ?? 0) >= ELBOW_FALLBACK_MIN_VIS) {
      right = re;
    }

    const hasShoulders = (ls?.v ?? 0) >= 0.2 && (rs?.v ?? 0) >= 0.2;
    const shCenterX = hasShoulders ? (ls.x + rs.x) * 0.5 : 0.5;
    const shCenterY = hasShoulders ? (ls.y + rs.y) * 0.5 : 0.45;

    return { left, right, shCenterX, shCenterY };
  }

  public pickDualHand<T extends { x?: number; y?: number; nx?: number; ny?: number }>(
    frame: StabilizedHandFrame,
    mappedLeft: T | null,
    mappedRight: T | null,
  ): T | null {
    if (!mappedLeft || !frame.left) {
      if (mappedRight) this.lockedDualSide = 'right';
      return mappedRight;
    }
    if (!mappedRight || !frame.right) {
      this.lockedDualSide = 'left';
      return mappedLeft;
    }

    // In raw normalized coordinates, smaller y = higher raised arm.
    // Sticky hysteresis prevents rapid alternation between left and right hand in 2P mode.
    const switchGap = 0.085;
    if (this.lockedDualSide === 'right') {
      if (frame.left.y + switchGap < frame.right.y) {
        this.lockedDualSide = 'left';
      }
    } else {
      if (frame.right.y + switchGap < frame.left.y) {
        this.lockedDualSide = 'right';
      }
    }

    return this.lockedDualSide === 'left' ? mappedLeft : mappedRight;
  }
}
