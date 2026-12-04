// ?demo=1: a narrated, automatic ~40 s rehearsal run (predict -> L = 0.5 m -> record -> result -> L = 0.3 m ->
// record -> compare with theory). It drives the same controls a student uses; data stays labelled Rehearsal.
import { useEffect, useRef, useState } from 'react';

export interface DemoControls {
  ready(): boolean;
  predict(): void;
  setLength(m: number): void;
  record(): void;
  stop(): void;
  newTrial(): void;
  showCompare(): void;
}

interface Step { say: string; run?: (c: DemoControls) => void; holdS: number }

const STEPS: Step[] = [
  { say: 'Rehearsal: a simulated pendulum swings past the distance sensor. Nothing here is a measurement.', holdS: 3 },
  { say: 'First the prediction, committed before any data: four times longer gives about 1.4 times the period.', run: (c) => c.predict(), holdS: 3 },
  { say: 'Set the length with the ruler: L = 0.50 m.', run: (c) => c.setLength(0.5), holdS: 3 },
  { say: 'Recording. Each dip in the trace is the bob passing through the sensor’s view, twice per swing.', run: (c) => c.record(), holdS: 11 },
  { say: 'Stopped. The period comes from every second pass, with its uncertainty and the number of cycles.', run: (c) => c.stop(), holdS: 4 },
  { say: 'A new trial at another length: L = 0.30 m.', run: (c) => { c.newTrial(); c.setLength(0.3); }, holdS: 3 },
  { say: 'Recording the shorter pendulum.', run: (c) => c.record(), holdS: 10 },
  { say: 'Result for the shorter pendulum.', run: (c) => c.stop(), holdS: 3 },
  { say: 'Compare: both periods against the small-angle theory curve, drawn dashed and labelled Theory.', run: (c) => c.showCompare(), holdS: 0 },
];

export function DemoRunner({ controls }: { controls: DemoControls }) {
  const ref = useRef(controls);
  ref.current = controls;
  const [step, setStep] = useState(0);
  const [running, setRunning] = useState(true);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      for (let waited = 0; !ref.current.ready() && waited < 8000 && !cancelled; waited += 200) await wait(200);
      for (let i = 0; i < STEPS.length && !cancelled; i++) {
        setStep(i);
        STEPS[i]!.run?.(ref.current);
        await wait(STEPS[i]!.holdS * 1000);
      }
      if (!cancelled) setRunning(false);
    })();
    return () => { cancelled = true; };
  }, [running]);

  return (
    <div className="lab-demo" role="region" aria-label="Guided demonstration">
      <p aria-live="polite"><span className="lab-demo-step">{step + 1}/{STEPS.length}</span> {STEPS[step]!.say}</p>
      {running
        ? <button type="button" className="lab-link" onClick={() => { setRunning(false); ref.current.stop(); }}>Stop demo</button>
        : <button type="button" className="lab-link" onClick={() => window.location.assign(window.location.pathname)}>Try it yourself</button>}
    </div>
  );
}
