// In-page layout and accessibility probes used by the responsive audit and the mobile journeys.
// Every function here is passed to page.evaluate, so each must be self-contained (no outer references).

export interface ProbeResult {
  innerWidth: number;
  scrollWidth: number;
  visualWidth: number;
  offenders: string[];
  smallText: { sel: string; px: number; text: string }[];
  targets: { sel: string; name: string; w: number; h: number }[];
  inlineLinks: number;
  a11y: {
    unlabelled: string[];
    placeholderOnly: string[];
    namelessButtons: string[];
    canvases: string[];
    images: string[];
    mains: number;
    banners: number;
    navs: number;
    h1: number;
    duplicateIds: string[];
    viewportMeta: string;
    lang: string;
  };
}

/** Lays out the whole page and reports overflow, tiny text, small targets and missing names. */
export function probePage(opts: { compact: boolean; width?: number }): ProbeResult {
  const describe = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof (el as HTMLElement).className === 'string' && (el as HTMLElement).className.trim()
      ? '.' + (el as HTMLElement).className.trim().split(/\s+/).slice(0, 2).join('.')
      : '';
    const label = el.getAttribute('aria-label');
    const text = (label ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `${tag}${id}${cls}${text ? ` "${text}"` : ''}`;
  };
  const srOnly = (el: Element): boolean => {
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      const r = n.getBoundingClientRect();
      if ((r.width <= 1 || r.height <= 1) && (s.overflow === 'hidden' || s.clip !== 'auto' || s.clipPath !== 'none')) return true;
      if (s.clip && s.clip.startsWith('rect(0')) return true;
      if (s.clipPath === 'inset(50%)') return true;
    }
    return false;
  };
  const visible = (el: Element): boolean => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const anyEl = el as Element & { checkVisibility?: (o?: object) => boolean };
    if (anyEl.checkVisibility && !anyEl.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    return getComputedStyle(el).visibility !== 'hidden';
  };
  // The configured screen width: if the page is wider, a phone widens the layout viewport to fit it.
  const vw = Math.min(window.innerWidth, opts.width ?? window.innerWidth);

  // 1. Elements that leave the viewport horizontally and are not clipped by a scrolling/clipping ancestor.
  const clippedByAncestor = (el: Element): boolean => {
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.overflowX !== 'visible' || s.clipPath !== 'none' || s.contain.includes('paint')) {
        const r = n.getBoundingClientRect();
        if (r.right <= vw + 1 && r.left >= -1) return true;
      }
      if (s.position === 'fixed') break;
    }
    return false;
  };
  const off = new Set<Element>();
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && !clippedByAncestor(el)) off.add(el);
  }
  const offenders = [...off].filter((el) => !el.parentElement || !off.has(el.parentElement)).slice(0, 8).map((el) => {
    const r = el.getBoundingClientRect();
    return `${describe(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`;
  });

  // 2. Text under 12 CSS px (SVG text measured after its transform).
  const smallText: ProbeResult['smallText'] = [];
  const seen = new Set<Element>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement;
    if (!el || seen.has(el) || !(t.textContent ?? '').trim()) continue;
    seen.add(el);
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION', 'TITLE'].includes(el.tagName)) continue;
    if (!visible(el) || srOnly(el)) continue;
    let px = parseFloat(getComputedStyle(el).fontSize);
    if (el instanceof SVGElement) {
      const m = (el as unknown as SVGGraphicsElement).getScreenCTM?.();
      if (m) px *= Math.hypot(m.a, m.b);
    }
    if (px < 11.95) smallText.push({ sel: describe(el), px: Math.round(px * 10) / 10, text: (t.textContent ?? '').trim().slice(0, 30) });
  }

  // 3. Touch targets (phones only). Inline links inside running text are a recognised exception.
  const targets: ProbeResult['targets'] = [];
  let inlineLinks = 0;
  if (opts.compact) {
    const sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=radio], [role=checkbox], [role=switch], [role=menuitem], [role=link], [role=option], [tabindex]:not([tabindex="-1"])';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (!visible(el) || srOnly(el)) continue;
      if (el.getBoundingClientRect().bottom <= 0) continue; // parked off screen until focused (skip links)
      if (el.closest('[inert], [aria-hidden="true"]') && !(el instanceof HTMLInputElement)) continue;
      if (el.tagName === 'A' && el.parentElement) {
        const own = [...el.parentElement.childNodes].some((n) => n !== el && n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 2);
        if (own) { inlineLinks++; continue; }
      }
      let r = el.getBoundingClientRect();
      let w = r.width, h = r.height;
      const labels = (el as HTMLInputElement).labels;
      if (labels) for (const l of labels) { const lr = l.getBoundingClientRect(); w = Math.max(w, lr.width); h = Math.max(h, lr.height); }
      // An input hidden inside a larger clickable label/segment counts as that control.
      if (w < 44 || h < 44) {
        const host = el.closest('label');
        if (host) { r = host.getBoundingClientRect(); w = Math.max(w, r.width); h = Math.max(h, r.height); }
      }
      if (w < 44 || h < 44) targets.push({ sel: describe(el), name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30), w: Math.round(w), h: Math.round(h) });
    }
  }

  // 4. Names, landmarks and document basics.
  const nameOf = (el: Element): string => {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const txt = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      if (txt) return txt;
    }
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length) {
      const txt = [...labels].map((l) => l.textContent ?? '').join(' ').trim();
      if (txt) return txt;
    }
    const title = el.getAttribute('title');
    if (title && title.trim()) return title.trim();
    return '';
  };
  const unlabelled: string[] = [];
  const placeholderOnly: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]), select, textarea')) {
    if ((el as HTMLInputElement).type === 'file' && !visible(el)) continue;
    if (nameOf(el)) continue;
    if (el.getAttribute('placeholder')) placeholderOnly.push(describe(el));
    else unlabelled.push(describe(el));
  }
  const namelessButtons: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('button, a[href], [role=button], [role=tab], [role=link]')) {
    if (!visible(el)) continue;
    const txt = (el.innerText ?? '').trim();
    const imgAlt = [...el.querySelectorAll('img[alt], svg[aria-label]')].some((i) => (i.getAttribute('alt') ?? i.getAttribute('aria-label') ?? '').trim());
    if (!txt && !nameOf(el) && !imgAlt) namelessButtons.push(describe(el) + ` (${el.outerHTML.slice(0, 80)})`);
  }
  const canvases: string[] = [];
  for (const c of document.querySelectorAll('canvas')) {
    if (c.closest('[aria-hidden="true"]')) continue;
    const role = c.getAttribute('role');
    if (!nameOf(c) && !c.closest('[role=img][aria-label], figure[aria-label], [role=img][aria-labelledby]')) canvases.push(describe(c) + (role ? ` role=${role}` : ''));
  }
  const images: string[] = [];
  for (const i of document.querySelectorAll('img')) if (!i.hasAttribute('alt') && visible(i)) images.push(describe(i) + ` src=${(i.getAttribute('src') ?? '').slice(0, 40)}`);
  const ids = new Map<string, number>();
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) ?? 0) + 1);
  const count = (s: string) => [...document.querySelectorAll(s)].filter((e) => visible(e) || e.tagName === 'MAIN').length;

  return {
    innerWidth: window.innerWidth,
    scrollWidth: document.scrollingElement?.scrollWidth ?? document.documentElement.scrollWidth,
    visualWidth: Math.round(window.visualViewport?.width ?? vw),
    offenders,
    smallText: smallText.slice(0, 40),
    targets: targets.slice(0, 60),
    inlineLinks,
    a11y: {
      unlabelled,
      placeholderOnly,
      namelessButtons: namelessButtons.slice(0, 20),
      canvases,
      images,
      mains: count('main, [role=main]'),
      banners: count('header:not(main header):not(article header):not(section header), [role=banner]'),
      navs: count('nav, [role=navigation]'),
      h1: [...document.querySelectorAll('h1')].filter((e) => visible(e)).length,
      duplicateIds: [...ids].filter(([, n]) => n > 1).map(([id, n]) => `${id} x${n}`).slice(0, 10),
      viewportMeta: document.querySelector('meta[name=viewport]')?.getAttribute('content') ?? '',
      lang: document.documentElement.lang,
    },
  };
}

