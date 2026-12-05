/**
 * JSON schema of the LabSpec the model writes (structured output). Every property is required so the grammar
 * stays small; optional fields are written as "" or a neutral value and the validator drops them. `id` and
 * `version` are filled by the server. Property order is the order the model writes in, so a live preview can
 * show the title first, then the input, then the scene.
 */
import { BACKGROUNDS, FIELD_KINDS, INPUT_KINDS, TOPICS } from '@together/labspec';

type Schema = Record<string, unknown>;

const str: Schema = { type: 'string' };
const num: Schema = { type: 'number' };
const strList: Schema = { type: 'array', items: str };

function obj(properties: Record<string, Schema>): Schema {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}
const tag = (v: string): Schema => ({ type: 'string', enum: [v] });

const sceneObject: Schema = {
  anyOf: [
    obj({ type: tag('body'), shape: { type: 'string', enum: ['circle', 'rect'] }, x: str, y: str, w: str, h: str, color: str, label: str }),
    obj({ type: tag('line'), x1: str, y1: str, x2: str, y2: str, color: str, width: str, arrow: { type: 'boolean' } }),
    obj({ type: tag('field'), kind: { type: 'string', enum: [...FIELD_KINDS] }, source: strList, strength: str, color: str }),
    obj({ type: tag('wave'), amplitude: str, wavelength: str, speed: str, y: str, color: str }),
    obj({ type: tag('particles'), count: { type: 'integer' }, speed: str, spread: str, color: str, region: strList }),
    obj({ type: tag('liquid'), level: str, color: str, x: str, w: str }),
    obj({ type: tag('gauge'), value: str, min: num, max: num, label: str, x: str, y: str }),
    obj({ type: tag('trail'), x: str, y: str, color: str }),
  ],
};

export const LABSPEC_OUTPUT_SCHEMA: Schema = obj({
  title: str,
  summary: str,
  topic: { type: 'string', enum: [...TOPICS] },
  input: obj({ kind: { type: 'string', enum: [...INPUT_KINDS] }, label: str, min: num, max: num, unit: str }),
  controls: { type: 'array', items: obj({ id: str, label: str, min: num, max: num, step: num, value: num, unit: str }) },
  variables: { type: 'array', items: obj({ id: str, label: str, expr: str, unit: str }) },
  scene: obj({ background: { type: 'string', enum: [...BACKGROUNDS] }, objects: { type: 'array', items: sceneObject } }),
  readouts: { type: 'array', items: obj({ label: str, expr: str, unit: str, digits: { type: 'integer' } }) },
  why: str,
  facts: { type: 'array', items: obj({ text: str, source: str }) },
});
