// Build a lab by describing it, then shape it by asking for changes. Creators only; others see the plan.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Info, Link2, Undo2 } from 'lucide-react';
import { Sheet } from '../design';
import { LabCanvas, LabPreview } from './engine/LabCanvas';
import { AskBar } from './AskBar';
import { CreatorPitch } from './CreatorPitch';
import { FailureNote } from './FailureNote';
import { Safe } from '../course/Safe';
import { WhyPanel } from './WhyPanel';
import { validateLabSpec, type LabControl, type LabReadout, type LabSpec } from './spec';
import { useCreatorStore, type LabSource } from './store';
import { FEATURED_LABS } from './featured';
import { useConversation } from './useConversation';
import { shareUrl } from './share';
import './creator.css';

export const EXAMPLE_PROMPTS = [
  'The magnetic field between two magnets',
  'A louder sound makes a bigger wave',
  'Planets orbit faster closer to the sun',
];

export default function CreatorPage() {
  const role = useCreatorStore((s) => s.role);
  if (role !== 'creator') {
    return (
      <main className="cr cr--pitch">
        <CreatorPitch />
      </main>
    );
  }
  return <Studio />;
}

export function Studio() {
  const conv = useConversation();
  const [why, setWhy] = useState(false);
  const [details, setDetails] = useState(false);
  const shown = conv.shown;
  const pick = (s: LabSpec) => conv.setSpec(s, [], { undoable: false });
  const edit = (s: LabSpec) => conv.setSpec(s, undefined, { undoable: false });

  return (
    <main className="cr cr--studio">
      {conv.spec && (
        <StudioBar
          spec={conv.spec}
          sources={conv.sources}
          busy={conv.busy}
          canUndo={conv.canUndo}
          onUndo={conv.undo}
          onWhy={conv.spec.why || conv.spec.facts.length > 0 ? () => setWhy(true) : undefined}
          onDetails={() => setDetails(true)}
          onIdChange={(id) => edit({ ...conv.spec!, id })}
        />
      )}
      <div className="cr-stage" data-building={conv.busy || undefined}>
        {shown ? (
          // A half-written draft that cannot be drawn must not take the page down; the finished lab redraws.
          <Safe key={conv.busy ? 'draft' : `lab:${conv.spec?.id ?? ''}`} fallback={<div className="cr-skeleton" aria-hidden="true" />}>
            <LabCanvas spec={shown} />
          </Safe>
        ) : conv.busy ? (
          <div className="cr-skeleton" aria-hidden="true">
            <span className="cr-skeleton__glow" />
          </div>
        ) : (
          <div className="cr-empty">
            <h1 className="cr-empty__title">What do you want to explore?</h1>
          </div>
        )}
        {conv.busy && (
          <div className="cr-buildline" role="status">
            <span className="ask__line" aria-hidden="true" />
            <span>{conv.status || 'Building'}</span>
          </div>
        )}
      </div>

      <div className="cr-dock">
        {conv.failure && (
          <FailureNote failure={conv.failure} onDismiss={conv.dismiss}>
            {conv.failure.kind === 'unavailable' && !conv.spec && <ExamplePicker onPick={pick} />}
          </FailureNote>
        )}
        <AskBar
          size={conv.spec ? 'dock' : 'hero'}
          onAsk={(t) => void conv.ask(t)}
          busy={conv.busy}
          status={conv.status}
          onCancel={conv.cancel}
          placeholder={conv.spec ? 'Ask for a change' : 'Describe the lab you want to build'}
          autoFocus={!conv.spec}
        />
        {!conv.spec && !conv.busy && (
          <ul className="cr-chips" aria-label="Examples">
            {EXAMPLE_PROMPTS.map((p) => (
              <li key={p}>
                <button type="button" className="cr-chip" onClick={() => void conv.ask(p)}>
                  {p}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {conv.spec && (
        <>
          <WhyPanel open={why} onClose={() => setWhy(false)} spec={conv.spec} sources={conv.sources} />
          <Sheet open={details} onClose={() => setDetails(false)} title="Details">
            <Details spec={conv.spec} sources={conv.sources} onChange={edit} />
          </Sheet>
        </>
      )}
    </main>
  );
}

function StudioBar({
  spec, sources, busy, canUndo, onUndo, onWhy, onDetails, onIdChange,
}: {
  spec: LabSpec;
  sources: LabSource[];
  busy: boolean;
  canUndo: boolean;
  onUndo: () => void;
  onWhy?: () => void;
  onDetails: () => void;
  onIdChange: (id: string) => void;
}) {
  const mine = useCreatorStore((s) => s.mine);
  const published = useCreatorStore((s) => s.published);
  const saved = mine.find((l) => l.spec.id === spec.id);
  const isSaved = useMemo(() => !!saved && JSON.stringify(saved.spec) === JSON.stringify(spec), [saved, spec]);
  const sharedId = useCreatorStore((s) => s.remote[spec.id]);
  // Published means on the shared community; a failed attempt leaves the button ready to try again.
  const isPublished = !!sharedId && published.some((p) => p.spec.id === spec.id);
  const [publishing, setPublishing] = useState(false);
  const [pubNote, setPubNote] = useState('');
  const check = useMemo(() => validateLabSpec(spec), [spec]);

  const save = (): string | null => {
    if (!check.ok) return null;
    const id = useCreatorStore.getState().saveLab(check.spec, sources);
    if (id !== spec.id) onIdChange(id);
    return id;
  };
  const publish = async () => {
    const id = save();
    if (!id) return;
    setPublishing(true);
    setPubNote('');
    const r = await useCreatorStore.getState().publishShared(id);
    setPublishing(false);
    if (!r.ok) setPubNote(r.message);
  };

  return (
    <div className="cr-top">
      <h1 className="cr-top__title">{spec.title || 'Untitled lab'}</h1>
      <div className="cr-top__tools">
        {onWhy && (
          <button type="button" className="lp-round" aria-label="Why" title="Why" onClick={onWhy}>
            <Info size={20} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="lp-round" aria-label="Undo" title="Undo" disabled={!canUndo} onClick={onUndo}>
          <Undo2 size={20} aria-hidden="true" />
        </button>
        <button type="button" className="cr-btn cr-btn--quiet" onClick={onDetails} aria-invalid={!check.ok || undefined}>
          Details
        </button>
        <button type="button" className="cr-btn cr-btn--secondary" disabled={busy || !check.ok || isSaved} onClick={() => save()}>
          {isSaved ? 'Saved' : 'Save'}
        </button>
        <button type="button" className="cr-btn cr-btn--primary" disabled={busy || publishing || !check.ok || (isPublished && isSaved)} onClick={() => void publish()}>
          {publishing ? 'Publishing' : isPublished ? (isSaved ? 'Published' : 'Update') : 'Publish'}
        </button>
      </div>
      {pubNote && (
        <p className="cr-top__note" role="alert">
          {pubNote}
        </p>
      )}
    </div>
  );
}

function ExamplePicker({ onPick }: { onPick: (s: LabSpec) => void }) {
  return (
    <ul className="cr-exgrid">
      {FEATURED_LABS.map((l) => (
        <li key={l.id}>
          <button type="button" className="cr-excard" onClick={() => onPick(l)}>
            <span className="cr-excard__art">
              <LabPreview spec={l} />
            </span>
            <span className="cr-excard__title">{l.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Details({ spec, sources, onChange }: { spec: LabSpec; sources: { title: string; url: string }[]; onChange: (s: LabSpec) => void }) {
  const saved = useCreatorStore((s) => s.mine.find((l) => l.spec.id === spec.id));
  const check = useMemo(() => validateLabSpec(spec), [spec]);
  const [note, setNote] = useState('');

  const copyLink = async () => {
    if (!check.ok) return;
    try {
      await navigator.clipboard.writeText(await shareUrl(check.spec));
      setNote('Link copied');
    } catch {
      setNote('Copy failed');
    }
  };

  const setControl = (i: number, patch: Partial<LabControl>) =>
    onChange({ ...spec, controls: spec.controls.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setReadout = (i: number, patch: Partial<LabReadout>) =>
    onChange({ ...spec, readouts: spec.readouts.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  return (
    <div className="cr-details">
      <label className="cr-field">
        <span>Title</span>
        <input value={spec.title} maxLength={80} onChange={(e) => onChange({ ...spec, title: e.target.value })} />
      </label>
      <label className="cr-field">
        <span>Summary</span>
        <textarea rows={3} value={spec.summary} maxLength={220} onChange={(e) => onChange({ ...spec, summary: e.target.value })} />
      </label>

      {spec.controls.length > 0 && (
        <fieldset className="cr-group">
          <legend>Controls</legend>
          {spec.controls.map((c, i) => (
            <div key={c.id} className="cr-row">
              <input className="cr-row__label" aria-label="Control name" value={c.label} onChange={(e) => setControl(i, { label: e.target.value })} />
              <NumberBox label="Min" value={c.min} onChange={(v) => setControl(i, { min: v })} />
              <NumberBox label="Max" value={c.max} onChange={(v) => setControl(i, { max: v })} />
              <NumberBox label="Start" value={c.value} onChange={(v) => setControl(i, { value: v })} />
            </div>
          ))}
        </fieldset>
      )}

      {spec.readouts.length > 0 && (
        <fieldset className="cr-group">
          <legend>Readouts</legend>
          {spec.readouts.map((r, i) => (
            <div key={i} className="cr-row">
              <input className="cr-row__label" aria-label="Readout name" value={r.label} onChange={(e) => setReadout(i, { label: e.target.value })} />
              <label className="cr-num">
                <span>Unit</span>
                <input value={r.unit ?? ''} maxLength={12} onChange={(e) => setReadout(i, { unit: e.target.value })} />
              </label>
              <NumberBox label="Digits" value={r.digits ?? 1} onChange={(v) => setReadout(i, { digits: Math.max(0, Math.min(6, Math.round(v))) })} />
            </div>
          ))}
        </fieldset>
      )}

      {!check.ok && (
        <div className="cr-invalid" role="alert">
          <strong>Fix before saving</strong>
          <ul>
            {check.errors.slice(0, 4).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {sources.length > 0 && (
        <div className="cr-sources">
          <h3>Sources</h3>
          <ul>
            {sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="cr-actions">
        <button type="button" className="cr-btn cr-btn--secondary" disabled={!check.ok} onClick={() => void copyLink()}>
          <Link2 size={18} aria-hidden="true" />
          Copy link
        </button>
        {saved && (
          <Link className="cr-btn cr-btn--quiet" to={`/lab/${encodeURIComponent(spec.id)}`}>
            <ExternalLink size={18} aria-hidden="true" />
            Open
          </Link>
        )}
      </div>
      {note && (
        <p className="cr-note" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

function NumberBox({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(String(value));
  }
  return (
    <label className="cr-num">
      <span>{label}</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v)) {
            setLast(v);
            onChange(v);
          }
        }}
      />
    </label>
  );
}
