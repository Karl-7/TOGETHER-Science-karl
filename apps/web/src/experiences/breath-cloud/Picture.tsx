/** The "why" picture: breath from a person in a room drifts out of an open window, leaving the air clear. */
export function Picture() {
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="A breath cloud drifts from a person in a room out through an open window" width="100%" style={{ maxHeight: 240 }}>
      <rect width="240" height="180" rx="12" fill="#eef2fb" />
      <rect x="20" y="30" width="140" height="130" fill="#ffffff" stroke="#7c93ff" strokeWidth="4" />
      <rect x="140" y="60" width="20" height="50" fill="#aebcff" />
      <path d="M160 60 L186 48 L186 108 L160 110 Z" fill="#7c93ff" />
      <circle cx="50" cy="96" r="10" fill="#ff9248" />
      <path d="M36 160 V124 Q36 112 50 112 Q64 112 64 124 V160 Z" fill="#3b5bdb" />
      <g fill="#ffffff" stroke="#9ad8ff" strokeWidth="3">
        <circle cx="72" cy="98" r="9" />
        <circle cx="92" cy="90" r="11" />
        <circle cx="116" cy="84" r="10" />
        <circle cx="200" cy="82" r="13" />
        <circle cx="214" cy="74" r="15" />
        <circle cx="224" cy="92" r="12" />
        <circle cx="202" cy="98" r="10" />
      </g>
    </svg>
  );
}
