// Studio: a teacher turns knowledge into a runnable experiment through eight editable blocks,
// with live checks, an optional authoring assistant, rehearsal in the Lab and publishing.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { stringify } from 'yaml';
import type { Remedy } from '@together/protocol';
import { Button, Segmented } from '../design';
import { useStation } from '../state';
import { AssistPanel } from './AssistPanel';
import { BLOCK_EDITORS, type BlockCtx } from './blocks';
import { availableChannels, listOperators, REGISTRY, sceneTemplateIds, siblingsReady } from './compat';
import { loadDraft, saveDraft } from './drafts';
import { BLOCKS, applyPatch, blankManifest, blockOfPath, blockSlice, type BlockId, type Manifest } from './model';
import { exportYaml, PublishPanel } from './PublishPanel';
import { fetchManifest, fork, StartPanel } from './StartPanel';
import { useCompile } from './useCompile';
import { ReadinessBadge, ValidationPanel } from './ValidationPanel';
import './studio.css';

type Tab = 'checks' | 'assist' | 'publish';

function isEmpty(m: Manifest, id: BlockId): boolean {
  const s = blockSlice(m, id) as Record<string, unknown>;
  return Object.values(s).every((v) => v === undefined || v === '' || (Array.isArray(v) && v.length === 0) || (v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x === '' || (Array.isArray(x) && !x.length))));
}

