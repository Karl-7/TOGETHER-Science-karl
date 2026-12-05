// Drafting assistant: a bounded job. The teacher describes an investigation; the proposal arrives as a
// diff against the current draft, is checked by the compiler before anything is accepted, and each
// section is accepted or skipped on its own. Accepted changes can be undone. Without the assistant,
// every part of the experiment can still be built by hand.
import { useEffect, useState } from 'react';
import { stringify } from 'yaml';
import { ExperimentManifest as ManifestSchema } from '@together/protocol';
import type { ModuleDescriptor, StationProfile } from '@together/protocol';
import { Button, Field, TextArea } from '../design';
import { useT } from '../i18n';
import { compiler } from './compat';
import { studioMessages } from './messages';
import { acceptSection, changedSections, sectionSlice, type Manifest, type SectionId } from './model';
import { compileOnce, errorCount, type CheckState } from './useCompile';
import { StatusSummary } from './ValidationPanel';

interface Proposal {
  manifest: Manifest;
  rationale: string;
  questions: string[];
  check: CheckState;
  pending: SectionId[];
}

const PROTOCOL: SectionId[] = ['apparatus', 'procedure', 'measurement', 'analysis'];

export function AssistPanel({ m, onAccept, ctx, intent, setIntent, askToken }: {
  m: Manifest;
  /** Applies accepted sections (the page keeps an undo step). */
  onAccept: (next: Manifest) => void;
  ctx: { station?: StationProfile; registry: ModuleDescriptor[] };
  intent: string;
  setIntent: (s: string) => void;
  /** Changing this number asks the assistant right away (used by the "Describe" start point). */
  askToken: number;
}) {
  const t = useT(studioMessages);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; reformulate?: boolean }>();
  const [proposal, setProposal] = useState<Proposal>();
  const [open, setOpen] = useState<SectionId>();

  useEffect(() => {
    if (askToken > 0 && intent.trim().length >= 8) void ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askToken]);

  async function ask() {
    setBusy(true);
    setNotice(undefined);
    setProposal(undefined);
    try {
      const res = await fetch('/api/author', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          intent,
          ...(ctx.station ? { station: ctx.station } : {}),
          ...(m.variables.length && ManifestSchema.safeParse(m).success ? { base: m } : {}),
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        // Declined or impossible requests get help to rephrase; outages say the manual path still works.
        const declined = body.error === 'authoring-declined' || body.error === 'manifest-invalid' || body.error === 'authoring-incomplete' || body.error === 'invalid-request';
        if (declined) setNotice({ text: body.message ?? t('assist.declined'), reformulate: true });
        else setNotice({ text: t('assist.unavailable') });
        return;
      }
      const body = (await res.json()) as { manifest?: unknown; rationale?: string; questions?: string[] };
      const parsed = compiler.parseManifest ? compiler.parseManifest(body.manifest) : (() => {
        const r = ManifestSchema.safeParse(body.manifest);
        return r.success ? { manifest: r.data, diagnostics: [] } : { manifest: undefined, diagnostics: [] };
      })();
      if (!parsed.manifest) {
        setNotice({ text: t('assist.invalid'), reformulate: true });
        return;
      }
      const next: Manifest = { ...parsed.manifest, provenance: { ...parsed.manifest.provenance, createdWith: 'studio-ai-assisted' } };
      const check = await compileOnce(next, ctx);
      const pending = changedSections(m, next);
      if (!pending.length) {
        setNotice({ text: t('assist.noChange') });
        return;
      }
      setProposal({ manifest: next, rationale: body.rationale ?? '', questions: body.questions ?? [], check, pending });
    } catch {
      setNotice({ text: t('assist.unavailable') });
    } finally {
      setBusy(false);
    }
  }

  function accept(ids: SectionId[]) {
    if (!proposal) return;
    let next = m;
    for (const id of ids) next = acceptSection(next, proposal.manifest, id);
    next = { ...next, provenance: { ...next.provenance, createdWith: 'studio-ai-assisted' } };
    // Accepting the question also carries the proposed id so the draft is a distinct experiment.
    if (ids.includes('question')) next = { ...next, id: proposal.manifest.id };
    onAccept(next);
    const pending = proposal.pending.filter((p) => !ids.includes(p));
    setProposal(pending.length ? { ...proposal, pending } : undefined);
  }

  const skip = (id: SectionId) => {
    if (!proposal) return;
    const pending = proposal.pending.filter((p) => p !== id);
    setProposal(pending.length ? { ...proposal, pending } : undefined);
  };

  return (
    <section className="st-panel" aria-label={t('view.assist')}>
      <p className="st-note">{t('assist.intro')}</p>
      <Field label={t('assist.label')}>
        <TextArea rows={3} value={intent} placeholder={t('assist.placeholder')} onChange={(e) => setIntent(e.target.value)} />
      </Field>
      <Button variant="primary" disabled={busy || intent.trim().length < 8} onClick={ask}>
        {busy ? t('assist.drafting') : t('assist.propose')}
      </Button>
      {notice && (
        <div className="st-notice" role="status">
          <p>{notice.text}</p>
          {notice.reformulate && (
            <>
              <p className="st-hint">{t('assist.tryTitle')}</p>
              <ul className="st-tips">
                <li>{t('assist.tip1')}</li>
                <li>{t('assist.tip2')}</li>
                <li>{t('assist.tip3')}</li>
              </ul>
            </>
          )}
        </div>
      )}
      {proposal && (
        <div className="st-proposal">
          {proposal.rationale && <p>{proposal.rationale}</p>}
          {proposal.questions.length > 0 && (
            <>
              <h3 className="st-group">{t('assist.questions')}</h3>
              <ul>{proposal.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
            </>
          )}
          <h3 className="st-group">{t('assist.ifAccepted')}</h3>
          <StatusSummary state={proposal.check} />
          {errorCount(proposal.check) > 0 && <p className="st-note">{t('assist.fixAfter')}</p>}
          {proposal.pending.length > 1 && (
            <Button size="sm" onClick={() => accept(proposal.pending)}>{t('assist.acceptAll')}</Button>
          )}
          <ul className="st-diff">
            {proposal.pending.map((id) => {
              const protocol = PROTOCOL.includes(id);
              return (
                <li key={id} className={protocol ? 'st-diff-protocol' : 'st-diff-content'}>
                  <div className="st-diff-head">
                    <strong>{t(`section.${id}`)}</strong>
                    <span className="st-chip">{protocol ? t('assist.method') : t('assist.wording')}</span>
                  </div>
                  <button type="button" className="st-link" aria-expanded={open === id} onClick={() => setOpen(open === id ? undefined : id)}>
                    {open === id ? t('assist.hide') : t('assist.compare')}
                  </button>
                  {open === id && (
                    <div className="st-compare">
                      <div>
                        <h4>{t('assist.current')}</h4>
                        <pre tabIndex={0} aria-label={t('assist.current')}>{stringify(sectionSlice(m, id))}</pre>
                      </div>
                      <div>
                        <h4>{t('assist.proposed')}</h4>
                        <pre tabIndex={0} aria-label={t('assist.proposed')}>{stringify(sectionSlice(proposal.manifest, id))}</pre>
                      </div>
                    </div>
                  )}
                  <div className="st-row">
                    <Button size="sm" variant="primary" onClick={() => accept([id])}>{t('assist.accept')}</Button>
                    <Button size="sm" variant="quiet" onClick={() => skip(id)}>{t('assist.skip')}</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
