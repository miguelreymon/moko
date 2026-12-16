/**
 * Smart TV / Older Embedded Browser Compatibility Polyfills
 * Ensures CanvasRenderingContext2D.roundRect, String.replaceAll, Array.at,
 * and safe ResizeObserver work on Samsung Tizen, LG webOS, VIDAA, and older Android TV WebViews.
 */

function normalizeCornerRadius(
  r: number | { x?: number; y?: number } | undefined,
): { rx: number; ry: number } {
  if (typeof r === 'number') {
    const val = Number.isFinite(r) && r > 0 ? r : 0;
    return { rx: val, ry: val };
  }
  if (r && typeof r === 'object') {
    const rx = typeof r.x === 'number' && Number.isFinite(r.x) && r.x > 0 ? r.x : 0;
    const ry = typeof r.y === 'number' && Number.isFinite(r.y) && r.y > 0 ? r.y : rx;
    return { rx, ry };
  }
  return { rx: 0, ry: 0 };
}

export function installSmartTvPolyfills(): void {
  if (typeof window === 'undefined') return;

  // 1. CanvasRenderingContext2D.prototype.roundRect (missing in Chromium < 99 / Tizen / webOS)
  if (
    typeof CanvasRenderingContext2D !== 'undefined' &&
    typeof CanvasRenderingContext2D.prototype.roundRect !== 'function'
  ) {
    CanvasRenderingContext2D.prototype.roundRect = function roundRectPolyfill(
      this: CanvasRenderingContext2D,
      x: number,
      y: number,
      w: number,
      h: number,
      radii?: number | DOMPointInit | Iterable<number | DOMPointInit>,
    ): void {
      let rawList: Array<number | DOMPointInit> = [];
      if (radii === undefined) {
        rawList = [0];
      } else if (typeof radii === 'number' || !Symbol.iterator || !(Symbol.iterator in Object(radii))) {
        rawList = [radii as number | DOMPointInit];
      } else {
        rawList = Array.from(radii as Iterable<number | DOMPointInit>);
      }

      if (rawList.length === 0) rawList = [0];

      const c0 = normalizeCornerRadius(rawList[0]);
      const c1 = normalizeCornerRadius(rawList[1] ?? rawList[0]);
      const c2 = normalizeCornerRadius(rawList[2] ?? rawList[0]);
      const c3 = normalizeCornerRadius(rawList[3] ?? rawList[1] ?? rawList[0]);

      let tl = c0.rx;
      let tr = rawList.length === 1 ? c0.rx : c1.rx;
      let br = rawList.length <= 2 ? c0.rx : c2.rx;
      let bl = rawList.length === 1 ? c0.rx : rawList.length === 2 ? c1.rx : c3.rx;

      if (w < 0) {
        x += w;
        w = -w;
      }
      if (h < 0) {
        y += h;
        h = -h;
      }

      const maxR = Math.min(w, h) / 2;
      tl = Math.min(tl, maxR);
      tr = Math.min(tr, maxR);
      br = Math.min(br, maxR);
      bl = Math.min(bl, maxR);

      this.moveTo(x + tl, y);
      this.lineTo(x + w - tr, y);
      if (tr > 0) this.quadraticCurveTo(x + w, y, x + w, y + tr);
      else this.lineTo(x + w, y);

      this.lineTo(x + w, y + h - br);
      if (br > 0) this.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
      else this.lineTo(x + w, y + h);

      this.lineTo(x + bl, y + h);
      if (bl > 0) this.quadraticCurveTo(x, y + h, x, y + h - bl);
      else this.lineTo(x, y + h);

      this.lineTo(x, y + tl);
      if (tl > 0) this.quadraticCurveTo(x, y, x + tl, y);
      else this.lineTo(x, y);

      this.closePath();
    };
  }

  // 2. String.prototype.replaceAll (missing in Chromium < 85)
  if (typeof String.prototype.replaceAll !== 'function') {
    // eslint-disable-next-line no-extend-native
    String.prototype.replaceAll = function replaceAllPolyfill(
      this: string,
      search: string | RegExp,
      replaceValue: string | ((substring: string, ...args: unknown[]) => string),
    ): string {
      if (search instanceof RegExp) {
        if (!search.global) {
          throw new TypeError('replaceAll must be called with a global RegExp');
        }
        return this.replace(search, replaceValue as string);
      }
      return this.split(String(search)).join(String(replaceValue));
    };
  }

  // 3. Array.prototype.at (missing in Chromium < 92)
  if (typeof Array.prototype.at !== 'function') {
    // eslint-disable-next-line no-extend-native
    Array.prototype.at = function atPolyfill<T>(this: T[], n: number): T | undefined {
      const idx = Math.trunc(n) || 0;
      const k = idx >= 0 ? idx : this.length + idx;
      if (k < 0 || k >= this.length) return undefined;
      return this[k];
    };
  }
}

export function observeElementResize(
  el: HTMLElement,
  onResize: () => void,
): () => void {
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => onResize());
    ro.observe(el);
    return () => ro.disconnect();
  }
  const handler = () => onResize();
  window.addEventListener('resize', handler);
  return () => window.removeEventListener('resize', handler);
}

installSmartTvPolyfills();
