/** The "why" picture: a plant with roots in wet soil, and water rising from the roots up the stem. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="Roots in wet soil draw water up the stem to the leaves" width="100%" style={{ maxHeight: 240 }}>
      <rect x="10" y="100" width="220" height="70" rx="10" fill="#fff0e0" />
      <g fill="#2684ee">
        <circle cx="46" cy="132" r="6" />
        <circle cx="70" cy="150" r="6" />
        <circle cx="180" cy="128" r="6" />
        <circle cx="196" cy="150" r="6" />
        <circle cx="150" cy="146" r="6" />
      </g>
      <g fill="none" stroke="#8a3b00" strokeWidth="4" strokeLinecap="round">
        <path d="M120 100 V128 M120 118 L98 140 M120 118 L142 140 M120 128 L104 158 M120 128 L136 158" />
      </g>
      <path d="M120 100 V40" fill="none" stroke="#56c446" strokeWidth="7" strokeLinecap="round" />
      <ellipse cx="98" cy="60" rx="18" ry="9" transform="rotate(-30 98 60)" fill="#56c446" />
      <ellipse cx="142" cy="50" rx="18" ry="9" transform="rotate(30 142 50)" fill="#56c446" />
      <g fill="none" stroke="#2684ee" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M134 96 V70 M128 77 L134 70 L140 77" />
        <path d="M108 92 V66 M102 73 L108 66 L114 73" />
      </g>
      <g fill="#2684ee">
        <circle cx="134" cy="84" r="4" />
        <circle cx="108" cy="82" r="4" />
      </g>
    </svg>
  );
}
