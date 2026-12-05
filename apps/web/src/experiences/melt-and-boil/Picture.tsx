/** The "why" picture: a heating curve with flat steps where the ice melts and where the water boils. */
export function Picture() {
  const axis = '#5b6573';
  return (
    <svg viewBox="0 0 330 170" role="img" aria-label="Heating curve: temperature rises, holds flat at 0 degrees while melting, rises again, and holds flat at 100 degrees while boiling" width="100%" style={{ maxHeight: 220 }}>
      <g stroke={axis} strokeWidth="1.5" fill="none">
        <path d="M40 14 V146 H318" />
        <path d="M40 112 H318 M40 40 H318" strokeDasharray="4 4" opacity="0.45" />
      </g>
      <path d="M40 132 L70 112 L140 112 L200 40 L300 40" fill="none" stroke="#d6332a" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
      <g fill={axis} fontSize="12" fontFamily="system-ui, sans-serif">
        <text x="34" y="116" textAnchor="end">0°</text>
        <text x="34" y="44" textAnchor="end">100°</text>
        <text x="105" y="104" textAnchor="middle">melting</text>
        <text x="250" y="32" textAnchor="middle">boiling</text>
        <text x="318" y="162" textAnchor="end">heat added</text>
      </g>
    </svg>
  );
}
