// Before a new lab is built: the teacher's request becomes a plan (flowchart, parts, board ports), each piece of
// feedback a revised plan, and only "Build it" builds the lab, with the approved plan passed along.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { BoardId, Plan } from '@together/labgen/plan';
import { CreateLabError, type CreateHandlers, type PlanRequest } from './api';
import type { Failure, Turn } from './useConversation';

export interface PlanFlowDeps {
  /** Write or revise a plan (the server call). */
  plan: (req: PlanRequest, h: CreateHandlers) => Promise<Plan>;
  /** Build the lab from the approved plan; resolves true when a lab was built. */
  build: (req: { prompt: string; plan: Plan }) => Promise<boolean>;
}

export interface PlanFlowState {
  /** What the teacher first asked for: the build request. */
  request: string;
  plan: Plan | null;
  /** The request and each piece of feedback. */
  turns: Turn[];
  busy: boolean;
  building: boolean;
  status: string;
  failure: Failure | null;
  /** The first message asks for a plan; every later one is feedback on the current plan. */
  ask: (text: string) => Promise<boolean>;
  /** Put the plan on another board (no model call). */
  setBoard: (board: BoardId) => void;
  /** Build the lab from the current plan. The plan is cleared once the lab is built. */
  build: () => Promise<boolean>;
  cancel: () => void;
  dismiss: () => void;
  reset: () => void;
}

export type PlanFlow = StoreApi<PlanFlowState>;

let turnId = 0;

export function createPlanFlow(deps: PlanFlowDeps): PlanFlow {
  let abort: AbortController | null = null;
  const idle = { request: '', plan: null, turns: [], busy: false, building: false, status: '', failure: null };
  return createStore<PlanFlowState>()((set, get) => ({
    ...idle,

    ask: async (raw) => {
      const text = raw.trim();
      if (!text || get().building) return false;
      abort?.abort();
      const ctl = new AbortController();
      abort = ctl;
      const id = ++turnId;
      const current = get().plan;
      set((s) => ({
        request: current ? s.request : text,
        turns: [...s.turns.slice(-11), { id, text, state: 'working' }],
        busy: true,
        failure: null,
        status: '',
      }));
      const mark = (state: Turn['state']) => set((s) => ({ turns: s.turns.map((t) => (t.id === id ? { ...t, state } : t)) }));
      try {
        const plan = await deps.plan(current ? { prompt: text, plan: current } : { prompt: text }, { signal: ctl.signal, onStatus: (status) => set({ status }) });
        if (ctl.signal.aborted) return false;
        set({ plan });
        mark('done');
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
      if (!plan || busy || building) return false;
      set({ building: true, failure: null });
      try {
        const ok = await deps.build({ prompt: request, plan });
        if (ok) set({ ...idle });
        return ok;
      } finally {
        set({ building: false });
      }
    },

    cancel: () => {
      abort?.abort();
      abort = null;
      set({ busy: false, status: '' });
    },
    dismiss: () => set({ failure: null }),
    reset: () => {
      abort?.abort();
      abort = null;
      set({ ...idle });
    },
  }));
}
