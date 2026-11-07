/// <reference types="vitest" />

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useTripRates } from './useTripRates';

vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn(),
  keepPreviousData: vi.fn(),
}));

vi.mock('./currencyData', () => ({
  fetchCurrencySnapshot: vi.fn(),
}));

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchCurrencySnapshot } from './currencyData';

describe('useTripRates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useQuery as ReturnType<typeof vi.fn>).mockReturnValue({});
  });

  it('uses a trip-rates key that differs from the converter key', () => {
    useTripRates(['EUR', 'GBP', 'JPY', 'USD']);

    const queryKey = (useQuery as ReturnType<typeof vi.fn>).mock.calls[0]?.[0].queryKey;
    expect(useQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        queryKey: ['currency', 'trip-rates', 'USD', 'EUR,GBP,JPY'],
        staleTime: 1000 * 60 * 5,
        refetchInterval: 1000 * 60 * 5,
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        placeholderData: keepPreviousData,
      }),
    );
    expect(queryKey).not.toEqual(['currency', 'snapshot', 'USD', 'Europe']);
  });

  it('fetches sorted trip currencies minus USD', async () => {
    useTripRates(['EUR', 'GBP', 'JPY', 'USD']);

    const queryOptions = (useQuery as ReturnType<typeof vi.fn>).mock.calls[0]?.[0];
    await queryOptions.queryFn();

    expect(fetchCurrencySnapshot).toHaveBeenCalledWith('USD', ['EUR', 'GBP', 'JPY']);
  });

  it('exposes loading state while fetch is in-flight', () => {
    (useQuery as ReturnType<typeof vi.fn>).mockReturnValue({ isPending: true });
    const result = useTripRates(['EUR', 'GBP']);
    expect((result as { isPending?: boolean }).isPending).toBe(true);
  });

  it('exposes error state on fetch failure', () => {
    (useQuery as ReturnType<typeof vi.fn>).mockReturnValue({ isError: true });
    const result = useTripRates(['EUR', 'GBP']);
    expect((result as { isError?: boolean }).isError).toBe(true);
  });
});
