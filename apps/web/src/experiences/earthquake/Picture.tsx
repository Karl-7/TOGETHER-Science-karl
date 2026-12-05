/** The "why" picture: a tower standing straight on the shaking ground sways hard, while the same tower on a springy base stays upright. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A tower standing on the shaking ground sways, while the same tower on a springy base stays upright" width="100%" style={{ maxHeight: 240 }}>
      <path d="M4 163 L20 157 L36 163 L52 157 L68 163 L84 157 L100 163" fill="none" stroke="#6e6e76" strokeWidth="5" strokeLinejoin="round" />
      <path d="M132 163 L148 157 L164 163 L180 157 L196 163 L212 157 L228 163" fill="none" stroke="#6e6e76" strokeWidth="5" strokeLinejoin="round" />

      <g transform="rotate(-12 52 158)">
        <rect x="38" y="62" width="28" height="96" fill="#3b5bdb" />
        <g fill="#ffffff">
          <rect x="45" y="76" width="6" height="8" />
          <rect x="45" y="96" width="6" height="8" />
          <rect x="45" y="116" width="6" height="8" />
          <rect x="45" y="136" width="6" height="8" />
        </g>
        <path d="M60 92 L54 104 L61 112" fill="none" stroke="#2a2118" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <path d="M14 44 Q30 28 46 40 M46 40 L39 37 M46 40 L44 47" fill="none" stroke="#2a2118" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

      <rect x="164" y="48" width="28" height="96" fill="#3b5bdb" />
      <g fill="#ffffff">
        <rect x="171" y="62" width="6" height="8" />
        <rect x="171" y="82" width="6" height="8" />
        <rect x="171" y="102" width="6" height="8" />
        <rect x="171" y="122" width="6" height="8" />
      </g>
      <rect x="152" y="144" width="52" height="5" rx="2" fill="#2b44b0" />
      <path d="M160 149 L168 152 L156 155 L168 158 L160 160" fill="none" stroke="#ec9612" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M196 149 L204 152 L192 155 L204 158 L196 160" fill="none" stroke="#ec9612" strokeWidth="3.5" strokeLinejoin="round" />
    </svg>
  );
}
