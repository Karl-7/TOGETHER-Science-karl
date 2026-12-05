/** The "why" picture: two bar magnets facing opposite poles, with field lines arcing between them. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="Two magnets with opposite poles facing, joined by curved field lines" width="100%" style={{ maxHeight: 240 }}>
      <g fill="none" stroke="#3b5bdb" strokeWidth="3" strokeLinecap="round">
        <path d="M96 80 C100 40 140 40 146 80" />
        <path d="M80 80 C80 15 170 15 162 80" />
        <path d="M96 110 C100 150 140 150 146 110" />
        <path d="M80 110 C80 175 170 175 162 110" />
      </g>
      <rect x="20" y="80" width="45" height="30" fill="#2684ee" />
      <rect x="65" y="80" width="45" height="30" fill="#c0262d" />
      <rect x="130" y="80" width="45" height="30" fill="#2684ee" />
      <rect x="175" y="80" width="45" height="30" fill="#c0262d" />
      <g fill="#fff" fontSize="18" fontWeight="700" textAnchor="middle" fontFamily="inherit">
        <text x="42.5" y="101">S</text>
        <text x="87.5" y="101">N</text>
        <text x="152.5" y="101">S</text>
        <text x="197.5" y="101">N</text>
      </g>
    </svg>
  );
}
