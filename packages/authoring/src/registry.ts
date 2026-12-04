/**
 * Module registry for server-side compiles when the request carries no station profile.
 * Imported statically so the serverless bundle contains it; descriptors that fail validation are skipped.
 * Add a line here when a new descriptor lands in registry/modules/.
 */
import { ModuleDescriptor } from '@together/protocol';
import aht20 from '../../../registry/modules/aht20.json';
import button from '../../../registry/modules/button.json';
import distanceSensor from '../../../registry/modules/distance_sensor.json';
import icm40608 from '../../../registry/modules/icm40608.json';
import microphone from '../../../registry/modules/microphone.json';
import neopixel from '../../../registry/modules/neopixel.json';
import rotaryEncoder from '../../../registry/modules/rotary_encoder.json';
import scd40 from '../../../registry/modules/scd40_air_quality.json';
import soilSensor from '../../../registry/modules/soil_sensor.json';

const RAW: unknown[] = [aht20, button, distanceSensor, icm40608, microphone, neopixel, rotaryEncoder, scd40, soilSensor];

export const MODULE_REGISTRY: ModuleDescriptor[] = RAW.flatMap((raw) => {
  const r = ModuleDescriptor.safeParse(raw);
  return r.success ? [r.data] : [];
});
