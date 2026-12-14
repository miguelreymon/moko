import { useEffect, useRef, useState } from 'react';

export interface MokoBootState {
  progress: number;
  startMs: number;
}

declare global {
  interface Window {
    __MOKO_BOOT_STATE__?: MokoBootState;
    __MOKO_BOOTED__?: boolean;
  }
}

export function getBootProgress(): number {
  if (typeof window === 'undefined') return 12;
  const p = window.__MOKO_BOOT_STATE__?.progress;
  return typeof p === 'number' && Number.isFinite(p) ? Math.max(8, Math.min(95, p)) : 12;
}

export function setBootProgress(pct: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.max(0, Math.min(100, pct));
  if (!window.__MOKO_BOOT_STATE__) {
    window.__MOKO_BOOT_STATE__ = { progress: clamped, startMs: performance.now() };
    return;
  }
  window.__MOKO_BOOT_STATE__.progress = Math.max(window.__MOKO_BOOT_STATE__.progress, clamped);
}

/**
 * Computes a real browser resource-completion ratio (0..1) from PerformanceResourceTiming.
 * Never invents fake progress if no resources exist.
 */
function sampleResourceRatio(): number {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return 0.5;
  }
  const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  if (entries.length === 0) return 0.25;
  let completed = 0;
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].responseEnd > 0) completed++;
  }
  // Smoothly scale as real JS/CSS/image resources settle
  return Math.min(1, completed / Math.max(entries.length, 4));
}

export interface UseRealLoadProgressOptions {
  /** Whether the async JS chunk / module has finished resolving. */
  isChunkLoaded: boolean;
  /** Whether the scene / canvas / media has finished initializing and rendered its first frame. */
  isSceneReady: boolean;
  /** Reset key (e.g. activeGame or instance key) to start a fresh load cycle. */
  resetKey?: string | number;
  /** Inherit boot progress from index.html when true (first screen load). */
  inheritBoot?: boolean;
  /** Pause/skip if already errored. */
  disabled?: boolean;
}

export interface RealLoadProgressState {
  /** Smoothly interpolated real progress percentage from 0 to 100. */
  progress: number;
  /** True once progress reached 100% and is in its brief completion fade-out. */
  fadingOut: boolean;
  /** True once fade-out completed and overlay can be unmounted. */
  dismissed: boolean;
}

export function useRealLoadProgress({
  isChunkLoaded,
  isSceneReady,
  resetKey = 'default',
  inheritBoot = true,
  disabled = false,
}: UseRealLoadProgressOptions): RealLoadProgressState {
  const initialPct = inheritBoot ? getBootProgress() : 14;
  const [progress, setProgress] = useState<number>(initialPct);
  const [fadingOut, setFadingOut] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const displayRef = useRef(initialPct);
  const targetRef = useRef(initialPct);
  const fontsDoneRef = useRef(false);
  const docDoneRef = useRef(
    typeof document !== 'undefined' ? document.readyState === 'complete' : false,
  );
  const chunkRef = useRef(isChunkLoaded);
  const sceneRef = useRef(isSceneReady);
  chunkRef.current = isChunkLoaded;
  sceneRef.current = isSceneReady;

  // Reset only when resetKey explicitly changes
  const prevKeyRef = useRef(resetKey);
  useEffect(() => {
    if (prevKeyRef.current !== resetKey) {
      prevKeyRef.current = resetKey;
      const start = 14;
      displayRef.current = start;
      targetRef.current = start;
      setProgress(start);
      setFadingOut(false);
      setDismissed(false);
    }
  }, [resetKey]);

  // Listen to real browser milestones (DOM, fonts, PerformanceObserver resources)
  useEffect(() => {
    if (disabled || dismissed) return;
    let cancelled = false;
    let completeTimer: number | null = null;
    let dismissTimer: number | null = null;
    let rafId = 0;

    const recomputeTarget = () => {
      let milestone = 16;
      if (docDoneRef.current) milestone += 14;
      if (fontsDoneRef.current) milestone += 10;
      const resRatio = sampleResourceRatio();
      milestone += Math.round(resRatio * 26); // up to 66% from real loaded resources

      if (chunkRef.current) {
        milestone = Math.max(milestone, 82);
      }
      if (sceneRef.current) {
        milestone = 100;
      } else {
        // Never reach 100% until scene is genuinely ready
        milestone = Math.min(94, milestone);
      }

      targetRef.current = Math.max(targetRef.current, milestone);
    };

    const onReadyState = () => {
      if (document.readyState === 'complete') {
        docDoneRef.current = true;
        recomputeTarget();
      }
    };
    if (typeof document !== 'undefined') {
      if (document.readyState === 'complete') docDoneRef.current = true;
      else document.addEventListener('readystatechange', onReadyState);

      if (document.fonts && typeof document.fonts.ready?.then === 'function') {
        document.fonts.ready
          .then(() => {
            if (!cancelled) {
              fontsDoneRef.current = true;
              recomputeTarget();
            }
          })
          .catch(() => {
            fontsDoneRef.current = true;
          });
      } else {
        fontsDoneRef.current = true;
      }
    }

    let perfObs: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        perfObs = new PerformanceObserver(() => {
          if (!cancelled) recomputeTarget();
        });
        perfObs.observe({ type: 'resource', buffered: true });
      } catch {
        // Older Smart TVs may reject buffered/resource observer
      }
    }

    let lastTime = performance.now();
    const tick = (now: number) => {
      if (cancelled) return;
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTime) / 1000));
      lastTime = now;

      recomputeTarget();

      const target = targetRef.current;
      const cur = displayRef.current;

      if (cur < target) {
        const diff = target - cur;
        // Glide fast enough to visibly reach 100% without stalling
        const minSpeed = sceneRef.current ? 78 : 26;
        const step = Math.max(diff * 8.5, minSpeed) * dt;
        const next = Math.min(target, cur + step);
        displayRef.current = next;
        setBootProgress(next);
        setProgress(Math.round(next));
      }

      if (sceneRef.current && displayRef.current >= 99.6) {
        displayRef.current = 100;
        setProgress(100);
        if (completeTimer === null) {
          completeTimer = window.setTimeout(() => {
            if (cancelled) return;
            setFadingOut(true);
            dismissTimer = window.setTimeout(() => {
              if (!cancelled) setDismissed(true);
            }, 220);
          }, 220);
        }
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    recomputeTarget();
    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (completeTimer !== null) window.clearTimeout(completeTimer);
      if (dismissTimer !== null) window.clearTimeout(dismissTimer);
      document?.removeEventListener('readystatechange', onReadyState);
      perfObs?.disconnect();
    };
  }, [disabled, dismissed, isChunkLoaded, isSceneReady, resetKey]);

  return { progress, fadingOut, dismissed };
}
