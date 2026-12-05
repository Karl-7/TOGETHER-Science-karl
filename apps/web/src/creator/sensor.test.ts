import { describe, expect, it } from 'vitest';
import { sensorFromNeeds } from './sensor';

describe('sensorFromNeeds', () => {
  it('reads the sensor from the needed modules’ registry channels', () => {
    expect(sensorFromNeeds(['icm40608', 'button'])).toBe('tilt');
    expect(sensorFromNeeds(['distance_sensor'])).toBe('distance');
    expect(sensorFromNeeds(['microphone'])).toBe('sound');
    expect(sensorFromNeeds(['button'])).toBeUndefined();
  });
});
