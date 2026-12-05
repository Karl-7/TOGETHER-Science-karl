import type { LabSpec } from '@together/labspec';

/** Live values of a running lab, read once per rendered frame (never stored in React state). */
export interface LabFrame {
  /** Seconds since the lab started. */
  t: number;
  /** The live input value in the lab's input unit. */
  input: number;
  /** Current value of every on-screen control, by id. */
  controls: Record<string, number>;
  /** Current value of every variable, by id, computed by the lab's own expressions. */
  vars: Record<string, number>;
}

export interface Lab3DProps {
  spec: LabSpec;
  /** Returns the lab's state for this frame. Call it inside useFrame. */
  frame: () => LabFrame;
  reducedMotion: boolean;
}

export type Lab3DComponent = (props: Lab3DProps) => JSX.Element;
