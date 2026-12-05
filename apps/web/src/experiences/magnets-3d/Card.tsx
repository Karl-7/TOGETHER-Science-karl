// Looping mini version for course cards: two magnets glide together and their field brightens.
import '../_friend3d/card.css';

export default function Card({ playing }: { playing: boolean }) {
  return (
    <svg className="f3d-card" viewBox="0 0 240 180" preserveAspectRatio="xMidYMid slice" data-playing={playing} aria-hidden="true">
      <g className="field" fill="none" stroke="#4dffc3" strokeWidth="2" strokeLinecap="round">
        <path d="M112 88 C112 40 128 40 128 88" />
        <path d="M100 88 C100 16 140 16 140 88" />
        <path d="M112 92 C112 140 128 140 128 92" />
        <path d="M100 92 C100 164 140 164 140 92" />
      </g>
      <g className="bar-l">
        <rect x="38" y="76" width="60" height="28" rx="3" fill="#2684ee" />
        <rect x="68" y="76" width="30" height="28" rx="3" fill="#c0262d" />
      </g>
      <g className="bar-r">
        <rect x="142" y="76" width="60" height="28" rx="3" fill="#2684ee" />
        <rect x="172" y="76" width="30" height="28" rx="3" fill="#c0262d" />
      </g>
    </svg>
  );
}
