// The Hands-on Lab's engine, board-screen drawer and scene drawers, unchanged from the lab (web/engine.js,
// web/boardscreen.js, web/scenes*.js at lab commit 5542877). They are plain scripts that hang `LabEngine`,
// `LabBoardScreen` and `LabScenes` on the global object; importing them here for their side effect, in the lab page's
// script order, runs them once in Vite and in vitest alike. This module is the only place that reaches for the
// globals, and it gives them types.
import './engine.js';
import './boardscreen.js';
import './scenes.js';
import './scenes-chem.js';
import './scenes-mech.js';
import './scenes-waves.js';
import './scenes-misc.js';

export type RGB = [number, number, number];

/** One readout: where its number comes from is `kind` (measured, calculated, simulated or set). */
export interface LabRead {
  label: string;
  value: number | string;
  unit: string;
  digits: number;
  kind: string;
  err?: number;
}

/** The inputs as the engine derived them from the raw frame (engine.js `inputs`). */
export interface LabInputs {
  dist: number | null;
  knob: number;
  roll: number;
  pitch: number;
  gyro: number;
  mic: number;
  down: boolean[];
  press: boolean[];
}

/** One output frame (engine.js `Out`). */
export interface LabOut {
  px: RGB[];
  vib: number;
  spin: number;
  tone: { f: number; vol: number } | null;
  tone2: { f: number; vol: number } | null;
  clicks: number;
  noise: number;
  beeps: { f: number; ms: number }[];
  /**
   * Sound effects of the board's speaker (engine.js `sound`; names and kinds: @together/protocol BOARD_SOUNDS), level
   * and size 0..1. One that plays once is listed each time it plays; one at a level each frame it sounds.
   */
  sfx: LabSound[];
  reads: LabRead[];
  plots: Record<string, number>;
  ring: RGB | null;
  btn: (RGB | null)[];
  scene: ({ kind: string } & Record<string, unknown>) | null;
  lcd: { title: string; big: string; note: string; color: RGB; level: number } | null;
  msg: string | null;
  errors: string[];
  /** A picture for the board's small screen instead of the text; the first effect wins (engine.js `picture`). */
  pic: LabPicture | null;
  /** One-shot events the board's picture animates, in order (engine.js `event`). */
  events: LabEvent[];
  inputs?: LabInputs;
}

export interface LabSound {
  name: string;
  level: number;
  size: number;
}

/** A value of a picture or an event: a number, a word (a-z), a flag or a colour; null = left out. */
export type LabWireValue = number | string | boolean | RGB | null;

/** A picture on the board's small screen: kind is a letter (V vessel, F field, P gas), up to two text lines. */
export interface LabPicture {
  kind: string;
  fields: Record<string, LabWireValue>;
  lines: { kind: string; text: string }[];
}

export interface LabEvent {
  name: string;
  fields: Record<string, LabWireValue>;
}

/** The raw frame the page hands the engine (app.js `rawInputs`). */
export interface LabRaw {
  dist: number | null;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
  /** The board's clock in seconds, only while a board is live. */
  dev?: number;
  knob: number;
  down: boolean[];
  presses: number[];
  zones?: readonly (number | null)[];
  zones_sim?: boolean;
  mic: number;
}

export interface LabEngineInstance {
  load(plan: unknown): void;
  tick(raw: LabRaw, now: number): LabOut;
  restartTiming(): void;
  resetLab(): void;
}

export interface LabEngineApi {
  create(catalog: unknown): LabEngineInstance;
  median(a: readonly number[]): number;
}

export interface LabScenesApi {
  kinds: Record<string, unknown>;
  draw(g: CanvasRenderingContext2D, W: number, H: number, O: LabOut, t: number): void;
}

/** What the board's own drawer works out by itself: its accelerometer (g) and its distance (mm, null = none). */
export interface BoardScreenInput {
  ax: number;
  ay: number;
  az: number;
  dist: number | null;
}

/** The page's copy of the board's small screen (boardscreen.js `Mock`). */
export interface BoardScreenMock {
  /** The g and d strings (taken when they change) and the e events; `now` is the clock in ms. */
  update(g: string, d: string | null, events: readonly string[], input: BoardScreenInput, now: number): void;
  /** Onto a 160 x 80 canvas. */
  blit(ctx: CanvasRenderingContext2D): void;
}

export interface LabBoardScreenApi {
  W: number;
  H: number;
  /** g<K>(,<key>=<val>)*(|<k><text>){0,2}, or g0 for none; throws when a value cannot be written. */
  encode(pic: LabPicture | null, plain?: (text: string) => string): string;
  /** e<name>(,<key>=<val>)*; throws when a value cannot be written. */
  encodeEvent(ev: LabEvent): string;
  Mock: new () => BoardScreenMock;
}

const root = globalThis as unknown as { LabEngine: LabEngineApi; LabScenes: LabScenesApi; LabBoardScreen: LabBoardScreenApi };

export const LabEngine: LabEngineApi = root.LabEngine;
export const LabBoardScreen: LabBoardScreenApi = root.LabBoardScreen;
export const LabScenes: LabScenesApi = root.LabScenes;

/** The logical size every scene drawer draws in (scenes.js). */
export const SCENE_W = 720;
export const SCENE_H = 400;
