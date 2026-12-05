/** The "why" picture: a vial pouring into a flask, and the three colours of the dye. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A vial pouring into a flask, and the dye going from yellow to red to green" width="100%" style={{ maxHeight: 240 }}>
      <g transform="rotate(62 70 40)">
        <rect x="56" y="30" width="28" height="70" rx="6" fill="#eef4f5" stroke="#5f7a84" strokeWidth="3" />
        <rect x="59" y="58" width="22" height="39" rx="4" fill="#ffc21a" opacity=".9" />
      </g>
      <path d="M84 82 Q112 100 128 124" fill="none" stroke="#ffc21a" strokeWidth="3" strokeLinecap="round" />
      <path d="M118 96 V120 L98 156 Q96 162 104 162 H152 Q160 162 158 156 L138 120 V96" fill="#eef4f5" stroke="#5f7a84" strokeWidth="3" strokeLinejoin="round" />
      <path d="M105 146 H151 L158 156 Q160 162 152 162 H104 Q96 162 98 156 Z" fill="#e8590c" opacity=".85" />
      <g fontSize="12" fontFamily="inherit" fontWeight="600" fill="#26303a">
        <circle cx="186" cy="62" r="7" fill="#ffc21a" />
        <text x="198" y="66">Yellow</text>
        <circle cx="186" cy="86" r="7" fill="#e03131" />
        <text x="198" y="90">Red</text>
        <circle cx="186" cy="110" r="7" fill="#2f9e44" />
        <text x="198" y="114">Green</text>
        <text x="180" y="44" fontWeight="500" opacity=".7">more oxygen</text>
      </g>
    </svg>
  );
}
