import { describe, expect, it } from 'vitest';
import { resolveTheme } from './theme';
import { deriveInstrumentStatus, deriveSourceStatus, type SourceStatusInput } from './station';

describe('resolveTheme: one resolved theme', () => {
  const os = (dark: boolean, contrast = false) => ({ dark, contrast });
  it('an explicit choice beats the OS', () => {
    expect(resolveTheme('light', os(true))).toBe('light');
    expect(resolveTheme('dark', os(false))).toBe('dark');
    expect(resolveTheme('contrast', os(true))).toBe('contrast');
    expect(resolveTheme('light', os(true, true))).toBe('light');
  });
  it('the OS decides only when nothing was chosen', () => {
    expect(resolveTheme('system', os(true))).toBe('light');
    expect(resolveTheme('system', os(false))).toBe('light');
    expect(resolveTheme('system', os(false, true))).toBe('contrast');
  });
});

describe('source status from actual sample arrival', () => {
  const T = 1_000_000;
  const base: SourceStatusInput = { link: 'bridge', readable: true, everReceived: false, connectedAt: T };

  it('never live without data: a linked bridge with no samples is connecting, then stale', () => {
    expect(deriveInstrumentStatus(base, T + 500)).toBe('connecting');
    expect(deriveInstrumentStatus(base, T + 10_000)).toBe('stale');
  });
  it('live only while samples keep arriving', () => {
    const s = { ...base, lastSampleAt: T + 1000, everReceived: true };
    expect(deriveInstrumentStatus(s, T + 2000)).toBe('live-receiving');
    expect(deriveInstrumentStatus(s, T + 1000 + 3001)).toBe('stale');
  });
  it('feed polling gets a longer window', () => {
    const s: SourceStatusInput = { ...base, link: 'feed', lastSampleAt: T, everReceived: true };
    expect(deriveInstrumentStatus(s, T + 4000)).toBe('live-receiving');
    expect(deriveInstrumentStatus(s, T + 6000)).toBe('stale');
  });
  it('an unreadable (cross-origin) feed is never live', () => {
    expect(deriveInstrumentStatus({ ...base, link: 'feed', readable: false, lastSampleAt: T, everReceived: true }, T)).toBe('stale');
  });
  it('no instrument vs disconnected depends on whether data ever arrived', () => {
    expect(deriveInstrumentStatus({ ...base, link: 'offline' }, T)).toBe('no-instrument');
    expect(deriveInstrumentStatus({ ...base, link: 'offline', everReceived: true }, T)).toBe('disconnected');
    expect(deriveInstrumentStatus({ ...base, link: 'probing' }, T)).toBe('connecting');
    expect(deriveInstrumentStatus({ ...base, link: 'probing', everReceived: true }, T)).toBe('disconnected');
  });
  it('a bridge without a board is not an instrument', () => {
    expect(deriveInstrumentStatus({ ...base, state: 'disconnected' }, T)).toBe('no-instrument');
    expect(deriveInstrumentStatus({ ...base, state: 'interrupted', lastSampleAt: T, everReceived: true }, T)).toBe('disconnected');
  });
  it('rehearsal and recorded activity label the data on screen, whatever the link', () => {
    const live = { ...base, lastSampleAt: T, everReceived: true };
    expect(deriveSourceStatus({ ...live, activity: 'rehearsal' }, T)).toBe('rehearsal');
    expect(deriveSourceStatus({ ...live, activity: 'recorded' }, T)).toBe('recorded');
    expect(deriveSourceStatus({ ...live, activity: 'none' }, T)).toBe('live-receiving');
  });
});
