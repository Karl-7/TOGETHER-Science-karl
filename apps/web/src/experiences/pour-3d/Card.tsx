// Looping mini version for course cards: the vial tips, a stream falls and the dye in the flask turns red.
import '../_friend3d/card.css';

export default function Card({ playing }: { playing: boolean }) {
  return (
    <svg className="f3d-card" viewBox="0 0 240 180" preserveAspectRatio="xMidYMid slice" data-playing={playing} aria-hidden="true">
      <g className="vial">
        <rect x="56" y="30" width="28" height="70" rx="6" fill="#dbe6ff" fillOpacity=".2" stroke="#8fa3ff" strokeWidth="2" />
        <rect x="59" y="58" width="22" height="39" rx="4" fill="#ffc21a" />
      </g>
      <path className="stream" d="M84 82 Q112 100 128 124" fill="none" stroke="#ffc21a" strokeWidth="3" strokeLinecap="round" />
      <path d="M118 96 V120 L98 156 Q96 162 104 162 H152 Q160 162 158 156 L138 120 V96" fill="#dbe6ff" fillOpacity=".12" stroke="#8fa3ff" strokeWidth="2" strokeLinejoin="round" />
      <path className="dye" d="M105 146 H151 L158 156 Q160 162 152 162 H104 Q96 162 98 156 Z" fill="#ffc21a" />
    </svg>
  );
}
