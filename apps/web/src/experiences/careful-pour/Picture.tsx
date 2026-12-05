/** The "why" picture: three liquids stacked by weight, with the heavy one marked at the bottom. */
export function Picture() {
  return (
    <svg viewBox="0 0 220 180" role="img" aria-label="Syrup sinks, water floats on it, oil floats on top" width="100%" style={{ maxHeight: 240 }}>
      <defs>
        <clipPath id="cpw-clip">
          <path d="M60 20 V140 Q60 160 80 160 H140 Q160 160 160 140 V20 Z" />
        </clipPath>
      </defs>
      <g clipPath="url(#cpw-clip)">
        <rect x="60" y="20" width="100" height="140" fill="#f0f8ff" />
        <rect x="60" y="48" width="100" height="36" fill="#56c446" />
        <rect x="60" y="84" width="100" height="36" fill="#2684ee" />
        <rect x="60" y="120" width="100" height="40" fill="#ec9612" />
        <rect x="66" y="26" width="10" height="120" rx="5" fill="#fff" opacity=".55" />
      </g>
      <path d="M60 20 V140 Q60 160 80 160 H140 Q160 160 160 140 V20" fill="none" stroke="#4f95b9" strokeWidth="5" strokeLinecap="round" />
      <g fill="none" stroke="#2a2118" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M185 52 V76 M176 68 L185 77 L194 68" />
        <path d="M185 124 V100 M176 108 L185 99 L194 108" />
      </g>
    </svg>
  );
}
