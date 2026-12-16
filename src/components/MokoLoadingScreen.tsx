import { useEffect, useRef, useState } from 'react';
import { useRealLoadProgress } from '../utils/loadingProgress';

interface MokoLoadingScreenProps {
  /** 'fullscreen' fills the whole viewport; 'contained' fits inside an existing box (e.g. aspect-video). */
  variant?: 'fullscreen' | 'contained';
  /** Real loading progress percentage (0..100). If omitted, tracks browser resource loading automatically. */
  progress?: number;
  /** Smoothly fade out after reaching 100%. */
  fadingOut?: boolean;
  /** Optional quiet single-line context shown neatly beneath the progress bar without touching the title. */
  subtitle?: string;
  /** Accessible label for screen readers. */
  ariaLabel?: string;
  className?: string;
}

const LOADING_ARTWORK_SRC = '/assets/cargando-moko.webp';
const LOADING_ARTWORK_FALLBACK_SRC = '/assets/aistudio/Cargando_la_aventura_de_Moko_025a99c8.png';
const ARTWORK_RATIO = 1672 / 941;

export function MokoLoadingScreen({
  variant = 'fullscreen',
  progress: controlledProgress,
  fadingOut = false,
  subtitle,
  ariaLabel = 'Cargando tu aventura',
  className = '',
}: MokoLoadingScreenProps) {
  const [artworkSrc, setArtworkSrc] = useState(LOADING_ARTWORK_SRC);
  const [imgFailed, setImgFailed] = useState(false);
  const outerRef = useRef<HTMLDivElement | null>(null);
  const [containedSize, setContainedSize] = useState<{ w: number; h: number } | null>(null);

  const autoState = useRealLoadProgress({
    isChunkLoaded: false,
    isSceneReady: false,
    inheritBoot: true,
    disabled: controlledProgress !== undefined,
  });

  const rawPct = controlledProgress !== undefined ? controlledProgress : autoState.progress;
  const pct = Math.max(0, Math.min(100, Math.round(rawPct)));

  useEffect(() => {
    if (variant !== 'contained') return;
    const el = outerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const w = Math.min(rect.width, rect.height * ARTWORK_RATIO);
      const h = w / ARTWORK_RATIO;
      setContainedSize({ w, h });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [variant]);

  const outerClass =
    variant === 'fullscreen'
      ? 'fixed inset-0 z-50 w-screen h-dvh min-h-screen moko-load-backdrop flex items-center justify-center overflow-hidden select-none transition-opacity duration-200'
      : 'relative w-full h-full min-h-[220px] moko-load-backdrop flex items-center justify-center overflow-hidden select-none transition-opacity duration-200';

  const stageClass =
    variant === 'fullscreen'
      ? 'relative moko-load-stage-fullscreen shrink-0 overflow-hidden'
      : 'relative shrink-0 overflow-hidden';

  const stageStyle =
    variant === 'contained'
      ? containedSize
        ? { width: `${containedSize.w}px`, height: `${containedSize.h}px` }
        : { width: '100%', aspectRatio: '1672 / 941' }
      : undefined;

  return (
    <div
      ref={outerRef}
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      className={`${outerClass} ${fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'} ${className}`}
    >
      {/* Soft edge fill so non-16:9 screens never show dark borders */}
      {!imgFailed && (
        <img
          src={artworkSrc}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          decoding="async"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-105 blur-md opacity-80"
        />
      )}

      {/* Aspect-locked stage so the animated bar sits seamlessly inside the artwork frame */}
      <div className={stageClass} style={stageStyle}>
        {!imgFailed ? (
          <img
            src={artworkSrc}
            alt="Cargando tu aventura con Moko"
            referrerPolicy="no-referrer"
            loading="eager"
            decoding="sync"
            onError={() => {
              if (artworkSrc !== LOADING_ARTWORK_FALLBACK_SRC) {
                setArtworkSrc(LOADING_ARTWORK_FALLBACK_SRC);
              } else {
                setImgFailed(true);
              }
            }}
            className="w-full h-full object-fill block pointer-events-none"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
            <h2 className="font-cartoon text-4xl sm:text-6xl font-bold text-white drop-shadow-[0_4px_0_rgba(12,74,110,0.45)]">
              MOKO
            </h2>
            <p className="mt-4 font-cartoon text-xl sm:text-2xl font-bold text-white drop-shadow">
              Cargando tu aventura...
            </p>
          </div>
        )}

        {/* Real progress fill aligned inside the white pill track (reaches 100% cleanly) */}
        <div
          className="moko-load-track"
          role="progressbar"
          aria-label={ariaLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div
            className="moko-load-fill"
            style={{ transform: `translate3d(${pct - 100}%, 0, 0)` }}
          >
            <div className="moko-load-stripes" />
            <div className="moko-load-gloss" />
          </div>
        </div>

        <p
          style={{ top: '88.4%' }}
          className="pointer-events-none absolute inset-x-4 text-center font-cartoon text-xs sm:text-base font-bold tabular-nums text-white drop-shadow-[0_2px_4px_rgba(20,83,45,0.8)] truncate"
        >
          {subtitle ? `${subtitle} · ${pct}%` : `${pct}%`}
        </p>
      </div>
    </div>
  );
}

/**
 * Mounted inside <Suspense> alongside the lazy target component.
 * Notifies when the lazy chunk has mounted and again after 2 animation frames
 * once initial WebGL/Canvas setup and first paint have committed.
 */
export function MountReadyBeacon({
  onChunkMounted,
  onSceneReady,
}: {
  onChunkMounted: () => void;
  onSceneReady: () => void;
}) {
  const chunkRef = useRef(onChunkMounted);
  const readyRef = useRef(onSceneReady);
  chunkRef.current = onChunkMounted;
  readyRef.current = onSceneReady;

  useEffect(() => {
    chunkRef.current();
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        readyRef.current();
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);

  return null;
}
