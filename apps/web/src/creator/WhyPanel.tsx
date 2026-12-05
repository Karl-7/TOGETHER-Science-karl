// The optional explanation for a lab: why it behaves as it does, with facts and their sources.
import { Sheet } from '../design';
import type { LabSpec } from './spec';
import type { LabSource } from './store';

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

export function WhyPanel({ open, onClose, spec, sources = [] }: { open: boolean; onClose: () => void; spec: LabSpec; sources?: LabSource[] }) {
  const extra = sources.filter((s) => !spec.facts.some((f) => f.source === s.url));
  return (
    <Sheet open={open} onClose={onClose} title="Why" description={spec.title} size="md">
      <div className="why-panel">
        {spec.why && <p className="why-panel__text">{spec.why}</p>}
        {spec.facts.length > 0 && (
          <ul className="why-panel__facts">
            {spec.facts.map((f, i) => (
              <li key={i}>
                <p>{f.text}</p>
                {f.source && (
                  <a href={f.source} target="_blank" rel="noopener noreferrer" className="why-panel__src">
                    {host(f.source)}
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
        {extra.length > 0 && (
          <div className="why-panel__more">
            <h3>Sources</h3>
            <ul>
              {extra.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}
