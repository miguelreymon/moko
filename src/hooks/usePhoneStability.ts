import { useCallback, useEffect, useRef, useState } from 'react';

export type MotionSensorStatus =
  | 'checking'
  | 'active'
  | 'needs-permission'
  | 'unsupported';

export interface PhoneStabilityState {
  /** True only when cameraReady, sensor active, and phone stayed still >= holdMs */
  isFixedAndPrepared: boolean;
  /** True when the phone is currently physically still (even before holdMs finishes) */
  isCurrentlyStill: boolean;
  /** Progress 0..1 toward completing the stillness hold duration */
  stabilityProgress: number;
  /** Remaining whole seconds until hand pointer unlocks */
  secondsRemaining: number;
  sensorStatus: MotionSensorStatus;
  /** True if user movement or screen touch happened in the last moment */
  movingNow: boolean;
  requestSensorPermission: () => Promise<boolean>;
}

interface UsePhoneStabilityOptions {
  enabled: boolean;
  cameraReady: boolean;
  holdMs?: number;
  onStabilityChange?: (fixedAndPrepared: boolean) => void;
}

const ROTATION_THRESHOLD_DEG_PER_SEC = 18.0;
const LINEAR_ACCEL_THRESHOLD = 2.0;
const GRAVITY_DELTA_THRESHOLD = 1.6;
const ORIENTATION_DELTA_DEG = 8.0;
const TOUCH_COOLDOWN_MS = 1300;

function angleDeltaDeg(a: number, b: number): number {
  let diff = Math.abs(a - b) % 360;
  if (diff > 180) diff = 360 - diff;
  return diff;
}

export function canRequestDeviceMotionPermission(): boolean {
  if (typeof window === 'undefined') return false;
  const dm = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
    .DeviceMotionEvent;
  return typeof dm?.requestPermission === 'function';
}

export async function requestDeviceMotionAccess(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  let granted = true;
  try {
    const dm = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } })
      .DeviceMotionEvent;
    if (typeof dm?.requestPermission === 'function') {
      const res = await dm.requestPermission();
      granted = res === 'granted';
    }
    const doEvt = (window as unknown as {
      DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
    }).DeviceOrientationEvent;
    if (typeof doEvt?.requestPermission === 'function') {
      await doEvt.requestPermission().catch(() => 'denied');
    }
  } catch {
    granted = false;
  }
  return granted;
}

