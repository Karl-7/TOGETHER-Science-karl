// Studio: a teacher turns an idea into a runnable experiment. Six sections grouped by teaching intent,
// live checks shown at the field they concern, a working draft that saves itself, undo for applied
// repairs and assistant changes, preview in the Lab and a local package to share.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Undo2 } from 'lucide-react';
import type { CompilerDiagnostic, Remedy } from '@together/protocol';
import { Button, ButtonLink, IconButton, Segmented, Sheet, useCompact } from '../design';
import { useT } from '../i18n';
import { useStation } from '../state';
import { AssistPanel } from './AssistPanel';
import { availableChannels, listOperators, REGISTRY, sceneTemplateIds, siblingsReady } from './compat';
import { loadDraft, rehearsalUrl, saveDraft } from './drafts';
import { Issues, Placement } from './fields';
import { studioMessages } from './messages';
import { SECTIONS, applyPatch, blankManifest, placePath, sectionOfPath, type Manifest, type SectionId } from './model';
import { PublishPanel } from './PublishPanel';
import { SECTION_EDITORS, type SectionCtx } from './sections';
import { fetchManifest, fork, StartPanel } from './StartPanel';
import { canPublish, useCompile } from './useCompile';
import { statusShort, ValidationPanel } from './ValidationPanel';
import { YamlPanel } from './YamlPanel';
import './studio.css';

type Panel = 'checks' | 'assist' | 'publish';
type View = 'edit' | Panel;
type SaveState = { kind: 'saved'; at: Date } | { kind: 'unsaved' } | { kind: 'failed' } | { kind: 'new' };

interface UndoStep { manifest: Manifest; label: string }

/** Every element in the section that edits a manifest path. */
function renderedPaths(root: HTMLElement | null): string[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>('[data-path]')].map((el) => el.dataset.path!).filter(Boolean);
}

