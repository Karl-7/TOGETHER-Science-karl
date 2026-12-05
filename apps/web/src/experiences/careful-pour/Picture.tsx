/** The "why" picture: honey, water and oil stacked by density in a beaker, with their densities. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="Honey at the bottom, water above it, oil floating on top" width="100%" style={{ maxHeight: 240 }}>
      <defs>
        <clipPath id="cpw-clip">
          <path d="M50 22 V150 Q50 160 60 160 H140 Q150 160 150 150 V22 Z" />
        </clipPath>
      </defs>
      <g clipPath="url(#cpw-clip)">
        <rect x="50" y="22" width="100" height="140" fill="#eef4f5" />
        <rect x="50" y="56" width="100" height="32" fill="#debe40" opacity=".8" />
        <rect x="50" y="88" width="100" height="36" fill="#5496d6" opacity=".6" />
        <rect x="50" y="124" width="100" height="38" fill="#be7012" opacity=".95" />
        <rect x="58" y="30" width="8" height="122" fill="#fff" opacity=".45" />
      </g>
      <path d="M50 22 V150 Q50 160 60 160 H140 Q150 160 150 150 V22" fill="none" stroke="#5f7a84" strokeWidth="3" strokeLinecap="round" />
      <g fill="#26303a" fontSize="12" fontFamily="inherit" fontWeight="600">
        <text x="160" y="76">Oil 0.92</text>
        <text x="160" y="110">Water 1.00</text>
        <text x="160" y="147">Honey 1.42</text>
        <text x="160" y="30" fontWeight="500" opacity=".7">g/mL</text>
      </g>
    </svg>
  );
}
