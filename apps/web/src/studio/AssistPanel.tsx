// Authoring assistant: the teacher describes an investigation, the proposal arrives as a diff against
// the current draft, and each block is accepted or skipped on its own. The proposal is compiled at once.
import { useEffect, useState } from 'react';
import { stringify } from 'yaml';
import { ExperimentManifest as ManifestSchema } from '@together/protocol';
import type { ModuleDescriptor, StationProfile } from '@together/protocol';
import { compiler, library } from './compat';
import { BLOCKS, acceptBlock, blockOfPath, blockSlice, changedBlocks, type BlockId, type Manifest } from './model';
import { compileOnce, errorCount, type CheckState } from './useCompile';
import { ReadinessBadge } from './ValidationPanel';

export const UNAVAILABLE = 'Authoring assistant unavailable. You can still build by hand.';

interface Change {
  path: string;
  scope: string;
  text: string;
}

function normalizeChanges(raw: unknown): Change[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { changes?: unknown[] }).changes) ? (raw as { changes: unknown[] }).changes : [];
  return list.map((c) => {
    const r = (c ?? {}) as Record<string, unknown>;
    const path = String(r.path ?? r.pointer ?? '');
    const scope = String(r.scope ?? r.kind ?? 'content');
    const text = String(r.summary ?? r.message ?? r.description ?? `${r.op ?? r.type ?? 'change'} ${path}`);
    return { path, scope, text };
  });
}

interface Proposal {
  manifest: Manifest;
  rationale: string;
  questions: string[];
  check: CheckState;
  changes: Change[];
  pending: BlockId[];
}

export function AssistPanel({ m, onChange, ctx, intent, setIntent, askToken }: {
  m: Manifest;
  onChange: (next: Manifest) => void;
  ctx: { station?: StationProfile; registry: ModuleDescriptor[] };
  intent: string;
  setIntent: (s: string) => void;
  /** Changing this number asks the assistant right away (used by the "Describe" start point). */
  askToken: number;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [proposal, setProposal] = useState<Proposal>();
  const [open, setOpen] = useState<BlockId>();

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
        const msg = res.status >= 500 || res.status === 404 ? undefined : ((await res.json().catch(() => ({}))) as { message?: string }).message;
        setNotice(msg ?? UNAVAILABLE);
        return;
      }
      const body = (await res.json()) as { manifest?: unknown; rationale?: string; questions?: string[] };
      const parsed = compiler.parseManifest ? compiler.parseManifest(body.manifest) : (() => {
        const r = ManifestSchema.safeParse(body.manifest);
        return r.success ? { manifest: r.data, diagnostics: [] } : { manifest: undefined, diagnostics: [] };
      })();
      if (!parsed.manifest) {
        setNotice('The assistant returned something that is not a valid experiment. Try rephrasing.');
        return;
      }
      const next: Manifest = { ...parsed.manifest, provenance: { ...parsed.manifest.provenance, createdWith: 'studio-ai-assisted' } };
      const check = await compileOnce(next, ctx);
      let changes: Change[] = [];
      try {
        changes = library.diffManifests ? normalizeChanges(library.diffManifests(m, next)) : [];
      } catch {
        changes = [];
      }
      setProposal({ manifest: next, rationale: body.rationale ?? '', questions: body.questions ?? [], check, changes, pending: changedBlocks(m, next) });
    } catch {
      setNotice(UNAVAILABLE);
    } finally {
      setBusy(false);
    }
  }

  function accept(ids: BlockId[]) {
    if (!proposal) return;
    let next = m;
    for (const id of ids) next = acceptBlock(next, proposal.manifest, id);
    if (next.provenance.createdWith !== 'studio-ai-assisted') next = { ...next, provenance: { ...next.provenance, createdWith: 'studio-ai-assisted' } };
    // Accepting the question block also carries the proposed id so the draft is a distinct experiment.
    if (ids.includes('question')) next = { ...next, id: proposal.manifest.id };
    onChange(next);
    const pending = proposal.pending.filter((p) => !ids.includes(p));
    setProposal(pending.length ? { ...proposal, pending } : undefined);
  }

  const skip = (id: BlockId) => proposal && setProposal({ ...proposal, pending: proposal.pending.filter((p) => p !== id) });

  return (
    <section className="st-panel" aria-label="Assistant">
      <label className="st-field st-wide">
        <span>Describe what you want students to investigate</span>
        <textarea rows={3} value={intent} placeholder="e.g. Does the ramp height change how fast the car arrives at the sensor?" onChange={(e) => setIntent(e.target.value)} />
      </label>
      <button type="button" className="st-primary" disabled={busy || intent.trim().length < 8} onClick={ask}>
        {busy ? 'Drafting…' : 'Propose changes'}
      </button>
      {notice && <p className="st-note" role="status">{notice}</p>}
      {proposal && (
        <div className="st-proposal">
          {proposal.rationale && <p>{proposal.rationale}</p>}
          {proposal.questions.length > 0 && (
            <>
              <h4>Questions for you</h4>
              <ul>{proposal.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
            </>
          )}
          <div className="st-panel-head">
            <span>If accepted:</span>
            <ReadinessBadge state={proposal.check} />
          </div>
          {proposal.check.diagnostics.filter((d) => d.severity === 'error').slice(0, 4).map((d, i) => (
            <p key={i} className="st-bad">{d.message}</p>
          ))}
          {errorCount(proposal.check) > 4 && <p className="st-note">and {errorCount(proposal.check) - 4} more.</p>}
          {proposal.pending.length > 1 && (
            <button type="button" onClick={() => accept(proposal.pending)}>Accept all</button>
          )}
          <ul className="st-diff">
            {proposal.pending.map((id) => {
              const title = BLOCKS.find((b) => b.id === id)!.title;
              const changes = proposal.changes.filter((c) => blockOfPath(proposal.manifest, c.path) === id || blockOfPath(m, c.path) === id);
              const protocol = changes.some((c) => c.scope !== 'content' && c.scope !== 'visual') || ['measure', 'interpret', 'collect', 'repeat'].includes(id);
              return (
                <li key={id} className={protocol ? 'st-diff-protocol' : 'st-diff-content'}>
                  <div className="st-diff-head">
                    <strong>{title}</strong>
                    <span className="st-chip">{protocol ? 'Method' : 'Wording'}</span>
                  </div>
                  {changes.length > 0 && <ul className="st-changes">{changes.map((c, i) => <li key={i}>{c.text}</li>)}</ul>}
                  <button type="button" className="st-link" aria-expanded={open === id} onClick={() => setOpen(open === id ? undefined : id)}>
                    {open === id ? 'Hide' : 'Compare'}
                  </button>
                  {open === id && (
                    <div className="st-compare">
                      <pre aria-label="Current">{stringify(blockSlice(m, id))}</pre>
                      <pre aria-label="Proposed">{stringify(blockSlice(proposal.manifest, id))}</pre>
                    </div>
                  )}
                  <div className="st-row">
                    <button type="button" className="st-primary" onClick={() => accept([id])}>Accept</button>
                    <button type="button" onClick={() => skip(id)}>Skip</button>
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