export default function StudioPage() {
  const { experimentId } = useParams();
  const navigate = useNavigate();
  const station = useStation((s) => s.profile) ?? undefined;
  const [m, setM] = useState<Manifest | undefined>(() => (experimentId ? loadDraft(experimentId)?.manifest : undefined));
  const [tab, setTab] = useState<Tab>('checks');
  const [intent, setIntent] = useState('');
  const [askToken, setAskToken] = useState(0);
  const [showYaml, setShowYaml] = useState(false);
  const [open, setOpen] = useState<Set<BlockId>>(() => new Set(BLOCKS.map((b) => b.id)));
  const savedId = useRef<string | undefined>(m?.id);

  const [loaded, setLoaded] = useState(false);
  useEffect(() => void siblingsReady.then(() => setLoaded(true)), []);
  // A new context object once modules load makes the checker run again on the same draft.
  const ctx = useMemo(() => ({ station, registry: REGISTRY, loaded }), [station, loaded]);
  const check = useCompile(m, ctx);
  const blockCtx = useMemo<BlockCtx>(() => {
    const ch = availableChannels(station, REGISTRY);
    return { channels: ch.channels, channelsFrom: ch.from, operators: listOperators(), scenes: sceneTemplateIds() };
  }, [station, loaded]);

  // A route id with no local draft is a library experiment: fork it into a draft.
  useEffect(() => {
    if (!experimentId || m) return;
    let cancelled = false;
    fetchManifest(`/library/${experimentId}.json`)
      .then((lib) => fork(lib, 'Teacher'))
      .then((forked) => !cancelled && start(forked))
      .catch(() => undefined); // stay on the start screen
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experimentId]);

  // Autosave the draft and keep the address in step with its id.
  useEffect(() => {
    if (!m) return;
    const t = setTimeout(() => {
      saveDraft(m, savedId.current);
      if (savedId.current !== m.id) navigate(`/studio/${encodeURIComponent(m.id)}`, { replace: true });
      savedId.current = m.id;
    }, 400);
    return () => clearTimeout(t);
  }, [m, navigate]);

  const update = useCallback((fn: (d: Manifest) => void) => {
    setM((cur) => {
      if (!cur) return cur;
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
  }, []);

  function start(next: Manifest) {
    setM(next);
    setOpen(new Set(BLOCKS.map((b) => b.id)));
  }

  function applyRemedy(r: Remedy): string | undefined {
    if (!m || !r.patch?.length) return 'Nothing to apply';
    try {
      setM(applyPatch(m, r.patch));
      return undefined;
    } catch (e) {
      return (e as Error).message;
    }
  }

  function jump(b: BlockId) {
    setOpen((s) => new Set(s).add(b));
    requestAnimationFrame(() => document.getElementById(`block-${b}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  if (!m) {
    return (
      <main className="st-page shell-page">
        <h1>Studio</h1>
        <StartPanel
          onStart={start}
          onDescribe={(text) => {
            start(blankManifest());
            setIntent(text);
            setTab('assist');
            setAskToken((n) => n + 1);
          }}
        />
      </main>
    );
  }

  const issuesByBlock = new Map<BlockId, number>();
  for (const d of check.diagnostics) {
    if (d.severity !== 'error' && d.severity !== 'warning') continue;
    const b = blockOfPath(m, d.path);
    if (b) issuesByBlock.set(b, (issuesByBlock.get(b) ?? 0) + 1);
  }

  return (
    <main className="st-page shell-page">
      <header className="st-head">
        <div>
          <h1>{m.title || 'Untitled experiment'}</h1>
          {m.provenance.parent && <small>From {m.provenance.parent.id} {m.provenance.parent.version}</small>}
        </div>
        <div className="st-head-actions">
          <Button size="sm" variant="quiet" aria-pressed={showYaml} onClick={() => setShowYaml((v) => !v)}>
            {showYaml ? 'Hide YAML' : 'YAML'}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => { setM(undefined); savedId.current = undefined; navigate('/studio'); }}>
            New
          </Button>
        </div>
      </header>

      {showYaml && (
        <div className="st-yaml-wrap">
          <Button size="sm" onClick={() => exportYaml(m)}>Download YAML</Button>
          <pre className="st-yaml" aria-label="Experiment YAML">{stringify(m)}</pre>
        </div>
      )}

      <div className="st-layout">
        <div className="st-blocks">
          <nav className="st-steps" aria-label="Blocks">
            {BLOCKS.map((b, i) => (
              <button type="button" key={b.id} onClick={() => jump(b.id)} className={issuesByBlock.get(b.id) ? 'st-step st-step-issue' : 'st-step'}>
                {b.title}
                {issuesByBlock.get(b.id) ? <span className="st-count">{issuesByBlock.get(b.id)}</span> : null}
              </button>
            ))}
          </nav>
          {BLOCKS.map((b, i) => {
            const Editor = BLOCK_EDITORS[b.id];
            const isOpen = open.has(b.id);
            return (
              <section key={b.id} id={`block-${b.id}`} className="st-block" aria-labelledby={`block-${b.id}-title`}>
                <button
                  type="button"
                  className="st-block-head"
                  aria-expanded={isOpen}
                  onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(b.id)) n.delete(b.id); else n.add(b.id); return n; })}
                >
                  <span className="st-num">{i + 1}</span>
                  <span id={`block-${b.id}-title`} className="st-block-title">{b.title}</span>
                  <span className="st-block-hint">{isEmpty(m, b.id) ? b.hint : ''}</span>
                  {issuesByBlock.get(b.id) ? <span className="st-count">{issuesByBlock.get(b.id)}</span> : null}
                </button>
                {isOpen && (
                  <div className="st-block-body">
                    <Editor m={m} update={update} ctx={blockCtx} />
                  </div>
                )}
              </section>
            );
          })}
        </div>

        <aside className="st-side">
          <ReadinessBadge state={check} />
          <Segmented<Tab>
            label="Studio panel"
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'checks', label: 'Checks' },
              { value: 'assist', label: 'Assistant' },
              { value: 'publish', label: 'Publish' },
            ]}
          />
          <div hidden={tab !== 'checks'}>
            <ValidationPanel state={check} m={m} onApply={applyRemedy} onJump={jump} />
          </div>
          <div hidden={tab !== 'assist'}>
            <AssistPanel m={m} onChange={setM} ctx={ctx} intent={intent} setIntent={setIntent} askToken={askToken} />
          </div>
          <div hidden={tab !== 'publish'}>
            <PublishPanel m={m} state={check} onChange={setM} />
          </div>
        </aside>
      </div>
    </main>
  );
}
