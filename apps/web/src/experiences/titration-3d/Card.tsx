// Looping mini version for course cards: a drop falls from the burette and the flask blushes pink.
import '../_friend3d/card.css';
import './titration.css';

export default function Card({ playing }: { playing: boolean }) {
  return (
    <svg className="f3d-card" viewBox="0 0 240 180" preserveAspectRatio="xMidYMid slice" data-playing={playing} aria-hidden="true">
      <rect x="114" y="6" width="12" height="80" rx="3" fill="#dbe6ff" fillOpacity=".15" stroke="#8fa3ff" strokeWidth="2" />
      <rect x="116" y="30" width="8" height="54" fill="#dbe6ff" fillOpacity=".35" />
      <path d="M116 86 L124 86 L121 100 L119 100 Z" fill="#8fa3ff" />
      <circle className="titr-card-drop" cx="120" cy="104" r="3" fill="#dbe6ff" />
      <path d="M110 112 V128 L84 160 Q82 166 90 166 H150 Q158 166 156 160 L130 128 V112" fill="#dbe6ff" fillOpacity=".12" stroke="#8fa3ff" strokeWidth="2" strokeLinejoin="round" />
      <path className="titr-card-pink" d="M92 150 H148 L156 160 Q158 166 150 166 H90 Q82 166 84 160 Z" fill="#ffb3d6" />
    </svg>
  );
}