export function usePhoneStability({
  enabled,
  cameraReady,
  holdMs = 500,
  onStabilityChange,
}: UsePhoneStabilityOptions): PhoneStabilityState {
  const [sensorStatus, setSensorStatus] = useState<MotionSensorStatus>(() =>
    canRequestDeviceMotionPermission() ? 'needs-permission' : 'checking',
  );
  const [isFixedAndPrepared, setIsFixedAndPrepared] = useState(false);
  const [isCurrentlyStill, setIsCurrentlyStill] = useState(false);
  const [movingNow, setMovingNow] = useState(true);
  const [stabilityProgress, setStabilityProgress] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(Math.ceil(holdMs / 1000));

  const onChangeRef = useRef(onStabilityChange);
  onChangeRef.current = onStabilityChange;

  const cameraReadyRef = useRef(cameraReady);
  cameraReadyRef.current = cameraReady;

  const holdMsRef = useRef(holdMs);
  holdMsRef.current = holdMs;

  const sensorHeardRef = useRef(false);
  const lastMovementMsRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() : 0,
  );
  const lastTouchMsRef = useRef<number>(0);
  const smoothGravityRef = useRef<number | null>(null);
  const prevGravityVecRef = useRef<{ x: number; y: number; z: number } | null>(null);
  const anchorOrientRef = useRef<{ alpha: number; beta: number; gamma: number } | null>(null);
  const fixedRef = useRef(false);

  const markMovement = useCallback((now: number) => {
    lastMovementMsRef.current = now;
    if (fixedRef.current) {
      fixedRef.current = false;
      setIsFixedAndPrepared(false);
      onChangeRef.current?.(false);
    }
  }, []);

  const requestSensorPermission = useCallback(async () => {
    const ok = await requestDeviceMotionAccess();
    if (ok) {
      sensorHeardRef.current = false;
      setSensorStatus('checking');
      lastMovementMsRef.current = performance.now();
    } else {
      setSensorStatus('needs-permission');
    }
    return ok;
  }, []);

  useEffect(() => {
    if (!enabled) {
      fixedRef.current = false;
      setIsFixedAndPrepared(false);
      return;
    }

    const startNow = performance.now();
    lastMovementMsRef.current = startNow;
    sensorHeardRef.current = false;
    smoothGravityRef.current = null;
    prevGravityVecRef.current = null;
    anchorOrientRef.current = null;

    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      setSensorStatus('unsupported');
      return;
    }

    const onDeviceMotion = (e: DeviceMotionEvent) => {
      const now = performance.now();
      if (!sensorHeardRef.current) {
        sensorHeardRef.current = true;
        setSensorStatus('active');
        lastMovementMsRef.current = now;
      }

      let moved = false;

      // 1. Check gyroscope rotation rate (fastest, cleanest indicator of holding in hand)
      const rot = e.rotationRate;
      if (rot) {
        const maxRot = Math.max(
          Math.abs(rot.alpha ?? 0),
          Math.abs(rot.beta ?? 0),
          Math.abs(rot.gamma ?? 0),
        );
        if (maxRot > ROTATION_THRESHOLD_DEG_PER_SEC) {
          moved = true;
        }
      }

      // 2. Check pure linear acceleration when hardware supplies it
      const acc = e.acceleration;
      if (
        acc &&
        (acc.x !== null || acc.y !== null || acc.z !== null)
      ) {
        const mag = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0);
        if (mag > LINEAR_ACCEL_THRESHOLD) {
          moved = true;
        }
      } else if (e.accelerationIncludingGravity) {
        // 3. Fallback: delta on accelerationIncludingGravity
        const g = e.accelerationIncludingGravity;
        const gx = g.x ?? 0;
        const gy = g.y ?? 0;
        const gz = g.z ?? 0;
        const mag = Math.hypot(gx, gy, gz);
        if (smoothGravityRef.current === null) {
          smoothGravityRef.current = mag;
        } else {
          if (Math.abs(mag - smoothGravityRef.current) > GRAVITY_DELTA_THRESHOLD) {
            moved = true;
          }
          smoothGravityRef.current = smoothGravityRef.current * 0.88 + mag * 0.12;
        }
        const prev = prevGravityVecRef.current;
        if (prev) {
          const vecDelta = Math.hypot(gx - prev.x, gy - prev.y, gz - prev.z);
          if (vecDelta > 0.62) {
            moved = true;
          }
        }
        prevGravityVecRef.current = { x: gx, y: gy, z: gz };
      }

      if (moved) {
        markMovement(now);
      }
    };

    const onDeviceOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha === null && e.beta === null && e.gamma === null) return;
      const now = performance.now();
      if (!sensorHeardRef.current) {
        sensorHeardRef.current = true;
        setSensorStatus('active');
        lastMovementMsRef.current = now;
      }

      const alpha = e.alpha ?? 0;
      const beta = e.beta ?? 0;
      const gamma = e.gamma ?? 0;
      const anchor = anchorOrientRef.current;
      if (!anchor) {
        anchorOrientRef.current = { alpha, beta, gamma };
        return;
      }

      const totalDrift =
        angleDeltaDeg(alpha, anchor.alpha) +
        angleDeltaDeg(beta, anchor.beta) +
        angleDeltaDeg(gamma, anchor.gamma);

      if (totalDrift > ORIENTATION_DELTA_DEG) {
        anchorOrientRef.current = { alpha, beta, gamma };
        markMovement(now);
      } else {
        // Slowly settle baseline when stationary
        anchorOrientRef.current = {
          alpha: anchor.alpha + (alpha - anchor.alpha) * 0.04,
          beta: anchor.beta + (beta - anchor.beta) * 0.04,
          gamma: anchor.gamma + (gamma - anchor.gamma) * 0.04,
        };
      }
    };

    const onUserTouch = () => {
      const now = performance.now();
      lastTouchMsRef.current = now;
      markMovement(now);
    };

    window.addEventListener('devicemotion', onDeviceMotion);
    window.addEventListener('deviceorientation', onDeviceOrientation);
    window.addEventListener('pointerdown', onUserTouch, { passive: true });
    window.addEventListener('touchstart', onUserTouch, { passive: true });

    // Timeout check: if no sensor events arrived after 1.6s, mark needs-permission or unsupported
    const sensorCheckTimer = window.setTimeout(() => {
      if (!sensorHeardRef.current) {
        setSensorStatus(
          canRequestDeviceMotionPermission() ? 'needs-permission' : 'unsupported',
        );
      }
    }, 1600);

    const intervalId = window.setInterval(() => {
      const now = performance.now();
      const targetHold = holdMsRef.current;
      const recentTouch = now - lastTouchMsRef.current < TOUCH_COOLDOWN_MS;
      const sinceMotion = now - lastMovementMsRef.current;
      const stillNow = sinceMotion >= 350 && !recentTouch;
      const isMovingNow = sinceMotion < 500 || recentTouch;

      setIsCurrentlyStill(stillNow);
      setMovingNow(isMovingNow);

      if (!cameraReadyRef.current || recentTouch) {
        setStabilityProgress(0);
        setSecondsRemaining(Math.ceil(targetHold / 1000));
        if (fixedRef.current) {
          fixedRef.current = false;
          setIsFixedAndPrepared(false);
          onChangeRef.current?.(false);
        }
        return;
      }

      const elapsed = sensorHeardRef.current
        ? Math.max(0, now - lastMovementMsRef.current)
        : Math.max(targetHold, now - lastTouchMsRef.current);
      const frac = Math.min(1, elapsed / targetHold);
      const remSec = Math.max(0, Math.ceil((targetHold - elapsed) / 1000));
      setStabilityProgress(frac);
      setSecondsRemaining(remSec);

      const nextFixed = elapsed >= targetHold;
      if (nextFixed !== fixedRef.current) {
        fixedRef.current = nextFixed;
        setIsFixedAndPrepared(nextFixed);
        onChangeRef.current?.(nextFixed);
      }
    }, 120);

    return () => {
      window.clearTimeout(sensorCheckTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('devicemotion', onDeviceMotion);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      window.removeEventListener('pointerdown', onUserTouch);
      window.removeEventListener('touchstart', onUserTouch);
    };
  }, [enabled, markMovement]);

  return {
    isFixedAndPrepared,
    isCurrentlyStill,
    stabilityProgress,
    secondsRemaining,
    sensorStatus,
    movingNow,
    requestSensorPermission,
  };
}
