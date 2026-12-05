import { afterEach, describe, expect, it, vi } from 'vitest';
import { needsTap, requestNeeds, usePhoneNeeds, type PhoneNeed } from './phoneNeeds';

const need = (kind: PhoneNeed['kind'], sensor: PhoneNeed['sensor'], request: () => Promise<boolean>): PhoneNeed => ({ kind, sensor, request });

describe('phone needs', () => {
  afterEach(() => usePhoneNeeds.setState({ needs: {} }));

  it('lists a need under its id and removes it on drop', () => {
    const { put, drop } = usePhoneNeeds.getState();
    put('a', need('sound', 'mic', async () => true));
    put('b', need('pitch', 'mic', async () => true));
    expect(Object.keys(usePhoneNeeds.getState().needs)).toEqual(['a', 'b']);
    drop('a');
    drop('missing');
    expect(Object.keys(usePhoneNeeds.getState().needs)).toEqual(['b']);
  });

  it('asks for a tap only when a listed sensor is waiting for one', () => {
    const mic = [need('sound', 'mic', async () => true)];
    expect(needsTap(mic, { motion: 'on', mic: 'needs-tap' })).toBe(true);
    expect(needsTap(mic, { motion: 'needs-tap', mic: 'on' })).toBe(false);
    const motion = [need('tilt', 'motion', async () => true)];
    expect(needsTap(motion, { motion: 'needs-tap', mic: 'needs-tap' })).toBe(true);
    expect(needsTap([], { motion: 'needs-tap', mic: 'needs-tap' })).toBe(false);
  });

  it('requests every listed sensor from one tap', async () => {
    const motion = vi.fn(async () => true);
    const mic = vi.fn(async () => true);
    const ok = await requestNeeds([need('tilt', 'motion', motion), need('sound', 'mic', mic), need('pitch', 'mic', mic)]);
    expect(ok).toBe(true);
    expect(motion).toHaveBeenCalledTimes(1);
    expect(mic).toHaveBeenCalledTimes(2);
  });

  it('reports failure when any sensor is refused, and nothing to ask for', async () => {
    expect(await requestNeeds([need('tilt', 'motion', async () => false)])).toBe(false);
    expect(await requestNeeds([])).toBe(false);
  });
});
