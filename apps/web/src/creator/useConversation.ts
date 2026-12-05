// A conversation about one lab: the first request builds it, every later one changes the current lab.
// Each change can be undone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createLab, CreateLabError, type FailureKind } from './api';
import type { LabSpec } from './spec';
import type { LabSource } from './store';

export interface Turn {
  id: number;
  text: string;
  state: 'working' | 'done' | 'failed';
}

export interface Failure {
  kind: FailureKind;
  message: string;
  details: string[];
}

export interface Conversation {
  /** The current lab (last finished version). */
  spec: LabSpec | null;
  /** The lab as it streams in. */
  draft: LabSpec | null;
  /** What to draw now: the draft while building, else the current lab. */
  shown: LabSpec | null;
  sources: LabSource[];
  busy: boolean;
  status: string;
  failure: Failure | null;
  turns: Turn[];
  canUndo: boolean;
  ask: (text: string) => Promise<boolean>;
  undo: () => void;
  cancel: () => void;
  /** Replace the lab (start from an example, or a manual edit). Manual edits can be undone. */
  setSpec: (spec: LabSpec, sources?: LabSource[], opts?: { undoable?: boolean }) => void;
  dismiss: () => void;
}

let turnId = 0;

export function useConversation(initial?: { spec: LabSpec; sources?: LabSource[] } | null): Conversation {
  const [spec, setSpecState] = useState<LabSpec | null>(initial?.spec ?? null);
  const [sources, setSources] = useState<LabSource[]>(initial?.sources ?? []);
  const [draft, setDraft] = useState<LabSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [undoStack, setUndo] = useState<{ spec: LabSpec | null; sources: LabSource[] }[]>([]);
  const abort = useRef<AbortController | null>(null);
  const specRef = useRef(spec);
  specRef.current = spec;
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text) return false;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    const id = ++turnId;
    const base = specRef.current;
    setTurns((t) => [...t.slice(-11), { id, text, state: 'working' }]);
    setBusy(true);
    setFailure(null);
    setDraft(null);
    setStatus(base ? 'Changing the lab' : 'Starting');
    try {
      const r = await createLab(base ? { prompt: text, refine: base } : { prompt: text }, {
        signal: ctl.signal,
        onStatus: (s) => setStatus(s),
        onPartial: (p) => setDraft(p),
      });
      if (ctl.signal.aborted) return false;
      setUndo((u) => [...u.slice(-29), { spec: base, sources: sourcesRef.current }]);
      // Keep the lab's id across edits so saving updates the same lab.
      setSpecState(base ? { ...r.spec, id: base.id } : r.spec);
      setSources(r.sources.length ? r.sources : base ? sourcesRef.current : []);
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, state: 'done' } : x)));
      return true;
    } catch (e) {
      if ((e as Error)?.name === 'AbortError' || ctl.signal.aborted) {
        setTurns((t) => t.filter((x) => x.id !== id));
        return false;
      }
      const f = e instanceof CreateLabError ? e : new CreateLabError('error', 'Something went wrong while building the lab.');
      setFailure({ kind: f.kind, message: f.message, details: f.details });
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, state: 'failed' } : x)));
      return false;
    } finally {
      if (abort.current === ctl) {
        abort.current = null;
        setBusy(false);
        setDraft(null);
        setStatus('');
      }
    }
  }, []);

  const undo = useCallback(() => {
    setUndo((u) => {
      const last = u[u.length - 1];
      if (!last) return u;
      setSpecState(last.spec);
      setSources(last.sources);
      return u.slice(0, -1);
    });
  }, []);

  const cancel = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setDraft(null);
    setStatus('');
  }, []);

  const setSpec = useCallback((next: LabSpec, src?: LabSource[], opts: { undoable?: boolean } = {}) => {
    if (opts.undoable !== false && specRef.current) {
      const prev = { spec: specRef.current, sources: sourcesRef.current };
      setUndo((u) => [...u.slice(-29), prev]);
    }
    setSpecState(next);
    if (src) setSources(src);
    setFailure(null);
  }, []);

  return {
    spec,
    draft,
    shown: busy && draft ? draft : spec,
    sources,
    busy,
    status,
    failure,
    turns,
    canUndo: undoStack.length > 0 && !busy,
    ask,
    undo,
    cancel,
    setSpec,
    dismiss: () => setFailure(null),
  };
}