export interface FocusSample {
  /** Stable per-element id for this page load (so two unlabelled inputs are not confused). */
  key: number;
  sel: string;
  ring: boolean;
  inView: boolean;
  covered: string;
}

/** Describes the focused element: does it show a ring, is it on screen and not under a sticky bar. */
export function probeFocus(): FocusSample | null {
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body || el === document.documentElement) return null;
  const w = window as unknown as { __qaKeys?: WeakMap<Element, number>; __qaNext?: number };
  w.__qaKeys ??= new WeakMap();
  if (!w.__qaKeys.has(el)) w.__qaKeys.set(el, (w.__qaNext = (w.__qaNext ?? 0) + 1));
  const key = w.__qaKeys.get(el)!;
  const tag = el.tagName.toLowerCase();
  const label = (el.getAttribute('aria-label') ?? el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const sel = `${tag}${el.id ? '#' + el.id : ''}${label ? ` "${label}"` : ''}`;
  const s = getComputedStyle(el);
  const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1 && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.outlineColor);
  const shadow = s.boxShadow !== 'none' && s.boxShadow !== '';
  // A ring drawn by a wrapping label or a pseudo element on the parent also counts.
  const parent = el.parentElement ? getComputedStyle(el.parentElement) : null;
  const parentRing = !!parent && ((parent.outlineStyle !== 'none' && parseFloat(parent.outlineWidth) >= 1) || (parent.boxShadow !== 'none' && el.parentElement!.matches(':focus-within')));
  const after = getComputedStyle(el, '::after');
  const before = getComputedStyle(el, '::before');
  const pseudo = [after, before].some((p) => p.content !== 'none' && ((p.outlineStyle !== 'none' && parseFloat(p.outlineWidth) >= 1) || p.boxShadow !== 'none'));
  const r = el.getBoundingClientRect();
  const inView = r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
  let covered = '';
  if (inView && r.width > 0 && r.height > 0) {
    const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
    const hit = document.elementFromPoint(x, y);
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) covered = `${hit.tagName.toLowerCase()}${hit.id ? '#' + hit.id : ''}.${String((hit as HTMLElement).className).split(/\s+/)[0] ?? ''}`;
  }
  return { key, sel, ring: outline || shadow || parentRing || pseudo, inView, covered };
}

/** Number of elements a Tab key could reach (rough: excludes hidden and disabled controls). */
export function tabbableCount(): number {
  const sel = 'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
  return [...document.querySelectorAll<HTMLElement>(sel)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[inert]');
  }).length;
}