/** Focus the control for a path: open any folded detail around it, scroll it into view, focus it. */
function focusPath(root: HTMLElement | null, path: string) {
  if (!root) return;
  const target = placePath(path, renderedPaths(root));
  const el = target === undefined ? root : root.querySelector<HTMLElement>(`[data-path="${CSS.escape(target)}"]`) ?? root;
  for (let d = el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
  const control = el.matches('input, select, textarea, button') ? el : (el.querySelector<HTMLElement>('input:not([type="hidden"]), select, textarea') ?? el.querySelector<HTMLElement>('button'));
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  (control ?? el).focus({ preventScroll: true });
  el.classList.add('st-flash');
  setTimeout(() => el.classList.remove('st-flash'), 1600);
}

export default function StudioPage() {
  const t = useT(studioMessages);
  const { experimentId } = useParams();
  const navigate = useNavigate();
  const compact = useCompact();
  const station = useStation((s) => s.profile) ?? undefined;
  const [m, setM] = useState<Manifest | undefined>(() => (experimentId ? loadDraft(experimentId)?.manifest : undefined));
  const [save, setSave] = useState<SaveState>(() => {
    const d = experimentId ? loadDraft(experimentId) : undefined;
    return d ? { kind: 'saved', at: new Date(d.savedAt) } : { kind: 'new' };
  });
  const [note, setNote] = useState<string>();
  const [history, setHistory] = useState<UndoStep[]>([]);
  const [section, setSection] = useState<SectionId>('question');
  const [panel, setPanel] = useState<Panel>('checks');
  const [view, setView] = useState<View>('edit');
  const [intent, setIntent] = useState('');
  const [askToken, setAskToken] = useState(0);
  const [showYaml, setShowYaml] = useState(false);
  const [yamlDirty, setYamlDirty] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const savedId = useRef<string | undefined>(m?.id);
  const editorRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);

  const [loaded, setLoaded] = useState(false);
  useEffect(() => void siblingsReady.then(() => setLoaded(true)), []);
  // A new context object once modules load makes the checker run again on the same draft.
  const ctx = useMemo(() => ({ station, registry: REGISTRY, loaded }), [station, loaded]);
  const check = useCompile(m, ctx);
  const sectionCtx = useMemo<SectionCtx>(() => {
    const ch = availableChannels(station, REGISTRY);
    return { channels: ch.channels, channelsFrom: ch.from, operators: listOperators(), scenes: sceneTemplateIds() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station, loaded]);

  // A route id with no local draft is a library experiment: fork it into a new draft.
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

  // Autosave shortly after each change and keep the address in step with the draft id.
  const flush = useCallback((draft: Manifest) => {
    const ok = saveDraft(draft, savedId.current);
    setSave(ok ? { kind: 'saved', at: new Date() } : { kind: 'failed' });
    if (ok && savedId.current !== draft.id) navigate(`/studio/${encodeURIComponent(draft.id)}`, { replace: true });
    if (ok) savedId.current = draft.id;
  }, [navigate]);
  useEffect(() => {
    if (!m || save.kind !== 'unsaved') return;
    const timer = setTimeout(() => flush(m), 600);
    return () => clearTimeout(timer);
  }, [m, save.kind, flush]);

  // Warn before leaving with changes this browser has not stored yet.
  const unsaved = save.kind === 'unsaved' || save.kind === 'failed' || yamlDirty;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // Ctrl/Cmd+S saves now.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && m) {
        e.preventDefault();
        flush(m);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [m, flush]);

  const update = useCallback((fn: (d: Manifest) => void) => {
    setM((cur) => {
      if (!cur) return cur;
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    setSave({ kind: 'unsaved' });
  }, []);

  /** A discrete change the teacher can undo (a repair, assistant changes, a manifest edit). */
  const replace = useCallback((next: Manifest, label: string) => {
    setM((cur) => {
      if (cur) setHistory((h) => [...h.slice(-19), { manifest: cur, label }]);
      return next;
    });
    setSave({ kind: 'unsaved' });
  }, []);

  function undo() {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setM(last.manifest);
    setSave({ kind: 'unsaved' });
  }

  function start(next: Manifest, message?: string) {
    setM(next);
    setHistory([]);
    setSection('question');
    setView('edit');
    setNote(message);
    savedId.current = undefined;
    setSave({ kind: 'unsaved' });
  }

  function applyRemedy(r: Remedy): string | undefined {
    if (!m || !r.patch?.length) return t('remedy.nothing');
    try {
      replace(applyPatch(m, r.patch), t('undo.repair'));
      return undefined;
    } catch (e) {
      return (e as Error).message;
    }
  }

  function goTo(s: SectionId, path?: string) {
    setShowYaml(false);
    setSection(s);
    setView('edit');
    setSectionsOpen(false);
    pendingFocus.current = path ?? null;
    if (!path) requestAnimationFrame(() => editorRef.current?.querySelector<HTMLElement>('h2')?.focus());
  }

  function jump(d: CompilerDiagnostic) {
    if (!m) return;
    const s = sectionOfPath(m, d.path);
    if (s) goTo(s, d.path);
  }

  // After a jump, focus the field once the section has rendered.
  useEffect(() => {
    const path = pendingFocus.current;
    if (path === null || view !== 'edit') return;
    pendingFocus.current = null;
    requestAnimationFrame(() => focusPath(editorRef.current, path));
  });

  // Phones: keep the field being typed in visible above the on-screen keyboard.
  useEffect(() => {
    if (!compact) return;
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (!el.matches?.('input, textarea, select')) return;
      setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [compact]);

  // Which rendered field shows which diagnostic (errors and warnings only; notes stay in Checks).
  const [paths, setPaths] = useState<string[]>([]);
  useLayoutEffect(() => {
    const next = renderedPaths(editorRef.current);
    if (next.join('\n') !== paths.join('\n')) setPaths(next);
  });
  const placement = useMemo(() => {
    const placed = new Map<string, CompilerDiagnostic[]>();
    const loose: CompilerDiagnostic[] = [];
    for (const d of check.diagnostics) {
      if (d.severity !== 'error' && d.severity !== 'warning') continue;
      if (!m || sectionOfPath(m, d.path) !== section) continue;
      const at = placePath(d.path, paths);
      if (at === undefined) loose.push(d);
      else placed.set(at, [...(placed.get(at) ?? []), d]);
    }
    return { placed, loose };
  }, [check.diagnostics, paths, m, section]);

  const issuesBySection = useMemo(() => {
    const out = new Map<SectionId, number>();
    if (!m) return out;
    for (const d of check.diagnostics) {
      if (d.severity !== 'error') continue;
      const s = sectionOfPath(m, d.path);
      if (s) out.set(s, (out.get(s) ?? 0) + 1);
    }
    return out;
  }, [check.diagnostics, m]);

  if (!m) {
    return (
      <main className="st-page shell-page">
        <h1>{t('page.title')}</h1>
        <StartPanel
          onStart={start}
          onDescribe={(text) => {
            start(blankManifest());
            setIntent(text);
            setPanel('assist');
            setView('assist');
            setAskToken((n) => n + 1);
          }}
        />
      </main>
    );
  }

  const idx = SECTIONS.indexOf(section);
  const prev = SECTIONS[idx - 1];
  const next = SECTIONS[idx + 1];
  const Editor = SECTION_EDITORS[section];
  const errors = check.diagnostics.filter((d) => d.severity === 'error').length;
  const short = statusShort(check, t);
  const ok = canPublish(check);
  const lastUndo = history.at(-1);
  const saveText =
    save.kind === 'saved' ? t('draft.saved', { time: save.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })
    : save.kind === 'failed' ? t('draft.failed')
    : t('draft.unsaved');

  const sectionLabel = (s: SectionId) => {
    const n = issuesBySection.get(s);
    return n ? `${t(`section.${s}`)} (${t('issues.count', { n })})` : t(`section.${s}`);
  };

  const sectionNav = (
    <nav className="st-nav" aria-label={t('nav.sections')}>
      <ol>
        {SECTIONS.map((s, i) => {
          const n = issuesBySection.get(s);
          return (
            <li key={s}>
              <button type="button" aria-current={s === section && !showYaml ? 'step' : undefined} onClick={() => goTo(s)}>
                <span className="st-num" aria-hidden="true">{i + 1}</span>
                <span className="st-nav-title">{t(`section.${s}`)}</span>
                {n ? <span className="st-count st-count-bad" aria-label={t('issues.count', { n })}>{n}</span> : null}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );

  const editor = showYaml ? (
    <YamlPanel m={m} onApply={(nm) => replace(nm, t('undo.yaml'))} onDirty={setYamlDirty} />
  ) : (
    <Placement.Provider value={{ placed: placement.placed, apply: applyRemedy }}>
      <section className="st-section" aria-labelledby="st-section-title">
        <header className="st-section-head">
          <h2 id="st-section-title" tabIndex={-1}>{t(`section.${section}`)}</h2>
          <p className="st-note">{t(`sectionHint.${section}`)}</p>
        </header>
        {placement.loose.length > 0 && (
          <div className="st-loose">
            {[...new Set(placement.loose.map((d) => d.path))].map((p) => (
              <Issues key={p} path={p} />
            ))}
          </div>
        )}
        <Editor m={m} update={update} ctx={sectionCtx} />
        <footer className="st-section-foot">
          {prev ? <Button variant="quiet" icon={<ChevronLeft size={16} />} onClick={() => goTo(prev)}>{t(`section.${prev}`)}</Button> : <span />}
          {next && <Button iconEnd={<ChevronRight size={16} />} onClick={() => goTo(next)}>{t('action.next', { section: t(`section.${next}`) })}</Button>}
        </footer>
      </section>
    </Placement.Provider>
  );

  // Loose diagnostics need their own Placement entries to render through <Issues>.
  for (const d of placement.loose) placement.placed.set(d.path, [...(placement.placed.get(d.path) ?? []).filter((x) => x !== d), d]);

  const panels = (
    <>
      <div hidden={(compact ? view : panel) !== 'checks'}>
        <ValidationPanel state={check} m={m} onApply={applyRemedy} onJump={jump} />
      </div>
      <div hidden={(compact ? view : panel) !== 'assist'}>
        <AssistPanel m={m} onAccept={(nm) => replace(nm, t('undo.assist'))} ctx={ctx} intent={intent} setIntent={setIntent} askToken={askToken} />
      </div>
      <div hidden={(compact ? view : panel) !== 'publish'}>
        <PublishPanel m={m} state={check} onChange={(nm) => { setM(nm); setSave({ kind: 'unsaved' }); }} onJump={jump} />
      </div>
    </>
  );

  return (
    <main className={compact ? 'st-page st-compact shell-page' : 'st-page shell-page'}>
      <header className="st-head">
        <div className="st-head-text">
          <h1>{m.title || t('draft.untitled')}</h1>
          <p className="st-draft-line">
            <span>{t('draft.local')}</span>
            <span aria-hidden="true"> · </span>
            <span role="status" className={unsaved ? 'st-unsaved' : undefined}>{saveText}</span>
            {m.provenance.parent && (
              <>
                <span aria-hidden="true"> · </span>
                <span>{t('draft.from', { id: m.provenance.parent.id, version: m.provenance.parent.version })}</span>
              </>
            )}
          </p>
          {note && <p className="st-note" role="status">{note}</p>}
        </div>
        <div className="st-head-actions">
          {lastUndo && (
            <Button size="sm" variant="quiet" icon={<Undo2 size={16} />} onClick={undo}>
              {t('action.undo', { what: lastUndo.label })}
            </Button>
          )}
          <Button size="sm" variant="quiet" aria-pressed={showYaml} onClick={() => { setShowYaml((v) => !v); setView('edit'); }}>
            {showYaml ? t('action.hideYaml') : t('action.yaml')}
          </Button>
          <Button size="sm" variant="quiet" onClick={() => { if (m) flush(m); setM(undefined); savedId.current = undefined; setHistory([]); setSave({ kind: 'new' }); navigate('/studio'); }}>
            {t('action.new')}
          </Button>
        </div>
      </header>

      {compact ? (
        <>
          <Segmented<View>
            label={t('view.label')}
            className="st-views"
            value={view}
            onChange={setView}
            options={[
              { value: 'edit', label: t('view.edit') },
              { value: 'checks', label: errors ? `${t('view.checks')} ${errors}` : t('view.checks') },
              { value: 'assist', label: t('view.assistShort') },
              { value: 'publish', label: t('view.publish') },
            ]}
          />
          {view === 'edit' && (
            <>
              {!showYaml && (
                <div className="st-stepper">
                  <IconButton label={prev ? t('action.prev', { section: t(`section.${prev}`) }) : t('nav.first')} icon={<ChevronLeft size={18} />} disabled={!prev} onClick={() => prev && goTo(prev)} />
                  <button type="button" className="st-stepper-current" aria-haspopup="dialog" onClick={() => setSectionsOpen(true)}>
                    <span className="st-stepper-of">{t('nav.of', { n: idx + 1, total: SECTIONS.length })}</span>
                    <span className="st-stepper-title">{sectionLabel(section)}</span>
                  </button>
                  <IconButton label={next ? t('action.next', { section: t(`section.${next}`) }) : t('nav.last')} icon={<ChevronRight size={18} />} disabled={!next} onClick={() => next && goTo(next)} />
                </div>
              )}
              <div className="st-editor" ref={editorRef}>{editor}</div>
            </>
          )}
          {view !== 'edit' && <div className="st-mobile-panel">{panels}</div>}
          <div className="st-dock">
            <button type="button" className={`st-dock-status st-tone-${short.tone}`} onClick={() => setView('checks')}>
              <span className="st-dot" aria-hidden="true" />
              {short.text}
            </button>
            {ok ? (
              <ButtonLink size="sm" variant="primary" to={rehearsalUrl(m.id)} onClick={() => flush(m)}>{t('action.previewShort')}</ButtonLink>
            ) : (
              <Button size="sm" variant="primary" onClick={() => setView('checks')}>{t('action.fix')}</Button>
            )}
          </div>
          <Sheet open={sectionsOpen} onClose={() => setSectionsOpen(false)} title={t('nav.sections')}>
            {sectionNav}
          </Sheet>
        </>
      ) : (
        <div className="st-layout">
          <aside className="st-rail">{sectionNav}</aside>
          <div className="st-editor" ref={editorRef}>{editor}</div>
          <aside className="st-side" aria-label={t('view.label')}>
            <Segmented<Panel>
              label={t('view.label')}
              size="sm"
              value={panel}
              onChange={setPanel}
              options={[
                { value: 'checks', label: t('view.checks') },
                { value: 'assist', label: t('view.assist') },
                { value: 'publish', label: t('view.publish') },
              ]}
            />
            {panels}
          </aside>
        </div>
      )}
    </main>
  );
}
