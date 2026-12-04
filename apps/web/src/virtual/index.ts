// Rehearsal bench: a virtual VL53L5CX station. Import the adapter from here (the page itself is lazy-loaded).
export { VirtualStationAdapter, benchStore, virtualProfile, isVirtualProfile, frameSamples, toFixtureNdjson, VIRTUAL_STATION_ID, VIRTUAL_HASH_PREFIX } from './VirtualStationAdapter';
export type { VirtualStationOptions } from './VirtualStationAdapter';
export { simulateFrame, pendulumPeriod, smallAnglePeriod, periodFromDips, DEFAULT_SCENE, MODEL } from './model';
export type { BenchScene, BenchObject, ObjectKind, PendulumSetup, BenchFrame } from './model';
