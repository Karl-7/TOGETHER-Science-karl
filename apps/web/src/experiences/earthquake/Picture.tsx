/** The "why" picture: the same tower on a fixed foundation (swaying, cracked) and on base isolators (upright). */
const ROWS = [0, 1, 2, 3, 4, 5, 6, 7];

function Facade({ x, lean }: { x: number; lean: number }) {
  // Eight storeys of 11 px, leaning by `lean` px at the roof following the first mode shape.
  const off = (k: number) => lean * Math.sin((Math.PI / 2) * (k / 8));
  return (
    <g>
      {ROWS.map((k) => {
        const yb = 132 - k * 11;
        const yt = yb - 11;
        const ob = off(k);
        const ot = off(k + 1);
        return (
          <g key={k}>
            <path d={`M${x + ob} ${yb} L${x + 40 + ob} ${yb} L${x + 40 + ot} ${yt} L${x + ot} ${yt} Z`} fill="#b9b5ad" />
            <path
              d={`M${x + 3 + ob * 0.9 + ot * 0.1} ${yb - 2.5} L${x + 37 + ob * 0.9 + ot * 0.1} ${yb - 2.5} L${x + 37 + ob * 0.2 + ot * 0.8} ${yt + 2.5} L${x + 3 + ob * 0.2 + ot * 0.8} ${yt + 2.5} Z`}
              fill="url(#eqGlass)"
            />
            <path d={`M${x + ot} ${yt} L${x + 40 + ot} ${yt}`} stroke="#d8d4cc" strokeWidth="1.6" />
          </g>
        );
      })}
    </g>
  );
}

export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="Two identical towers in an earthquake. The one fixed to the ground sways and cracks. The one on rubber base isolators stays upright." width="100%" style={{ maxHeight: 240 }}>
      <defs>
        <linearGradient id="eqSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#dfe8f0" />
          <stop offset="1" stopColor="#f2efe8" />
        </linearGradient>
        <linearGradient id="eqGlass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7d93a6" />
          <stop offset="0.55" stopColor="#4d6275" />
          <stop offset="1" stopColor="#5f7486" />
        </linearGradient>
      </defs>
      <rect width="240" height="180" fill="url(#eqSky)" />
      {/* Ground cross-section */}
      <rect y="132" width="240" height="8" fill="#6f6a5f" />
      <rect y="140" width="240" height="14" fill="#8a6f52" />
      <rect y="154" width="240" height="13" fill="#b49a72" />
      <rect y="167" width="240" height="13" fill="#7c8088" />
      {/* Fixed tower: sways and cracks */}
      <rect x="34" y="132" width="44" height="6" fill="#8f8b84" />
      <Facade x={36} lean={9} />
      <g fill="none" stroke="#2b2724" strokeWidth="0.9" strokeLinecap="round">
        <path d="M44 129 L46.5 126 L45.8 124 L48.5 121.5" />
        <path d="M70 128 L67.6 125 L68.4 123 L66 120.5" />
        <path d="M56 118 L58 115.5 L57.4 113" />
      </g>
      <g fill="none" stroke="#5b6470" strokeWidth="1" strokeDasharray="2 2">
        <path d="M36 40 L36 132" />
      </g>
      {/* Isolated tower: moat, bearings, upright */}
      <rect x="146" y="132" width="56" height="14" fill="#a8a49c" />
      <rect x="150" y="132" width="48" height="10" fill="#e9e5dc" />
      {[154, 168, 182].map((bx) => (
        <g key={bx}>
          <rect x={bx} y="135" width="10" height="7" fill="#2f3135" />
          <path d={`M${bx} 137.3 H${bx + 10} M${bx} 139.6 H${bx + 10}`} stroke="#9aa0a8" strokeWidth="0.7" />
        </g>
      ))}
      <rect x="150" y="131" width="48" height="4" fill="#8f8b84" />
      <g transform="translate(118 -1)">
        <Facade x={36} lean={0} />
      </g>
      <g fill="#3b4048" fontSize="9" fontFamily="inherit" textAnchor="middle">
        <text x="58" y="18">Fixed base</text>
        <text x="174" y="18">Base isolated</text>
      </g>
    </svg>
  );
}
