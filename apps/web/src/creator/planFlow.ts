// Before a new lab is built: a conversation with the lab assistant. Each thing the teacher says gets a short spoken
// reply and the plan so far (modules and board); "Open the lab" builds the lab from the plan and hands back its id.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { BoardId, ChatLine, Plan } from '@together/labgen/plan';
import { CreateLabError, type CreateHandlers, type PlanRequest, type PlanTurn, type QualityReport } from './api';
import type { LabSpec } from './spec';
import type { Failure } from './useConversation';

export interface PlanFlowDeps {
  /** One turn of the conversation (the server call). */
  plan: (req: PlanRequest, h: CreateHandlers) => Promise<PlanTurn>;
  /** Build and save the lab from the plan; resolves with the saved lab's id. */
  build: (req: { prompt: string; plan: Plan }, h: CreateHandlers) => Promise<string>;
}

export interface ChatTurn {
  id: number;
  role: ChatLine['role'];
  text: string;
  /** A teacher line: still waiting, answered, or not answered. */
  state: 'working' | 'done' | 'failed';
}

export interface PlanFlowState {
  /** What the teacher first asked for: the build request. */
  request: string;
  plan: Plan | null;
  turns: ChatTurn[];
  busy: boolean;
  building: boolean;
  status: string;
  failure: Failure | null;
  /** The lab as it streams in while it is built, then the finished lab. */
  draft: LabSpec | null;
  /** The latest Lab Standard report for the lab being built. */
  quality: QualityReport | null;
  /** The first report, before any repair round. */
  firstQuality: QualityReport | null;
  /** Id of the lab just built, until the page opens it. */
  built: string | null;
  /** Say something to the assistant. */
  ask: (text: string) => Promise<boolean>;
  /** Put the plan on another board (no model call). */
  setBoard: (board: BoardId) => void;
  /** Build the lab from the plan; resolves with its id, or null when it was not built. */
  build: () => Promise<string | null>;
  cancel: () => void;
  dismiss: () => void;
  reset: () => void;
}

export type PlanFlow = StoreApi<PlanFlowState>;

let turnId = 0;

export function createPlanFlow(deps: PlanFlowDeps): PlanFlow {
  let abort: AbortController | null = null;
  const idle = {
    request: '', plan: null, turns: [], busy: false, building: false, status: '', failure: null,
    draft: null, quality: null, firstQuality: null, built: null,
  };
  const stop = () => {
    abort?.abort();
    abort = null;
  };
  return createStore<PlanFlowState>()((set, get) => ({
    ...idle,

    ask: async (raw) => {
      const text = raw.trim();
      if (!text || get().building) return false;
      stop();
      const ctl = new AbortController();
      abort = ctl;
      const id = ++turnId;
      const { plan, turns } = get();
      // Lines the assistant answered, and its answers: the conversation the next reply follows.
      const history: ChatLine[] = turns.filter((t) => t.state === 'done').map((t) => ({ role: t.role, text: t.text }));
      set((s) => ({ request: s.request || text, turns: [...s.turns, { id, role: 'teacher', text, state: 'working' }], busy: true, failure: null, status: '' }));
      const mark = (state: ChatTurn['state']) => set((s) => ({ turns: s.turns.map((t) => (t.id === id ? { ...t, state } : t)) }));
      try {
        const r = await deps.plan({ prompt: text, history, plan: plan ?? undefined }, { signal: ctl.signal, onStatus: (status) => set({ status }) });
        if (ctl.signal.aborted) return false;
        // One update: the answered line, the reply and the plan appear together, ready for the next turn.
        abort = null;
        set((s) => ({
          plan: r.plan,
          busy: false,
          status: '',
          turns: [...s.turns.map((t) => (t.id === id ? { ...t, state: 'done' as const } : t)), { id: ++turnId, role: 'assistant', text: r.reply, state: 'done' }],
        }));
        return true;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError' || ctl.signal.aborted) {
          set((s) => ({ turns: s.turns.filter((t) => t.id !== id) }));
          return false;
        }
        const f = e instanceof CreateLabError ? e : new CreateLabError('error', 'Something went wrong while planning the lab.');
        set({ failure: { kind: f.kind, message: f.message, details: f.details } });
        mark('failed');
        return false;
      } finally {
        if (abort === ctl) {
          abort = null;
          set({ busy: false, status: '' });
        }
      }
    },

    setBoard: (board) => {
      const { plan } = get();
      if (plan) set({ plan: { ...plan, board } });
    },

    build: async () => {
      const { plan, request, busy, building } = get();
      if (!plan || busy || building) return null;
      const ctl = new AbortController();
      abort = ctl;
      set({ building: true, failure: null, status: '', draft: null, quality: null, firstQuality: null, built: null });
      const live = () => abort === ctl && !ctl.signal.aborted;
      try {
        const id = await deps.build(
          { prompt: request, plan },
          {
            signal: ctl.signal,
            onStatus: (status) => live() && set({ status }),
            onPartial: (draft) => live() && set({ draft }),
            onQuality: (quality, round) => {
              if (!live()) return;
              set((s) => ({ quality, firstQuality: round === 0 && !s.firstQuality ? quality : s.firstQuality }));
            },
          },
        );
        const { draft, quality, firstQuality } = get();
        set({ ...idle, draft, quality, firstQuality, built: id });
        return id;
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError' && !ctl.signal.aborted) {
          const f = e instanceof CreateLabError ? e : new CreateLabError('error', 'Something went wrong while building the lab.');
          set({ failure: { kind: f.kind, message: f.message, details: f.details } });
        }
        return null;
      } finally {
        if (abort === ctl) abort = null;
        set({ building: false, status: '' });
      }
    },

    cancel: () => {
      stop();
      set({ busy: false, building: false, status: '' });
    },
    dismiss: () => set({ failure: null }),
    reset: () => {
      stop();
      set({ ...idle });
    },
  }));
}
