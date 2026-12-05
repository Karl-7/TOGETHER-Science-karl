// Illustration-like accent art for each course tile. Pure SVG + CSS motion (paused for reduced motion).
import type { CourseId } from '../experiences/registry';

function Forces() {
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true" focusable="false" className="cart cart--forces">
      <g fill="none" strokeLinecap="round" strokeWidth="3" className="cart__lines">
        <path d="M70 80C90 30 150 30 170 80" />
        <path d="M70 80C90 130 150 130 170 80" />
        <path d="M62 80C84 14 156 14 178 80" opacity=".6" />
        <path d="M62 80C84 146 156 146 178 80" opacity=".6" />
        <path d="M54 80h132" opacity=".5" />
      </g>
      <g className="cart__a">
        <rect x="26" y="58" width="48" height="44" rx="10" fill="var(--course-forces)" />
        <rect x="26" y="58" width="24" height="44" rx="10" fill="#e5484d" />
        <rect x="40" y="58" width="10" height="44" fill="#e5484d" />
      </g>
      <g className="cart__b">
        <rect x="166" y="58" width="48" height="44" rx="10" fill="var(--course-forces)" />
        <rect x="190" y="58" width="24" height="44" rx="10" fill="#fff" opacity=".92" />
        <rect x="190" y="58" width="10" height="44" fill="#fff" opacity=".92" />
      </g>
    </svg>
  );
}

function Matter() {
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true" focusable="false" className="cart cart--matter">
      <path d="M80 28h80M92 28v34l-30 66a10 10 0 0 0 9 14h98a10 10 0 0 0 9-14l-30-66V28" fill="rgb(255 255 255 / .55)" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
      <clipPath id="cart-flask"><path d="M92 28v34l-30 66a10 10 0 0 0 9 14h98a10 10 0 0 0 9-14l-30-66V28Z" /></clipPath>
      <g clipPath="url(#cart-flask)">
        <rect x="50" y="118" width="140" height="40" fill="#f0650c" opacity=".9" />
        <rect x="50" y="102" width="140" height="18" fill="#ffc53d" opacity=".95" />
        <rect x="50" y="90" width="140" height="14" fill="#4dabf7" opacity=".85" />
        <circle className="cart__bub b1" cx="108" cy="120" r="5" fill="#fff" opacity=".8" />
        <circle className="cart__bub b2" cx="130" cy="124" r="4" fill="#fff" opacity=".8" />
        <circle className="cart__bub b3" cx="148" cy="118" r="6" fill="#fff" opacity=".8" />
      </g>
    </svg>
  );
}

function Sound() {
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true" focusable="false" className="cart cart--sound">
      <g fill="none" strokeLinecap="round" strokeWidth="6">
        <path className="cart__w w1" d="M10 80c20-50 40-50 60 0s40 50 60 0 40-50 60 0 20 20 40 0" stroke="currentColor" />
        <path className="cart__w w2" d="M10 80c20-30 40-30 60 0s40 30 60 0 40-30 60 0 20 12 40 0" stroke="currentColor" opacity=".5" />
        <path className="cart__w w3" d="M10 80c20-14 40-14 60 0s40 14 60 0 40-14 60 0 20 6 40 0" stroke="currentColor" opacity=".3" />
      </g>
    </svg>
  );
}

function Air() {
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true" focusable="false" className="cart cart--air">
      <g className="cart__cloud" fill="rgb(255 255 255 / .85)">
        <circle cx="68" cy="52" r="20" /><circle cx="94" cy="44" r="26" /><circle cx="124" cy="54" r="20" />
        <rect x="52" y="52" width="86" height="22" rx="11" />
      </g>
      <g className="cart__leaf">
        <path d="M168 134c-42-8-52-46-44-74 38 4 62 30 44 74Z" fill="currentColor" />
        <path d="M168 134c-6-24-20-44-40-64" stroke="rgb(255 255 255 / .75)" strokeWidth="3" fill="none" strokeLinecap="round" />
      </g>
      <path d="M168 134v18" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

function Earth() {
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true" focusable="false" className="cart cart--earth">
      <rect x="20" y="132" width="200" height="14" rx="7" fill="currentColor" opacity=".35" />
      <rect className="cart__tower t1" x="48" y="62" width="30" height="70" rx="5" fill="currentColor" />
      <rect className="cart__tower t2" x="92" y="98" width="30" height="34" rx="5" fill="currentColor" opacity=".7" />
      <rect className="cart__tower t3" x="136" y="40" width="26" height="92" rx="5" fill="currentColor" opacity=".85" />
      <g fill="rgb(255 255 255 / .8)"><rect x="56" y="74" width="8" height="8" rx="2" /><rect x="56" y="94" width="8" height="8" rx="2" /><rect x="144" y="54" width="8" height="8" rx="2" /><rect x="144" y="78" width="8" height="8" rx="2" /></g>
      <circle className="cart__marble" cx="188" cy="122" r="9" fill="#ffc53d" />
    </svg>
  );
}

const ART: Record<CourseId, () => JSX.Element> = {
  'forces-fields': Forces,
  'mixing-matter': Matter,
  'sound-waves': Sound,
  'air-life': Air,
  'earth-space': Earth,
};

export function CourseArt({ course }: { course: CourseId }) {
  const A = ART[course];
  return <A />;
}
