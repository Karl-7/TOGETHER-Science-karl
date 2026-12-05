// A conversation about one lab: the first request builds it, every later one changes the current lab.
// Each change can be undone and redone. Undo stops at the first finished lab: it never goes back to nothing.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Plan } from '@together/labgen/plan';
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
  canRedo: boolean;
  /** Build a new lab (following an approved `plan`, if given), or change the current one. */
  ask: (text: string, opts?: { plan?: Plan }) => Promise<boolean>;
  undo: () => void;
  redo: () => void;
  cancel: () => void;
  /**
   * Replace the lab (start from an example, or a manual edit). Manual edits can be undone; edits that share a
   * `group` (one editing session, say) make a single undo step.
   */
  setSpec: (spec: LabSpec, sources?: LabSource[], opts?: { undoable?: boolean; group?: string }) => void;
  dismiss: () => void;
}

let turnId = 0;

interface Snapshot {
  spec: LabSpec;
  sources: LabSource[];
}

export function useConversation(initial?: { spec: LabSpec; sources?: LabSource[] } | null): Conversation {
  const [spec, setSpecState] = useState<LabSpec | null>(initial?.spec ?? null);
  const [sources, setSources] = useState<LabSource[]>(initial?.sources ?? []);
  const [draft, setDraft] = useState<LabSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  // History lives in refs so each step is applied exactly once; `history` re-renders when it changes.
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const [, setHistory] = useState(0);
  const lastGroup = useRef<string | null>(null);
  const pushUndo = (snap: Snapshot) => {
    undoStack.current = [...undoStack.current.slice(-29), snap];
    setHistory((n) => n + 1);
  };
  const clearRedo = () => {
    if (redoStack.current.length) redoStack.current = [];
    setHistory((n) => n + 1);
  };
  const abort = useRef<AbortController | null>(null);
  const specRef = useRef(spec);
  specRef.current = spec;
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  useEffect(() => () => abort.current?.abort(), []);

  const ask = useCallback(async (raw: string, opts: { plan?: Plan } = {}) => {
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
      const r = await createLab(base ? { prompt: text, refine: base } : { prompt: text, plan: opts.plan }, {
        signal: ctl.signal,
        onStatus: (s) => setStatus(s),
        onPartial: (p) => setDraft(p),
      });
      if (ctl.signal.aborted) return false;
      if (base) pushUndo({ spec: base, sources: sourcesRef.current });
      clearRedo();
      lastGroup.current = null;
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

  const step = useCallback((from: MutableRefObject<Snapshot[]>, to: MutableRefObject<Snapshot[]>) => {
    const target = from.current[from.current.length - 1];
    const cur = specRef.current;
    if (!target || !cur) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current.slice(-29), { spec: cur, sources: sourcesRef.current }];
    specRef.current = target.spec;
    sourcesRef.current = target.sources;
    setSpecState(target.spec);
    setSources(target.sources);
    lastGroup.current = null;
    setHistory((n) => n + 1);
  }, []);
  const undo = useCallback(() => step(undoStack, redoStack), [step]);
  const redo = useCallback(() => step(redoStack, undoStack), [step]);

  const cancel = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    setDraft(null);
    setStatus('');
  }, []);

  const setSpec = useCallback((next: LabSpec, src?: LabSource[], opts: { undoable?: boolean; group?: string } = {}) => {
    if (opts.undoable !== false && specRef.current) {
      const sameGroup = !!opts.group && opts.group === lastGroup.current;
      if (!sameGroup) pushUndo({ spec: specRef.current, sources: sourcesRef.current });
      clearRedo();
      lastGroup.current = opts.group ?? null;
    } else if (opts.undoable === false && !specRef.current) {
      // A fresh start: nothing to undo or redo.
      undoStack.current = [];
      redoStack.current = [];
      lastGroup.current = null;
      setHistory((n) => n + 1);
    }
    specRef.current = next;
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
    canUndo: undoStack.current.length > 0 && !busy && !!spec,
    canRedo: redoStack.current.length > 0 && !busy && !!spec,
    ask,
    undo,
    redo,
    cancel,
    setSpec,
    dismiss: () => setFailure(null),
  };
}
