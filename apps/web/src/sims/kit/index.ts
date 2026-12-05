// Sim kit: everything a lab needs to look and move like the rest. See each file for notes.
import './kit.css';

export { useCanvas2D, useAnimationFrame, usePointerDrag } from './useCanvas2D';
export type { CanvasFrame, UseCanvas2DOptions, DragHandlers } from './useCanvas2D';
export { usePalette, readPalette, shade, withAlpha, parseColor } from './palette';
export type { SimPalette } from './palette';
export { Slider, BigReadout, Readouts, SimulationLabel, Notice, StageHint, LabButton, Icons } from './controls';
export type { SliderProps, BigReadoutProps, NoticeProps, NoticeOption, LabButtonProps } from './controls';
export { LiveGraph } from './LiveGraph';
export type { LiveGraphProps, GraphSeries, GraphPoint, GraphAxis, GraphTheory } from './LiveGraph';
export { LabFrame, Stage } from './LabFrame';
export type { LabFrameProps, StageProps } from './LabFrame';
export {
  roundRect,
  softShadow,
  noShadow,
  drawPaper,
  drawBall,
  floorShadow,
  drawRuler,
  drawRod,
  drawWood,
  text,
  ease,
  approach,
  niceTicks,
  fmt,
} from './draw';
export type { RulerOpts, TextOpts } from './draw';
export { ThumbCanvas } from './ThumbCanvas';
