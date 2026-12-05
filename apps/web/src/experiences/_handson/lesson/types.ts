// The minimal shapes the lesson components read. Structurally compatible with the full preset type
// elsewhere, so a full preset can be passed straight in.

export interface LessonPredict {
  /** The question the pupil answers before measuring. */
  ask: string;
  /** Label of the live readout the prediction is compared with. */
  read: string;
  unit: string;
}

export interface LessonReagent {
  button: number;
  name: string;
  color?: string;
  flame_color?: string;
}

export interface LessonControl {
  control: string;
  role: string;
}

export type FeedbackChannel = 'lights' | 'motor' | 'speaker' | 'screen' | 'page';

export interface DesignFeedback {
  channel: string;
  show: string;
}

export interface DesignStep {
  step: string;
  real: string;
  feedback: DesignFeedback[];
}

export interface LessonDesign {
  goal: string;
  real_lab: string;
  board_is: string;
  hands?: string;
  steps: DesignStep[];
}

export interface LessonPreset {
  id: string;
  title: string;
  subject: string;
  summary?: string;
  honesty?: string;
  setup?: string[];
  hands?: string;
  controls?: LessonControl[];
  reagents?: LessonReagent[];
  steps?: string[];
  explanation?: string;
  questions?: string[];
  pitfalls?: string[];
  design?: LessonDesign | null;
}
