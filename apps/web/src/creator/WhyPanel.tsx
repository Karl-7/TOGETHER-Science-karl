// The optional explanation for a lab: why it behaves as it does, with facts and their sources.
import { Sheet } from '../design';
import { useT } from '../i18n';
import { creatorMessages } from './messages';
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
  const t = useT(creatorMessages);
  const extra = sources.filter((s) => !s.url || !spec.facts.some((f) => f.source === s.url));
  const steps = spec.textbook?.steps ?? [];
  return (
    <Sheet open={open} onClose={onClose} title={t('action.why')} size="md">
      <div className="why-panel">
        {spec.why && <p className="why-panel__text">{spec.why}</p>}
        {steps.length > 0 && (
          <div className="why-panel__more">
            <h3>{t('details.steps')}</h3>
            <ol>
              {steps.map((s, i) => (
                <li key={i}>{s.text}</li>
              ))}
            </ol>
          </div>
        )}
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
            <h3>{t('details.sources')}</h3>
            <ul>
              {extra.map((s) => (
                <li key={s.url || s.title}>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer">
                      {s.title}
                    </a>
                  ) : (
                    s.title
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}
