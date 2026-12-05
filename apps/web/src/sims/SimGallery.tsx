// Preview of every registered lab: a grid of live thumbnails, and the chosen lab below.
// Used by the dev harness (src/sims/harness.html); the app shell has its own gallery and lab routes.
import { Suspense, useState } from 'react';
import { SIMS, SIM_ORDER } from './registry';
import './kit/kit.css';

export function SimGallery({ initial }: { initial?: string }) {
  const ids = SIM_ORDER.filter((id) => SIMS[id]);
  const [active, setActive] = useState<string | undefined>(initial && SIMS[initial] ? initial : undefined);
  const entry = active ? SIMS[active] : undefined;
  if (entry) {
    const Lab = entry.Lab;
    return (
      <div style={{ padding: 'var(--gutter)' }}>
        <button type="button" className="sk-btn" onClick={() => setActive(undefined)} style={{ marginBottom: 16 }}>
          All labs
        </button>
        <Suspense fallback={null}>
          <Lab />
        </Suspense>
      </div>
    );
  }
  return (
    <div style={{ padding: 'var(--gutter)', display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
      {ids.map((id) => {
        const s = SIMS[id]!;
        const Thumb = s.Thumb;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setActive(id)}
            style={{ all: 'unset', cursor: 'pointer', display: 'grid', gap: 8, borderRadius: 16, overflow: 'hidden', background: 'var(--surface)', boxShadow: 'inset 0 0 0 1px var(--line)' }}
          >
            <div style={{ aspectRatio: '16 / 10', background: 'var(--sim-paper)' }}>
              <Thumb playing />
            </div>
            <span style={{ padding: '0 14px 14px', fontWeight: 600, fontSize: 17, color: 'var(--ink)' }}>{s.title}</span>
          </button>
        );
      })}
    </div>
  );
}
