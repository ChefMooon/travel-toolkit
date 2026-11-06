import { describe, expect, it } from 'vitest';
import { buildAirportIndex, loadAirportIndex, normalizeSearch, searchAirports } from './airportSearch';
import type { AirportTuple } from './airports.generated';

const fixture: AirportTuple[] = [
  ['LHR', 'London Heathrow Airport', 'London', 'GB', 0],
  ['YXU', 'London International Airport', 'London', 'CA', 1],
  ['LCY', 'London City Airport', 'London', 'GB', 2],
  ['ZZA', 'Londonderry Field', 'Smallville', 'US', 4],
  ['MUC', 'Munich Airport', 'München', 'DE', 0],
  ['LHA', 'Lahr Airport', 'Lahr', 'DE', 3],
];
const index = buildAirportIndex(fixture);

describe('airportSearch', () => {
  it('normalizes accents and case', () => {
    expect(normalizeSearch('  MÜNchen ')).toBe('munchen');
  });

  it('requires two characters', () => {
    expect(searchAirports(index, 'l')).toEqual([]);
  });

  it('puts an exact code first', () => {
    const results = searchAirports(index, 'lhr');
    expect(results[0]).toMatchObject({ kind: 'airport', code: 'LHR' });
  });

  it('orders city prefix, major airports, then the rest', () => {
    const results = searchAirports(index, 'london');
    expect(results.map((r) => (r.kind === 'city' ? `city:${r.city}:${r.country}` : r.code))).toEqual([
      'city:London:GB', 'city:London:CA', 'LHR', 'YXU', 'LCY', 'ZZA',
    ]);
  });

  it('matches accent-insensitively and limits to 8', () => {
    expect(searchAirports(index, 'munchen')[0]).toMatchObject({ kind: 'city', city: 'München' });
    const many = buildAirportIndex(Array.from({ length: 30 }, (_, i) => [`A${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`, `Alpha ${i}`, `Town${i}`, 'US', 4] as AirportTuple));
    expect(searchAirports(many, 'alpha')).toHaveLength(8);
  });

  it('ships real data with major airports first and only 3-letter codes', async () => {
    const real = await loadAirportIndex();
    expect(searchAirports(real, 'london')[0]).toMatchObject({ kind: 'city', city: 'London' });
    expect(searchAirports(real, 'london').some((r) => r.kind === 'airport' && r.code === 'LHR')).toBe(true);
    expect(searchAirports(real, 'lhr')[0]).toMatchObject({ code: 'LHR' });
    expect(real.airports.every((a) => /^[a-z]{3}$/.test(a.code))).toBe(true);
  });

  it('ranks real results by airport rank before file order', async () => {
    const real = await loadAirportIndex();
    const rankOf = (code: string) => real.airports.find((a) => a.tuple[0] === code)!.tuple[4];
    const codes = (query: string) => searchAirports(real, query).flatMap((r) => (r.kind === 'airport' ? [r.code] : []));

    const london = codes('london');
    expect(london).toContain('LHR');
    const els = london.indexOf('ELS');
    if (els >= 0) expect(london.indexOf('LHR')).toBeLessThan(els);
    for (const code of ['LGW', 'STN', 'LTN']) {
      if (london.includes(code) && els >= 0) expect(london.indexOf(code)).toBeLessThan(els);
    }
    // Within the major block, rank 0 airports never come after rank 1 ones.
    const ranks = london.map(rankOf).filter((rank) => rank <= 1);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));

    expect(codes('lhr')[0]).toBe('LHR');
    const paris = codes('paris');
    expect(paris).toEqual(expect.arrayContaining(['CDG', 'ORY']));
    expect(paris.indexOf('CDG')).toBeLessThan(paris.indexOf('PRX') < 0 ? Infinity : paris.indexOf('PRX'));
  });
});
