import { type RefObject, useEffect, useRef, useState } from 'react';
import { soundFx } from '../audio/soundEffects';
import type { MiniSkeletonPoint } from '../types/game';
import { liveTelemetryBus } from '../utils/telemetryBus';

export type HandCursorPhase = 'off' | 'waiting' | 'detecting' | 'active';

export const HAND_DWELL_RING_RADIUS = 38;
export const HAND_DWELL_RING_CIRCUMFERENCE = 2 * Math.PI * HAND_DWELL_RING_RADIUS;

const HAND_RAISE_DETECT_MS = 280;
const HAND_DROP_GRACE_MS = 1200;
const TELEMETRY_STALE_MS = 1500;
const DWELL_SETTLE_MS = 70;
const DWELL_CLICK_MS = 850;
const CLICK_COOLDOWN_MS = 900;

class LowPassFilter {
  private y = 0;
  private initialized = false;

  public reset(val = 0): void {
    this.y = val;
    this.initialized = false;
  }

  public filter(value: number, alpha: number): number {
    if (!this.initialized) {
      this.initialized = true;
      this.y = value;
      return value;
    }
    this.y = alpha * value + (1 - alpha) * this.y;
    return this.y;
  }

  public last(): number {
    return this.y;
  }
}

class OneEuroFilter1D {
  private xFilter = new LowPassFilter();
  private dxFilter = new LowPassFilter();
  private lastVal: number | null = null;

  constructor(
    private minCutoff = 1.35,
    private beta = 2.8,
    private dCutoff = 1.0,
  ) {}

  private static alpha(cutoffHz: number, dtSec: number): number {
    const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoffHz));
    return 1 / (1 + tau / Math.max(0.001, dtSec));
  }

  public reset(val: number): void {
    this.lastVal = val;
    this.xFilter.reset(val);
    this.xFilter.filter(val, 1);
    this.dxFilter.reset(0);
    this.dxFilter.filter(0, 1);
  }

  public filter(value: number, dtSec: number): number {
    if (this.lastVal === null) {
      this.reset(value);
      return value;
    }
    const safeDt = Math.max(0.004, Math.min(0.1, dtSec));
    const dVal = (value - this.xFilter.last()) / safeDt;
    const edVal = this.dxFilter.filter(dVal, OneEuroFilter1D.alpha(this.dCutoff, safeDt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edVal);
    this.lastVal = value;
    return this.xFilter.filter(value, OneEuroFilter1D.alpha(cutoff, safeDt));
  }
}

function clamp01(v: number): number {
  return Math.max(0.015, Math.min(0.985, v));
}

