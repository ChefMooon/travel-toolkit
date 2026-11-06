import { describe, expect, it } from 'vitest';
import type { Stop } from '@/store/types';
import { getSlotRoute } from './slotRoute';

const stop = (label: string, code?: string): Stop => ({ id: `${label}-${code ?? ''}`, label, ...(code ? { code } : {}) });

describe('getSlotRoute', () => {
  it('returns null for no, missing or a single stop', () => {
    expect(getSlotRoute(undefined)).toBeNull();
    expect(getSlotRoute([])).toBeNull();
    expect(getSlotRoute([stop('London', 'LHR')])).toBeNull();
  });

  it('uses the first and last stop with no intermediate for two stops', () => {
    const route = getSlotRoute([stop('London'), stop('Paris')]);
    expect(route?.start).toEqual({ code: 'London' });
    expect(route?.end).toEqual({ code: 'Paris' });
    expect(route?.intermediate).toBe(0);
  });

  it('counts the stops between the endpoints', () => {
    const route = getSlotRoute([stop('A'), stop('B'), stop('C'), stop('D'), stop('E')]);
    expect(route?.intermediate).toBe(3);
  });

  it('shows the code with the label as caption when a stop has a code', () => {
    const route = getSlotRoute([stop('London', 'LHR'), stop('Paris')]);
    expect(route?.start).toEqual({ code: 'LHR', caption: 'London' });
    expect(route?.end).toEqual({ code: 'Paris' });
    expect(route?.end.caption).toBeUndefined();
  });

  it('allows the same place at both ends', () => {
    const route = getSlotRoute([stop('London'), stop('Paris'), stop('London')]);
    expect(route?.start).toEqual(route?.end);
    expect(route?.intermediate).toBe(1);
    expect(route?.routeText).toBe('London → Paris → London');
  });

  it('builds the route text from labels, not codes', () => {
    const route = getSlotRoute([stop('London', 'LHR'), stop('Rome', 'FCO')]);
    expect(route?.routeText).toBe('London → Rome');
  });
});
