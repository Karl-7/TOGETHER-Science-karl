// One Hands-on Lab experiment in the player: the bench (the lab's engine and scenes, driven by the board or the
// simulator) and beside it the lesson side.
import { useCallback, useRef } from 'react';
import type { ExperienceProps } from '../registry';
import type { LabRead } from './engine/lab';
import { Bench } from './Bench';
import { LessonSide, type Readout } from './LessonSide';
import { planById } from './presets';
import './handson.css';

export default function Experience({ running, presetId }: ExperienceProps & { presetId: string }) {
  const plan = planById(presetId)!;
  const reads = useRef<LabRead[]>([]);
  const readout = useCallback<Readout>((label) => {
    const r = reads.current.find((x) => x.label === label);
    return r && typeof r.value === 'number' && Number.isFinite(r.value) ? r.value : undefined;
  }, []);
  return (
    <div className="ho">
      <Bench plan={plan} running={running} reads={reads} />
      <LessonSide plan={plan} readout={readout} />
    </div>
  );
}
