/** The "why" picture: red, green and blue light overlapping on a dark screen, where the overlaps make yellow, cyan, magenta and white. */
export function Picture() {
  const light = { mixBlendMode: 'screen' } as const;
  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="Red, green and blue light circles overlap to make yellow, cyan, magenta and white" width="100%" style={{ maxHeight: 240 }}>
      <rect width="240" height="180" rx="16" fill="#15171c" />
      <circle cx="92" cy="72" r="44" fill="#ff3b3b" style={light} />
      <circle cx="148" cy="72" r="44" fill="#32c54a" style={light} />
      <circle cx="120" cy="120" r="44" fill="#2684ee" style={light} />
    </svg>
  );
}
