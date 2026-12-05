// The board over USB (Web Serial). Kept apart from kitLink so tests can stand in for the port.
import { WebSerialAdapter } from '@together/runtime';

export const webSerialAvailable = (): boolean => typeof navigator !== 'undefined' && 'serial' in navigator;

export const createSerialAdapter = (): WebSerialAdapter => new WebSerialAdapter();
