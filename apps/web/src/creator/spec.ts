// The lab format, in one place for the creator screens.
export type {
  LabSpec, SceneObject, LabControl, LabReadout, LabVariable, LabFact, LabTopic, InputKind, LabBackground, LabBoard,
  BodyObject, LineObject, FieldObject, WaveObject, ParticlesObject, LiquidObject, GaugeObject, TrailObject, ValidationResult, LabSound, LabSoundEffect,
} from '@together/labspec';
export {
  SCENE_W, SCENE_H, TOPICS, PALETTE, colorHex, compileExpr, validateLabSpec, sanitizePartialLabSpec, slugify, EXAMPLE_LABS, LIMITS, LAB_SOUNDS,
} from '@together/labspec';