function clampRange(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

interface ParsedPoseHands {
  shCenterX: number;
  shCenterY: number;
  shWidth: number;
  noseY: number;
  leftHand: { x: number; y: number } | null;
  rightHand: { x: number; y: number } | null;
}

function parseSkeletonHands(pts: MiniSkeletonPoint[]): ParsedPoseHands {
  const nose = pts[0];
  let ls = pts[1];
  let rs = pts[2];
  let le = pts[3];
  let re = pts[4];
  let lwPt = pts[5];
  let rwPt = pts[6];

  // Keep mirrored left/right consistent
  if ((ls?.v ?? 0) >= 0.22 && (rs?.v ?? 0) >= 0.22 && ls.x > rs.x + 0.05) {
    [ls, rs] = [rs, ls];
    [le, re] = [re, le];
    [lwPt, rwPt] = [rwPt, lwPt];
  }

  const hasBothShoulders = Boolean((ls?.v ?? 0) >= 0.2 && (rs?.v ?? 0) >= 0.2);
  const shWidth = hasBothShoulders
    ? clampRange(Math.abs(rs.x - ls.x), 0.1, 0.42)
    : 0.2;
  const shCenterX = hasBothShoulders
    ? (ls.x + rs.x) * 0.5
    : (ls?.v ?? 0) >= 0.2
      ? ls.x + shWidth * 0.5
      : (rs?.v ?? 0) >= 0.2
        ? rs.x - shWidth * 0.5
        : (nose?.x ?? 0.5);
  const shCenterY = hasBothShoulders
    ? (ls.y + rs.y) * 0.5
    : (ls?.v ?? 0) >= 0.2
      ? ls.y
      : (rs?.v ?? 0) >= 0.2
        ? rs.y
        : (nose?.y ?? 0.35) + 0.14;
  const noseY = (nose?.v ?? 0) >= 0.2 ? nose.y : shCenterY - 0.14;

  const extractAimPoint = (
    wrist?: MiniSkeletonPoint,
    elbow?: MiniSkeletonPoint,
  ): { x: number; y: number } | null => {
    if (wrist && wrist.v >= 0.22) {
      if (elbow && elbow.v >= 0.26) {
        // Subtle extrapolation toward palm/fingers without exaggerating wrist jitter
        const dx = clampRange(wrist.x - elbow.x, -0.22, 0.22);
        const dy = clampRange(wrist.y - elbow.y, -0.22, 0.22);
        return {
          x: clamp01(wrist.x + dx * 0.14),
          y: clamp01(wrist.y + dy * 0.14),
        };
      }
      return { x: wrist.x, y: wrist.y };
    }
    if (elbow && elbow.v >= 0.32) {
      return { x: elbow.x, y: elbow.y };
    }
    return null;
  };

  return {
    shCenterX,
    shCenterY,
    shWidth,
    noseY,
    leftHand: extractAimPoint(lwPt, le),
    rightHand: extractAimPoint(rwPt, re),
  };
}

export interface UseHandMenuCursorOptions {
  disabled?: boolean;
  mobileConnected?: boolean;
  hoverIndexAttr?: string;
  onFocusIndex?: (idx: number) => void;
}

export interface UseHandMenuCursorResult {
  phase: HandCursorPhase;
  detectProgress: number;
  hovering: boolean;
  tapping: boolean;
  cursorElRef: RefObject<HTMLDivElement | null>;
  ringCircleRef: RefObject<SVGCircleElement | null>;
}

export function useHandMenuCursor({
  disabled = false,
  mobileConnected = false,
  hoverIndexAttr = 'data-moko-btn-idx',
  onFocusIndex,
}: UseHandMenuCursorOptions): UseHandMenuCursorResult {
  const [phase, setPhase] = useState<HandCursorPhase>('off');
  const [detectProgress, setDetectProgress] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [tapping, setTapping] = useState(false);

  const cursorElRef = useRef<HTMLDivElement | null>(null);
  const ringCircleRef = useRef<SVGCircleElement | null>(null);
  const latestSkelRef = useRef<{ pts: MiniSkeletonPoint[]; at: number; blocked: boolean } | null>(null);

  const onFocusIndexRef = useRef(onFocusIndex);
  onFocusIndexRef.current = onFocusIndex;
  const mobileConnectedRef = useRef(mobileConnected);
  mobileConnectedRef.current = mobileConnected;
  const hoverIndexAttrRef = useRef(hoverIndexAttr);
  hoverIndexAttrRef.current = hoverIndexAttr;

  useEffect(() => {
    if (disabled) {
      latestSkelRef.current = null;
      setPhase('off');
      setDetectProgress(0);
      setHovering(false);
      setTapping(false);
      return;
    }

    const pushSkel = (
      pkt: {
        playerSlot?: 1 | 2;
        skeleton?: MiniSkeletonPoint[];
        handPointerReady?: boolean;
      } | null,
    ) => {
      if (!pkt || pkt.playerSlot === 2) return;
      if (pkt.handPointerReady === false) {
        latestSkelRef.current = { pts: pkt.skeleton ?? [], at: performance.now(), blocked: true };
        return;
      }
      if (pkt.skeleton && pkt.skeleton.length >= 7) {
        latestSkelRef.current = { pts: pkt.skeleton, at: performance.now(), blocked: false };
      }
    };

    pushSkel(liveTelemetryBus.getLatest(1));
    const unsub = liveTelemetryBus.subscribeTelemetry(pushSkel);

    let rafId = 0;
    let lastRafMs = performance.now();
    let lastSampleAt = 0;

    const filterX = new OneEuroFilter1D(1.3, 2.8, 1.0);
    const filterY = new OneEuroFilter1D(1.3, 2.8, 1.0);
    let filteredTargetX = 0.5;
    let filteredTargetY = 0.5;
    let displayX = 0.5;
    let displayY = 0.5;

    let currentPhase: HandCursorPhase = 'off';
    let engagedSide: 'left' | 'right' = 'right';
    let raiseStartMs = 0;
    let lastRaisedOrEngagedMs = 0;
    let otherRaisedStartMs = 0;
    let lastDetectUiPushMs = 0;

    let lastClickMs = 0;
    let dwellStartMs = 0;
    let lastHoveredEl: HTMLElement | null = null;
    let wasHovering = false;
    let tapFlashUntil = 0;

    const setRingProgress = (frac: number) => {
      const circle = ringCircleRef.current;
      if (!circle) return;
      const clamped = Math.max(0, Math.min(1, frac));
      circle.style.strokeDashoffset = String(HAND_DWELL_RING_CIRCUMFERENCE * (1 - clamped));
    };

    const clearHover = () => {
      if (lastHoveredEl) {
        lastHoveredEl.removeAttribute('data-hand-hover');
        lastHoveredEl = null;
      }
      if (wasHovering) {
        wasHovering = false;
        setHovering(false);
      }
      dwellStartMs = 0;
      setRingProgress(0);
    };

    const updatePhase = (next: HandCursorPhase) => {
      if (next !== currentPhase) {
        currentPhase = next;
        setPhase(next);
        if (next !== 'detecting') {
          setDetectProgress(next === 'active' ? 1 : 0);
        }
        if (next !== 'active') {
          clearHover();
        }
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastRafMs) / 1000));
      lastRafMs = now;

      const sk = latestSkelRef.current;
      const hasTelemetry = Boolean(sk && !sk.blocked && now - sk.at < TELEMETRY_STALE_MS);

      if (!hasTelemetry) {
        raiseStartMs = 0;
        otherRaisedStartMs = 0;
        updatePhase(mobileConnectedRef.current ? 'waiting' : 'off');
      } else if (sk) {
        const parsed = parseSkeletonHands(sk.pts);
        const raiseThresholdY = Math.min(
          parsed.shCenterY + parsed.shWidth * 0.16,
          parsed.noseY + parsed.shWidth * 0.52,
        );
        const dropLimitY = parsed.shCenterY + parsed.shWidth * 1.45;

        const lRaised = Boolean(parsed.leftHand && parsed.leftHand.y <= raiseThresholdY);
        const rRaised = Boolean(parsed.rightHand && parsed.rightHand.y <= raiseThresholdY);

        if (currentPhase !== 'active') {
          if (lRaised || rRaised) {
            const candidateSide: 'left' | 'right' =
              lRaised && rRaised
                ? parsed.rightHand!.y <= parsed.leftHand!.y
                  ? 'right'
                  : 'left'
                : rRaised
                  ? 'right'
                  : 'left';

            if (currentPhase !== 'detecting') {
              raiseStartMs = now;
              engagedSide = candidateSide;
              updatePhase('detecting');
              setDetectProgress(0);
            } else {
              engagedSide = candidateSide;
              const frac = Math.min(1, (now - raiseStartMs) / HAND_RAISE_DETECT_MS);
              if (now - lastDetectUiPushMs >= 32 || frac >= 1) {
                lastDetectUiPushMs = now;
                setDetectProgress(frac);
              }

              if (frac >= 1) {
                lastRaisedOrEngagedMs = now;
                otherRaisedStartMs = 0;
                const activeHand =
                  engagedSide === 'right' ? parsed.rightHand : parsed.leftHand;
                if (activeHand) {
                  const sideSign = engagedSide === 'right' ? 1 : -1;
                  const neutralX = parsed.shCenterX + sideSign * parsed.shWidth * 0.34;
                  const neutralY = parsed.shCenterY - parsed.shWidth * 0.12;
                  const halfSpanX = clampRange(parsed.shWidth * 1.12, 0.14, 0.33);
                  const halfSpanY = clampRange(parsed.shWidth * 0.88, 0.12, 0.27);
                  const initX = clamp01(0.5 + (activeHand.x - neutralX) / (halfSpanX * 2));
                  const initY = clamp01(0.5 + (activeHand.y - neutralY) / (halfSpanY * 2));
                  filterX.reset(initX);
                  filterY.reset(initY);
                  filteredTargetX = initX;
                  filteredTargetY = initY;
                  displayX = initX;
                  displayY = initY;
                }
                soundFx.playUpcoming();
                updatePhase('active');
              }
            }
          } else {
            raiseStartMs = 0;
            updatePhase('waiting');
          }
        } else {
          // Active tracking state: lock onto engagedSide until lowered past waist
          let activeHand =
            engagedSide === 'right' ? parsed.rightHand : parsed.leftHand;
          const otherSide: 'left' | 'right' = engagedSide === 'right' ? 'left' : 'right';
          const otherHand = otherSide === 'right' ? parsed.rightHand : parsed.leftHand;

          const activeInPlayZone = Boolean(activeHand && activeHand.y <= dropLimitY);
          const otherHighRaised = Boolean(otherHand && otherHand.y <= raiseThresholdY);

          if (!activeInPlayZone && otherHighRaised) {
            if (otherRaisedStartMs === 0) {
              otherRaisedStartMs = now;
            } else if (now - otherRaisedStartMs >= 260) {
              engagedSide = otherSide;
              activeHand = otherHand;
              otherRaisedStartMs = 0;
              lastRaisedOrEngagedMs = now;
            }
          } else {
            otherRaisedStartMs = 0;
          }

          if (activeHand && activeHand.y <= dropLimitY) {
            lastRaisedOrEngagedMs = now;

            if (sk.at !== lastSampleAt) {
              const sampleDt =
                lastSampleAt > 0
                  ? clampRange((sk.at - lastSampleAt) / 1000, 0.012, 0.12)
                  : 0.033;
              lastSampleAt = sk.at;

              const sideSign = engagedSide === 'right' ? 1 : -1;
              const neutralX = parsed.shCenterX + sideSign * parsed.shWidth * 0.34;
              const neutralY = parsed.shCenterY - parsed.shWidth * 0.12;
              const halfSpanX = clampRange(parsed.shWidth * 1.12, 0.14, 0.33);
              const halfSpanY = clampRange(parsed.shWidth * 0.88, 0.12, 0.27);

              const rawX = clamp01(0.5 + (activeHand.x - neutralX) / (halfSpanX * 2));
              const rawY = clamp01(0.5 + (activeHand.y - neutralY) / (halfSpanY * 2));

              filteredTargetX = clamp01(filterX.filter(rawX, sampleDt));
              filteredTargetY = clamp01(filterY.filter(rawY, sampleDt));
            }

            // Soft magnetic stabilization when hovering a button so finger jitter stays inside target
            const followRate = lastHoveredEl ? 18 : 30;
            const interpAlpha = 1 - Math.exp(-followRate * dt);
            displayX += (filteredTargetX - displayX) * interpAlpha;
            displayY += (filteredTargetY - displayY) * interpAlpha;

            const px = displayX * window.innerWidth;
            const py = displayY * window.innerHeight;

            if (cursorElRef.current) {
              cursorElRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
            }

            const hitEl = document.elementFromPoint(px, py);
            const btnEl = hitEl?.closest('button, [role="button"]') as HTMLElement | null;
            const activeBtn =
              btnEl && !btnEl.hasAttribute('disabled') && btnEl.offsetParent !== null
                ? btnEl
                : null;

            if (activeBtn !== lastHoveredEl) {
              if (lastHoveredEl) {
                lastHoveredEl.removeAttribute('data-hand-hover');
              }
              lastHoveredEl = activeBtn;
              dwellStartMs = activeBtn ? now + DWELL_SETTLE_MS : 0;
              setRingProgress(0);

              if (activeBtn) {
                activeBtn.setAttribute('data-hand-hover', 'true');
                const idxAttr = activeBtn.getAttribute(hoverIndexAttrRef.current);
                if (idxAttr !== null) {
                  const parsedIdx = Number(idxAttr);
                  if (!Number.isNaN(parsedIdx)) {
                    onFocusIndexRef.current?.(parsedIdx);
                  }
                }
              }
            }

            const hoveringNow = Boolean(activeBtn);
            if (hoveringNow !== wasHovering) {
              wasHovering = hoveringNow;
              setHovering(hoveringNow);
              if (!hoveringNow) setRingProgress(0);
            }

            let dwellFrac = 0;
            if (activeBtn && dwellStartMs > 0) {
              dwellFrac = Math.max(0, Math.min(1, (now - dwellStartMs) / DWELL_CLICK_MS));
              setRingProgress(dwellFrac);
            }

            if (activeBtn && now - lastClickMs > CLICK_COOLDOWN_MS && dwellFrac >= 1) {
              lastClickMs = now;
              dwellStartMs = now + CLICK_COOLDOWN_MS;
              tapFlashUntil = now + 260;
              setTapping(true);
              setRingProgress(0);
              soundFx.playHit();
              activeBtn.click();
            }
          } else if (now - lastRaisedOrEngagedMs >= HAND_DROP_GRACE_MS) {
            updatePhase('waiting');
          }
        }
      }

      if (tapFlashUntil > 0 && now >= tapFlashUntil) {
        tapFlashUntil = 0;
        setTapping(false);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      unsub();
      if (lastHoveredEl) lastHoveredEl.removeAttribute('data-hand-hover');
    };
  }, [disabled]);

  return {
    phase,
    detectProgress,
    hovering,
    tapping,
    cursorElRef,
    ringCircleRef,
  };
}
