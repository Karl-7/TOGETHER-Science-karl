// The lab format, in one place for the creator screens.
export type {
  LabSpec, SceneObject, LabControl, LabReadout, LabVariable, LabFact, LabTopic, InputKind, LabBackground,
  BodyObject, LineObject, FieldObject, WaveObject, ParticlesObject, LiquidObject, GaugeObject, TrailObject, ValidationResult,
} from '@together/labspec';
export {
  SCENE_W, SCENE_H, TOPICS, PALETTE, colorHex, compileExpr, validateLabSpec, sanitizePartialLabSpec, slugify, EXAMPLE_LABS, LIMITS,
} from '@together/labspec';
