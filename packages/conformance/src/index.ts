// @together/conformance: proves an instrument module works with the platform. Static checks of its
// description, measurements from a real capture replayed through the runtime, and the experiments
// it makes runnable.
export { checkDescriptor, CHANNEL_ID_RE, PITFALLS } from './descriptor';
export { checkCapture } from './capture';
export { coverageImpact, applyMeasuredRates, type CoverageImpact, type CoverageImpactEntry, type CoverageImpactOptions } from './coverage';
export { renderReport } from './render';
export { percentiles, quantile, rateFromTimes } from './stats';
export type * from './types';
