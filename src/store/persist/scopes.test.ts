import { afterEach, describe, expect, it } from 'vitest';
import { getStoreScopes, pickByScope, registerStoreScope } from './scopes';

describe('store scopes', () => {
  afterEach(() => {
    // Keep the registry isolated without exposing a production-only reset API.
    registerStoreScope('timezone', { localTz: 'device-local', trackedZones: 'sync' });
  });

  it('pickByScope picks whole-store and per-field scopes', () => {
    registerStoreScope('trip', 'sync');
    registerStoreScope('forecast', 'device-local');
    registerStoreScope('timezone', { localTz: 'device-local', trackedZones: 'sync' });
    expect(pickByScope('trip', { name: 'Trip' }, 'sync')).toEqual({ name: 'Trip' });
    expect(pickByScope('forecast', { count: 2 }, 'sync')).toEqual({});
    expect(pickByScope('timezone', { localTz: 'UTC', trackedZones: ['EST'], extra: true }, 'sync')).toEqual({ trackedZones: ['EST'] });
    expect(pickByScope('timezone', { localTz: 'UTC', trackedZones: ['EST'] }, 'device-local')).toEqual({ localTz: 'UTC' });
  });

  it('returns a copy of the registered scope registry', () => {
    registerStoreScope('timezone', { localTz: 'device-local', trackedZones: 'sync' });
    const scopes = getStoreScopes();
    expect(scopes.timezone).toEqual({ localTz: 'device-local', trackedZones: 'sync' });
    (scopes.timezone as Record<string, string>).localTz = 'sync';
    expect(getStoreScopes().timezone).toEqual({ localTz: 'device-local', trackedZones: 'sync' });
  });
});
