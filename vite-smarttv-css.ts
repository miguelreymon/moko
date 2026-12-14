import { transform as lightningTransform } from 'lightningcss';

function findMatchingBrace(src: string, openIdx: number): number {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inComment = false;

  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\\') i++;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') i++;
      else if (ch === '"') inDouble = false;
      continue;
    }

    if (ch === '/' && next === '*') {
      inComment = true;
      i++;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return src.length - 1;
}

function findMatchingParen(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelCommas(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(str.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(str.slice(start).trim());
  return parts;
}

function unwrapPseudoFunction(css: string, pseudo: ':where(' | ':is('): string {
  let result = '';
  let i = 0;
  while (i < css.length) {
    const idx = css.indexOf(pseudo, i);
    if (idx === -1) {
      result += css.slice(i);
      break;
    }
    result += css.slice(i, idx);
    const openIdx = idx + pseudo.length - 1;
    const closeIdx = findMatchingParen(css, openIdx);
    if (closeIdx === -1) {
      result += css.slice(idx);
      break;
    }
    const inner = unwrapPseudoFunction(css.slice(openIdx + 1, closeIdx), pseudo);
    const branches = splitTopLevelCommas(inner);
    if (branches.length === 1) {
      result += branches[0];
    } else {
      // Only expand simple single-token prefix selectors safely (e.g. input:where([a],[b]))
      const prefixMatch = result.match(/([a-zA-Z0-9_.*#\[\]"'=-]+)$/);
      if (prefixMatch && !inner.includes(':lang(')) {
        const prefix = prefixMatch[1];
        result = result.slice(0, result.length - prefix.length);
        result += branches.map((b) => `${prefix}${b}`).join(',');
      } else {
        result += `${pseudo}${inner})`;
      }
    }
    i = closeIdx + 1;
  }
  return result;
}

function processAtRules(css: string): string {
  let out = '';
  let i = 0;

  while (i < css.length) {
    if (css[i] === '@') {
      let cursor = i + 1;
      let inSingle = false;
      let inDouble = false;
      let delim = '';
      while (cursor < css.length) {
        const c = css[cursor];
        if (inSingle) {
          if (c === '\\') cursor++;
          else if (c === "'") inSingle = false;
        } else if (inDouble) {
          if (c === '\\') cursor++;
          else if (c === '"') inDouble = false;
        } else {
          if (c === "'") inSingle = true;
          else if (c === '"') inDouble = true;
          else if (c === '{' || c === ';') {
            delim = c;
            break;
          }
        }
        cursor++;
      }

      const header = css.slice(i, cursor).trim();

      if (delim === ';') {
        if (header.startsWith('@layer')) {
          i = cursor + 1;
          continue;
        }
        out += css.slice(i, cursor + 1);
        i = cursor + 1;
        continue;
      }

      if (delim === '{') {
        const closeIdx = findMatchingBrace(css, cursor);
        const body = css.slice(cursor + 1, closeIdx);

        if (header.startsWith('@layer')) {
          out += processAtRules(body);
          i = closeIdx + 1;
          continue;
        }

        if (header.startsWith('@property')) {
          i = closeIdx + 1;
          continue;
        }

        if (header.startsWith('@supports')) {
          if (header.includes('color-mix(')) {
            i = closeIdx + 1;
            continue;
          }
          if (
            header.includes('-webkit-hyphens') ||
            header.includes('-webkit-appearance: -apple-pay-button')
          ) {
            out += processAtRules(body);
            i = closeIdx + 1;
            continue;
          }
        }

        out += `${header}{${processAtRules(body)}}`;
        i = closeIdx + 1;
        continue;
      }
    }

    out += css[i];
    i++;
  }

  return out;
}

export function lowerCssForSmartTv(rawCss: string, filename = 'style.css', minify = false): string {
  // 1. Strip @layer/@property and unwrap @supports fallback blocks
  let css = processAtRules(rawCss);

  // 2. Run LightningCSS targeting Chrome 68 / Safari 12 (converts oklch -> sRGB, inset -> top/right/bottom/left)
  try {
    const transformed = lightningTransform({
      filename,
      code: Buffer.from(css, 'utf8'),
      targets: {
        chrome: 68 << 16,
        safari: 12 << 16,
      },
      minify,
    });
    css = Buffer.from(transformed.code).toString('utf8');
  } catch (err) {
    console.warn('[smartTvCssCompat] lightningcss fallback:', err);
  }

  // 3. Safely unwrap :where(...) and :is(...) using balanced parentheses (zero extra parens!)
  css = unwrapPseudoFunction(css, ':where(');
  css = unwrapPseudoFunction(css, ':is(');
  css = css
    .replace(/:-moz-focusring:not\(iframe\)/g, ':-moz-focusring')
    .replace(/\[hidden\]:not\(\[hidden="?until-found"?\]\)/g, '[hidden]');

  // 4. Lower logical CSS properties for Chromium < 87 Smart TVs
  css = css
    .replace(/(?<![a-zA-Z0-9_-])padding-inline-start\s*:([^;{}]+)/g, 'padding-left:$1')
    .replace(/(?<![a-zA-Z0-9_-])padding-inline-end\s*:([^;{}]+)/g, 'padding-right:$1')
    .replace(/(?<![a-zA-Z0-9_-])padding-inline\s*:([^;{}]+)/g, 'padding-left:$1;padding-right:$1')
    .replace(/(?<![a-zA-Z0-9_-])padding-block-start\s*:([^;{}]+)/g, 'padding-top:$1')
    .replace(/(?<![a-zA-Z0-9_-])padding-block-end\s*:([^;{}]+)/g, 'padding-bottom:$1')
    .replace(/(?<![a-zA-Z0-9_-])padding-block\s*:([^;{}]+)/g, 'padding-top:$1;padding-bottom:$1')
    .replace(/(?<![a-zA-Z0-9_-])margin-inline-start\s*:([^;{}]+)/g, 'margin-left:$1')
    .replace(/(?<![a-zA-Z0-9_-])margin-inline-end\s*:([^;{}]+)/g, 'margin-right:$1')
    .replace(/(?<![a-zA-Z0-9_-])margin-inline\s*:([^;{}]+)/g, 'margin-left:$1;margin-right:$1')
    .replace(/(?<![a-zA-Z0-9_-])margin-block-start\s*:([^;{}]+)/g, 'margin-top:$1')
    .replace(/(?<![a-zA-Z0-9_-])margin-block-end\s*:([^;{}]+)/g, 'margin-bottom:$1')
    .replace(/(?<![a-zA-Z0-9_-])margin-block\s*:([^;{}]+)/g, 'margin-top:$1;margin-bottom:$1')
    .replace(/(?<![a-zA-Z0-9_-])inset-inline\s*:([^;{}]+)/g, 'left:$1;right:$1')
    .replace(/(?<![a-zA-Z0-9_-])inset-block\s*:([^;{}]+)/g, 'top:$1;bottom:$1');

  // 5. Lower standalone translate/scale/rotate properties (never matching --tw-* custom properties!)
  css = css
    .replace(
      /(?<![a-zA-Z0-9_-])translate\s*:\s*var\(--tw-translate-x\)\s+var\(--tw-translate-y\)/g,
      'transform:translate(var(--tw-translate-x,0),var(--tw-translate-y,0))',
    )
    .replace(/(?<![a-zA-Z0-9_-])translate\s*:\s*([^;{}]+)/g, 'transform:translate($1)')
    .replace(
      /(?<![a-zA-Z0-9_-])rotate\s*:\s*var\(--tw-rotate-x,\s*\)\s*var\(--tw-rotate-y,\s*\)\s*var\(--tw-rotate-z,\s*\)/g,
      'transform:rotate(var(--tw-rotate-z,0))',
    )
    .replace(/(?<![a-zA-Z0-9_-])rotate\s*:\s*([^;{}]+)/g, 'transform:rotate($1)')
    .replace(
      /(?<![a-zA-Z0-9_-])scale\s*:\s*var\(--tw-scale-x\)\s+var\(--tw-scale-y\)/g,
      'transform:scale(var(--tw-scale-x,1),var(--tw-scale-y,1))',
    )
    .replace(/(?<![a-zA-Z0-9_-])scale\s*:\s*([^;{}]+)/g, 'transform:scale($1)');

  return css;
}
