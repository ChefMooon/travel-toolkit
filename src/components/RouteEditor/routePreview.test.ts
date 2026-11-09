import { describe, expect, it } from 'vitest';
import type { Stop } from '@/store/types';
import { buildRoutePreview } from './routePreview';

const stops = (...labels: string[]): Stop[] => labels.map((label, index) => ({ id: `s${index}`, label }));

describe('buildRoutePreview', () => {
  it('returns an empty array for no stops', () => {
    expect(buildRoutePreview([])).toEqual([]);
  });

  it('returns the single label for one stop', () => {
    expect(buildRoutePreview(stops('Paris'))).toEqual(['Paris']);
  });

  it('returns every label for three stops', () => {
    expect(buildRoutePreview(stops('Paris', 'Rome', 'Lisbon'))).toEqual(['Paris', 'Rome', 'Lisbon']);
  });

  it('returns first, ellipsis and last for four or more stops', () => {
    expect(buildRoutePreview(stops('Paris', 'Rome', 'Lisbon', 'Oslo'))).toEqual(['Paris', '…', 'Oslo']);
    expect(buildRoutePreview(stops('A', 'B', 'C', 'D', 'E', 'F'))).toEqual(['A', '…', 'F']);
  });

  it('disambiguates duplicate labels using their position', () => {
    expect(buildRoutePreview(stops('London', 'Paris', 'london'))).toEqual(['London (1)', 'Paris', 'london (3)']);
    expect(buildRoutePreview(stops('London', 'Paris', 'Rome', 'London'))).toEqual(['London (1)', '…', 'London (4)']);
  });
});
