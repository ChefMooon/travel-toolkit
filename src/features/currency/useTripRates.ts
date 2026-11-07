import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchCurrencySnapshot } from './currencyData';

export function useTripRates(currencies: string[]) {
  const quotes = [...new Set(currencies)].filter((currency) => currency !== 'USD').sort();
  return useQuery({
    queryKey: ['currency', 'trip-rates', 'USD', quotes.join(',')],
    queryFn: () => fetchCurrencySnapshot('USD', quotes),
    staleTime: 1000 * 60 * 5,
    refetchInterval: 1000 * 60 * 5,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
  });
}
