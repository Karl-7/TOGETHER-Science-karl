/** The "why" picture: a bat sends out sound rings, and they return as echoes from a moth. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A bat sends out sound rings that bounce back as echoes from a moth" width="100%" style={{ maxHeight: 240 }}>
      <g fill="none" strokeWidth="4" strokeLinecap="round">
        <path d="M79.3 77.1 A20 20 0 0 1 79.3 102.9" stroke="#7048e8" />
        <path d="M90 68.1 A34 34 0 0 1 90 111.9" stroke="#7048e8" />
        <path d="M100.8 59.1 A48 48 0 0 1 100.8 120.9" stroke="#7048e8" />
        <path d="M194.7 77.1 A20 20 0 0 0 194.7 102.9" stroke="#2684ee" />
        <path d="M184 68.1 A34 34 0 0 0 184 111.9" stroke="#2684ee" />
        <path d="M173.2 59.1 A48 48 0 0 0 173.2 120.9" stroke="#2684ee" />
      </g>
      <g fill="#2a2118">
        <path d="M46 86 L16 68 L24 96 Z" />
        <path d="M52 86 L72 68 L70 96 Z" />
        <path d="M42 80 L40 64 L50 76 Z" />
        <path d="M56 80 L60 64 L62 76 Z" />
        <ellipse cx="54" cy="90" rx="14" ry="12" />
      </g>
      <circle cx="58" cy="86" r="2.5" fill="#fff" />
      <g fill="#ffd43b">
        <ellipse cx="200" cy="82" rx="10" ry="7" />
        <ellipse cx="200" cy="98" rx="10" ry="7" />
        <ellipse cx="220" cy="82" rx="10" ry="7" />
        <ellipse cx="220" cy="98" rx="10" ry="7" />
      </g>
      <ellipse cx="210" cy="90" rx="4" ry="12" fill="#2a2118" />
    </svg>
  );
}
