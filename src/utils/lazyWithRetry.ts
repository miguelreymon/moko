import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_STAMP_KEY = 'moko_lazy_reload_at';

export function isDynamicImportError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Outdated Optimize Dep/i.test(
    msg,
  );
}

export function tryRecoverWithSingleReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(RELOAD_STAMP_KEY) || 0);
    if (!last || now - last > 12000) {
      window.sessionStorage.setItem(RELOAD_STAMP_KEY, String(now));
      window.location.reload();
      return true;
    }
  } catch {
    // Ignore storage restrictions
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [250, 650];
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await factory();
      } catch (err) {
        if (!isDynamicImportError(err) || attempt === delays.length) {
          if (isDynamicImportError(err) && tryRecoverWithSingleReload()) {
            return await new Promise<{ default: T }>(() => {});
          }
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
    throw new Error('Failed to load lazy component');
  });
}
