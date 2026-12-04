// Optional panels from sibling spaces, embedded when they exist. Each one is found by export name,
// loaded lazily, and renders nothing if it is missing or fails.
import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { findExport } from './adapters';

type AnyProps = Record<string, unknown>;

const DISCOVERY = import.meta.glob(['../discovery/*.tsx', '!../discovery/*.test.*', '!../discovery/*Page.tsx']);
const EQUATIONS = import.meta.glob(['../equations/*.tsx', '!../equations/*.test.*', '!../equations/*Page.tsx']);
const PRINT = import.meta.glob(['../print/*.tsx', '!../print/*.test.*', '!../print/*Page.tsx']);

class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

function slot(mods: Record<string, () => Promise<unknown>>, name: string): ComponentType<AnyProps> {
  if (!Object.keys(mods).length) return () => null;
  const Lazy = lazy(async () => {
    const C = await findExport<ComponentType<AnyProps>>(mods, name);
    return { default: C ?? (() => null) };
  });
  return function Slot(props: AnyProps) {
    return <Quiet><Suspense fallback={null}><Lazy {...props} /></Suspense></Quiet>;
  };
}

export const HypothesisArenaSlot = slot(DISCOVERY, 'HypothesisArena');
export const LiveEquationSlot = slot(EQUATIONS, 'LiveEquation');
export const PrintButtonSlot = slot(PRINT, 'PrintButton');
