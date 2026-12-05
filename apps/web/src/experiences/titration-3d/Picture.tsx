/** The "why" picture: a burette over a flask; colourless while acid is left, pink once the base is in excess. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A burette over a flask: colourless while acid is left, pink once the base is in excess" width="100%" style={{ maxHeight: 240 }}>
      <rect x="54" y="8" width="12" height="84" rx="3" fill="#eef4f5" stroke="#5f7a84" strokeWidth="3" />
      <path d="M56 92 L64 92 L61 106 L59 106 Z" fill="#5f7a84" />
      <circle cx="60" cy="116" r="3" fill="#9ec5e8" />
      <path d="M50 124 V136 L28 164 Q26 170 34 170 H86 Q94 170 92 164 L70 136 V124" fill="#eef4f5" stroke="#5f7a84" strokeWidth="3" strokeLinejoin="round" />
      <path d="M36 156 H84 L92 164 Q94 170 86 170 H34 Q26 170 28 164 Z" fill="#ff7ac0" opacity=".8" />
      <g fontSize="12" fontFamily="inherit" fontWeight="600" fill="#26303a">
        <text x="112" y="40">H⁺ + OH⁻ → H₂O</text>
        <circle cx="118" cy="74" r="7" fill="#eef4f5" stroke="#5f7a84" />
        <text x="132" y="78">acid left: colourless</text>
        <circle cx="118" cy="100" r="7" fill="#ffb3d6" />
        <text x="132" y="104">end point: pink stays</text>
        <circle cx="118" cy="126" r="7" fill="#e0157a" />
        <text x="132" y="130">overshoot: deeper pink</text>
      </g>
    </svg>
  );
}
