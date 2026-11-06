import type { AirportTuple } from './airports.generated';

export const MIN_QUERY_LENGTH = 2;
export const MAX_RESULTS = 8;

export type AirportSuggestion =
  | { kind: 'airport'; code: string; name: string; city: string; country: string }
  | { kind: 'city'; city: string; country: string };

interface IndexedAirport {
  tuple: AirportTuple;
  code: string;
  name: string;
  city: string;
}

interface IndexedCity {
  city: string;
  country: string;
  norm: string;
  /** Best (lowest) airport rank in this city. */
  bestRank: number;
}

export interface AirportIndex {
  airports: IndexedAirport[];
  cities: IndexedCity[];
}

/** Lowercase, strip accents and collapse whitespace so matching is accent-insensitive. */
export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function buildAirportIndex(tuples: readonly AirportTuple[]): AirportIndex {
  const cityMap = new Map<string, IndexedCity>();
  const airports = tuples.map((tuple) => {
    const [code, name, city, country, rank] = tuple;
    const normCity = normalizeSearch(city);
    if (normCity) {
      const key = `${normCity}|${country}`;
      const existing = cityMap.get(key);
      if (!existing) cityMap.set(key, { city, country, norm: normCity, bestRank: rank });
      else if (rank < existing.bestRank) existing.bestRank = rank;
    }
    return { tuple, code: code.toLowerCase(), name: normalizeSearch(name), city: normCity };
  });
  const cities = [...cityMap.values()].sort((a, b) => a.bestRank - b.bestRank || a.norm.localeCompare(b.norm));
  return { airports, cities };
}

const wordPrefix = (haystack: string, query: string) => haystack.startsWith(query) || haystack.includes(` ${query}`);

function toAirport(entry: IndexedAirport): AirportSuggestion {
  const [code, name, city, country] = entry.tuple;
  return { kind: 'airport', code, name, city, country };
}

/** Local search. Order: exact code, city prefix (with a rank 0-1 airport), airports ranked 0-1, other city matches, the rest. */
export function searchAirports(index: AirportIndex, rawQuery: string, limit = MAX_RESULTS): AirportSuggestion[] {
  const query = normalizeSearch(rawQuery);
  if (query.length < MIN_QUERY_LENGTH) return [];

  const results: AirportSuggestion[] = [];
  const seenAirports = new Set<string>();
  const seenCities = new Set<string>();
  const full = () => results.length >= limit;
  const addAirport = (entry: IndexedAirport) => {
    if (full() || seenAirports.has(entry.tuple[0])) return;
    seenAirports.add(entry.tuple[0]);
    results.push(toAirport(entry));
  };
  const addCity = (entry: IndexedCity) => {
    const key = `${entry.norm}|${entry.country}`;
    if (full() || seenCities.has(key)) return;
    seenCities.add(key);
    results.push({ kind: 'city', city: entry.city, country: entry.country });
  };
  const airportMatches = (entry: IndexedAirport) =>
    entry.code.startsWith(query) || wordPrefix(entry.name, query) || (entry.city !== '' && wordPrefix(entry.city, query));

  const firstWordPrefix = (entry: IndexedAirport) =>
    entry.code.startsWith(query) || entry.name.startsWith(query) || entry.city.startsWith(query) ? 0 : 1;
  const rankedMatches = (source: AirportIndex, predicate: (entry: IndexedAirport) => boolean) =>
    source.airports
      .filter(predicate)
      .sort((a, b) => a.tuple[4] - b.tuple[4] || firstWordPrefix(a) - firstWordPrefix(b) || a.name.localeCompare(b.name) || a.tuple[0].localeCompare(b.tuple[0]));

  // 1. Exact code.
  for (const entry of index.airports) if (entry.code === query) addAirport(entry);
  // 2. City prefix, only for cities with a major (rank 0-1) airport.
  for (const entry of index.cities) if (entry.bestRank <= 1 && entry.norm.startsWith(query)) addCity(entry);
  // 3. Major airports: best rank first, then first-word prefix matches, then name.
  for (const entry of rankedMatches(index, (entry) => entry.tuple[4] <= 1 && airportMatches(entry))) addAirport(entry);
  // 4. Other city matches.
  for (const entry of index.cities) if (wordPrefix(entry.norm, query)) addCity(entry);
  // 5. The rest, ordered the same way.
  for (const entry of rankedMatches(index, airportMatches)) addAirport(entry);
  return results;
}

let indexPromise: Promise<AirportIndex> | null = null;

/** Loads the generated airport module on first use (kept out of the main trip chunk) and builds the index once. */
export function loadAirportIndex(): Promise<AirportIndex> {
  indexPromise ??= import('./airports.generated').then((module) => buildAirportIndex(module.AIRPORTS));
  indexPromise.catch(() => { indexPromise = null; });
  return indexPromise;
}
