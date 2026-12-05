/**
 * Referee: contrast of the design tokens, computed from apps/web/src/design/tokens.css (WCAG 2.2 relative
 * luminance). Text needs 4.5:1 on every surface it is drawn on; focus rings and form-control boundaries
 * need 3:1 (non-text contrast, 1.4.11). Translucent fills are composited over their surface first.
 */
import { describe, expect, it } from 'vitest';
import { read } from './helpers';

const css = read('apps/web/src/design/tokens.css');

/** Custom properties of one block, resolving var() references against `base`. */
function block(selector: RegExp, base: Record<string, string> = {}): Record<string, string> {
  const m = selector.exec(css);
  if (!m) throw new Error(`no block ${selector}`);
  const start = css.indexOf('{', m.index) + 1;
  let depth = 1, i = start;
  while (depth > 0 && i < css.length) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
  const body = css.slice(start, i - 1).replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Record<string, string> = { ...base };
  for (const d of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[d[1]!] = d[2]!.trim();
  return out;
}
const resolve = (t: Record<string, string>, v: string): string => {
  let s = v;
  for (let k = 0; k < 10 && /var\(/.test(s); k++) s = s.replace(/var\((--[\w-]+)\)/g, (_m, name: string) => t[name] ?? name);
  return s;
};

type RGBA = [number, number, number, number];
function color(t: Record<string, string>, name: string): RGBA {
  const v = resolve(t, t[name] ?? '');
  let m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return [parseInt(m[1]!.slice(0, 2), 16), parseInt(m[1]!.slice(2, 4), 16), parseInt(m[1]!.slice(4, 6), 16), 1];
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[/,]\s*([\d.]+))?\s*\)$/i.exec(v);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  throw new Error(`${name} = "${v}" is not a colour`);
}
const over = (fg: RGBA, bg: RGBA): RGBA => [0, 1, 2].map((i) => fg[i]! * fg[3] + bg[i]! * (1 - fg[3])).concat(1) as RGBA;
const lum = ([r, g, b]: RGBA) => [r, g, b].map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i]!, 0);
const ratio = (a: RGBA, b: RGBA) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

const light = block(/(^|\n):root\s*\{/);
const themes: Record<string, Record<string, string>> = {
  light,
  dark: block(/:root\[data-theme='dark'\][^{]*\{/, light),
  contrast: block(/:root\[data-theme='contrast'\]\s*\{/, light),
};

const SURFACES = ['--bg', '--bg-subtle', '--surface', '--surface-raised'];
const TEXT = ['--ink', '--ink-2', '--ink-3', '--signal', '--ok', '--warn', '--danger'];

function pairs(theme: string) {
  const t = themes[theme]!;
  const out: { what: string; r: number; need: number }[] = [];
  for (const s of SURFACES) for (const fg of TEXT) out.push({ what: `${fg} on ${s}`, r: ratio(color(t, fg), color(t, s)), need: 4.5 });
  // Status text on its own soft fill (a warning banner, an error row).
  for (const [fg, fill] of [['--ok', '--ok-soft'], ['--warn', '--warn-soft'], ['--danger', '--danger-soft'], ['--signal', '--signal-soft']]) {
    const t2 = t[fill!] === 'transparent' ? color(t, '--bg') : over(color(t, fill!), color(t, '--surface'));
    out.push({ what: `${fg} on ${fill} over --surface`, r: ratio(color(t, fg!), t2), need: 4.5 });
  }
  out.push({ what: '--action-ink on --action-bg', r: ratio(color(t, '--action-ink'), color(t, '--action-bg')), need: 4.5 });
  out.push({ what: '--action-ink on --action-bg-hover', r: ratio(color(t, '--action-ink'), color(t, '--action-bg-hover')), need: 4.5 });
  for (const s of SURFACES) out.push({ what: `--focus ring on ${s}`, r: ratio(color(t, '--focus'), color(t, s)), need: 3 });
  return out;
}

describe.each(Object.keys(themes))('%s theme', (theme) => {
  it('text tokens reach 4.5:1 and the focus ring 3:1 on every surface', () => {
    const bad = pairs(theme).filter((p) => p.r + 1e-9 < p.need).map((p) => `${p.what}: ${p.r.toFixed(2)}:1 (need ${p.need})`);
    expect(bad).toEqual([]);
  });
});

describe('form control boundaries (1.4.11 non-text contrast, 3:1)', () => {
  // FINDINGS design: .ts-input and .ts-btn--secondary draw their boundary with --line-strong, which is
  // about 2:1 on white and about 1.9:1 on the dark surface. A text field's edge is what identifies it, so
  // the boundary should reach 3:1 (e.g. darken --line-strong, or use --ink-3 for control borders).
  it.each(['light', 'dark'])('--line-strong reaches 3:1 against --surface in %s', (theme) => {
    const t = themes[theme]!;
    expect(ratio(color(t, '--line-strong'), color(t, '--surface'))).toBeGreaterThanOrEqual(3);
  });

  it('the high-contrast theme draws control boundaries in ink (control)', () => {
    const t = themes.contrast!;
    expect(ratio(color(t, '--line-strong'), color(t, '--surface'))).toBeGreaterThanOrEqual(3);
  });
});
