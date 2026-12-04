import type { ComponentType } from 'react';
import type { SceneTemplate } from '@together/scene';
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
}

export interface OverlayProps {
  state: SceneState;
  template: SceneTemplate;
  extras: SceneExtras;
  visible: LayerVisibility;
  selection: SceneSelection | null;
  select: (sel: SceneSelection | null) => void;
}

export interface TemplateRenderer {
  title: string;
  layers: (state: SceneState, extras: SceneExtras) => LayerDef[];
  /** Camera in the apparatus frame (metres). */
  camera: { position: [number, number, number]; target: [number, number, number]; fov?: number };
  /** Grid cell size in metres, shown in the layer panel for scale. */
  gridCell: number;
  apparatus: ApparatusInfo | ((state: SceneState) => ApparatusInfo);
  Scene: ComponentType<RendererProps>;
  Overlay?: ComponentType<OverlayProps>;
}
