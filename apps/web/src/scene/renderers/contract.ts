import type { ComponentType } from 'react';
import type { SceneTemplate } from '@together/scene';
import type { CameraView } from '../camera';
import type { ApparatusInfo, LayerDef, LayerVisibility, SceneExtras, SceneSelection, SceneState } from '../types';
import type { SceneTheme } from '../theme';

export interface RendererProps {
  state: SceneState;
  template: SceneTemplate;
  extras: SceneExtras;
  theme: SceneTheme;
  visible: LayerVisibility;
  selection: SceneSelection | null;
  select: (sel: SceneSelection | null) => void;
  reducedMotion: boolean;
  /** Variable or target id to emphasise (e.g. "L", "string.length", "range", "reference"). */
  highlight: string | null;
  /** A time (s) selected elsewhere, e.g. on a graph; the matching sample is emphasised. */
  markTime: number | null;
  /** Active camera view id. */
  view: string;
  /** Phone composition: fewer in-scene labels. */
  compact: boolean;
}

export interface OverlayProps {
  state: SceneState;
  template: SceneTemplate;
  extras: SceneExtras;
  visible: LayerVisibility;
  selection: SceneSelection | null;
  select: (sel: SceneSelection | null) => void;
  view: string;
  compact: boolean;
}

export interface InspectProps {
  state: SceneState;
  template: SceneTemplate;
  extras: SceneExtras;
  selection: SceneSelection;
}

export interface TemplateRenderer {
  title: string;
  layers: (state: SceneState, extras: SceneExtras) => LayerDef[];
  /** Named camera views in the apparatus frame (metres). The first is the default. */
  views: CameraView[];
  /** Grid cell size in metres, shown with the layers for scale. */
  gridCell: number;
  apparatus: ApparatusInfo | ((state: SceneState) => ApparatusInfo);
  /** One or two plain sentences describing what the scene shows now (screen readers, 2D fallback). */
  summarize: (state: SceneState, extras: SceneExtras) => string;
  Scene: ComponentType<RendererProps>;
  /** Text readout chips (key numbers) shown with the source status. */
  Readout?: ComponentType<OverlayProps>;
  /** Raw 2D view (e.g. the 8 × 8 grid): shown in the "grid" camera view and as the WebGL fallback. */
  Raw?: ComponentType<OverlayProps>;
  /** Inspector rows for a selected zone or sample. */
  Inspect?: ComponentType<InspectProps>;
}
