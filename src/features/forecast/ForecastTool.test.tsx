/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import ForecastTool from '@/features/forecast/ForecastTool';
import type { ClimateSummary, GeoLocation } from '@/features/forecast/forecastTypes';

vi.mock('@/features/forecast/useForecast', () => ({
  FORECAST_GEOCODE_MIN_QUERY_LENGTH: 3,
  useGeocode: vi.fn(),
  useClimateData: vi.fn(),
}));

import { useGeocode, useClimateData } from '@/features/forecast/useForecast';
import { useForecastStore } from '@/store/forecastStore';
import { useSettingsStore } from '@/store/settingsStore';
import { activateLanguage } from '@/i18n';

const mockLocation: GeoLocation = {
  id: 1,
  name: 'barcelona',
  country: 'Spain',
  countryCode: 'ES',
  admin1: 'Catalonia',
  lat: 41.38,
  lng: 2.17,
  timezone: 'Europe/Madrid',
  population: 1620000,
  displayName: 'Barcelona, Catalonia, Spain',
};

const testToday = new Date();
const dateString = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const mockClimateSummary: ClimateSummary = {
  location: mockLocation,
  dateFrom: dateString(testToday),
  dateTo: dateString(new Date(testToday.getFullYear(), testToday.getMonth(), testToday.getDate() + 7)),
  avgHighC: 18.5,
  avgLowC: 10.2,
  avgMeanC: 14.3,
  avgPrecipitationMm: 2.1,
  avgRainMm: 2.1,
  avgSnowfallCm: 0,
  precipitationDisplay: 'rain',
  avgSunshineDurationHrs: 6.4,
  avgDaylightDurationHrs: 12.0,
  avgWindspeedMaxKmh: 18.0,
  days: [],
};

const emptyGeoQuery = { data: [], isPending: false, isFetching: false, isSuccess: true, isError: false };
const errorGeoQuery = { data: [], isPending: false, isFetching: false, isSuccess: false, isError: true };
const readyGeoQuery = { data: [mockLocation], isPending: false, isFetching: false, isSuccess: true, isError: false };

const pendingClimateQuery = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
const readyClimateQuery = { data: mockClimateSummary, isPending: false, isError: false, refetch: vi.fn() };

/** Helper: select the first geocode suggestion via ArrowDown + Enter */
function selectFirstSuggestion() {
  const searchInput = screen.getByLabelText('Search destination');
  fireEvent.change(searchInput, { target: { value: 'Bar' } });
  act(() => vi.advanceTimersByTime(500));
  fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
  fireEvent.keyDown(searchInput, { key: 'Enter' });
  return searchInput;
}

describe('ForecastTool', () => {
  beforeEach(() => {
    useSettingsStore.setState({ measurementSystem: 'metric', clockFormat: '12h' });
    vi.clearAllMocks();
    vi.useFakeTimers();
    // jsdom does not implement scrollIntoView; mock it to prevent errors
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(emptyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(pendingClimateQuery);
  });

  afterEach(() => vi.useRealTimers());

  it('FE-FOR-001 renders location search input and date range inputs with defaults', () => {
    render(<ForecastTool />);

    expect(screen.getByLabelText('Search destination')).toBeInTheDocument();
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    expect(from).toHaveAttribute('type', 'text');
    expect(to).toHaveAttribute('type', 'text');
    expect(from).toHaveValue(dateString(new Date()));
    expect(to).toHaveValue(dateString(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + 7)));
    expect(screen.getByRole('button', { name: 'Choose from' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose to' })).toBeInTheDocument();
    expect(screen.queryByText('No matching destinations found.')).not.toBeInTheDocument();
  });

  it('enforces date lower bounds and keeps invalid edits out of forecast queries', () => {
    vi.setSystemTime(new Date(2026, 2, 15, 12));
    render(<ForecastTool />);

    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    fireEvent.click(screen.getByRole('button', { name: 'Choose from' }));
    expect(screen.getByRole('button', { name: /March 14, 2026/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /March 16, 2026/ }));
    expect(from).toHaveValue('2026-03-16');
    expect(useClimateData).toHaveBeenLastCalledWith(null, '2026-03-16', '2026-03-22');

    fireEvent.click(screen.getByRole('button', { name: 'Choose to' }));
    expect(screen.getByRole('button', { name: /March 15, 2026/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /March 20, 2026/ }));
    expect(to).toHaveValue('2026-03-20');

    fireEvent.click(screen.getByRole('button', { name: 'Choose from' }));
    fireEvent.click(screen.getByRole('button', { name: /March 24, 2026/ }));
    expect(from).toHaveValue('2026-03-24');
    expect(to).toHaveValue('2026-03-24');
    expect(useClimateData).toHaveBeenLastCalledWith(null, '2026-03-24', '2026-03-24');

    fireEvent.change(from, { target: { value: '2026-03-14' } });
    expect(from).toHaveValue('2026-03-14');
    expect(from).toHaveAttribute('aria-invalid', 'true');
    expect(useClimateData).toHaveBeenLastCalledWith(null, '2026-03-24', '2026-03-24');
    fireEvent.change(from, { target: { value: '2026-03-25' } });
    expect(from).toHaveValue('2026-03-25');
    expect(to).toHaveValue('2026-03-25');
    expect(useClimateData).toHaveBeenLastCalledWith(null, '2026-03-25', '2026-03-25');
    fireEvent.change(to, { target: { value: 'not-a-date' } });
    expect(to).toHaveValue('not-a-date');
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(useClimateData).toHaveBeenLastCalledWith(null, '2026-03-25', '2026-03-25');
  });

  it('shows accessible errors for malformed and out-of-range date drafts and clears them when corrected', () => {
    vi.setSystemTime(new Date(2026, 2, 15, 12));
    render(<ForecastTool />);
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    const fromMessage = 'Enter a valid From date on or after today (YYYY-MM-DD).';
    const toMessage = 'Enter a valid To date on or after From (YYYY-MM-DD).';

    expect(screen.queryByText(fromMessage)).not.toBeInTheDocument();
    expect(screen.queryByText(toMessage)).not.toBeInTheDocument();
    fireEvent.change(from, { target: { value: 'bad-date' } });
    expect(screen.getByRole('alert')).toHaveTextContent(fromMessage);
    expect(from).toHaveAttribute('aria-invalid', 'true');
    expect(from).toHaveAccessibleDescription(expect.stringContaining(fromMessage));
    expect(to).not.toHaveAttribute('aria-invalid');

    fireEvent.change(from, { target: { value: '2026-03-14' } });
    expect(screen.getByText(fromMessage)).toBeVisible();
    fireEvent.change(to, { target: { value: '2026-03-14' } });
    expect(screen.getByText(toMessage)).toBeVisible();
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(to).toHaveAccessibleDescription(expect.stringContaining(toMessage));
    fireEvent.change(to, { target: { value: 'not-a-date' } });
    expect(screen.getByText(toMessage)).toBeVisible();

    fireEvent.change(from, { target: { value: '2026-03-15' } });
    expect(from).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(fromMessage)).not.toBeInTheDocument();
    fireEvent.change(to, { target: { value: '2026-03-22' } });
    expect(to).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(toMessage)).not.toBeInTheDocument();
  });

  it('localizes date validation feedback', async () => {
    render(<ForecastTool />);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: 'invalid' } });
    await act(async () => { await activateLanguage('fr-CA'); });
    expect(screen.getByRole('alert')).toHaveTextContent('Saisissez une date de début valide à partir d’aujourd’hui (AAAA-MM-JJ).');
    await act(async () => { await activateLanguage('en'); });
  });

  it('FE-FOR-002 typing in search shows suggestion list from geocode results', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    render(<ForecastTool />);

    const searchInput = screen.getByLabelText('Search destination');
    fireEvent.change(searchInput, { target: { value: 'Bar' } });
    act(() => vi.advanceTimersByTime(500));

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByText('Barcelona, Catalonia, Spain')).toBeInTheDocument();
  });

  it('FE-FOR-003 pressing ArrowDown then Enter selects the focused suggestion', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    render(<ForecastTool />);

    const searchInput = selectFirstSuggestion();

    expect(searchInput).toHaveValue('Barcelona, Catalonia, Spain');
  });

  it('FE-FOR-004 shows loading state while climate data is fetching', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(pendingClimateQuery);
    render(<ForecastTool />);

    selectFirstSuggestion();

    expect(screen.getByText('Loading climate data...')).toBeInTheDocument();
  });

  it('FE-FOR-005 shows error state when geocoding fails', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(errorGeoQuery);
    render(<ForecastTool />);
    fireEvent.change(screen.getByLabelText('Search destination'), { target: { value: 'Bar' } });
    act(() => vi.advanceTimersByTime(500));

    expect(screen.getByText(/Unable to resolve destination/i)).toBeInTheDocument();
  });

  it('FE-FOR-006 climate metric cards render after a location and data are loaded', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    render(<ForecastTool />);

    selectFirstSuggestion();

    expect(screen.getByText('Avg Mean Temp')).toBeInTheDocument();
    expect(screen.getByText(/High 18\.5/)).toBeInTheDocument();
    expect(screen.getByText(/Low 10\.2/)).toBeInTheDocument();

    const climateStatsList = screen.getByRole('list', { name: 'Climate summary stats' });
    expect(within(climateStatsList).getByText('Precipitation')).toBeInTheDocument();
    expect(within(climateStatsList).getByText('Sunshine')).toBeInTheDocument();
  });

  it('converts forecast displays to imperial without changing fetched values', () => {
    useSettingsStore.getState().setMeasurementSystem('imperial');
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    render(<ForecastTool />);
    selectFirstSuggestion();

    expect(screen.getByText('58')).toBeInTheDocument();
    expect(screen.getByText('°F')).toBeInTheDocument();
    const climateStatsList = screen.getByRole('list', { name: 'Climate summary stats' });
    expect(within(climateStatsList).getAllByText('in/day').length).toBeGreaterThan(0);
    expect(within(climateStatsList).getByText('11')).toBeInTheDocument();
    expect(mockClimateSummary.avgMeanC).toBe(14.3);
  });

  it('localizes the climate summary labels and daily units in French', async () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    render(<ForecastTool />);
    selectFirstSuggestion();

    vi.useRealTimers();
    await act(async () => { await activateLanguage('fr-CA'); });
    const stats = screen.getByRole('list', { name: 'Statistiques climatiques' });
    expect(within(stats).getByText('Ensoleillement')).toBeInTheDocument();
    expect(within(stats).getByText('Durée du jour')).toBeInTheDocument();
    expect(within(stats).getByText('Vent maximal')).toBeInTheDocument();
    expect(within(stats).getAllByText('h/jour')).toHaveLength(2);
    expect(within(stats).getAllByText('mm/jour')).toHaveLength(2);
    await act(async () => { await activateLanguage('en'); });
  });

  it('FE-FOR-007 events section appears when events overlap the selected date range', () => {
    vi.setSystemTime(new Date(2026, 1, 10, 12));
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    render(<ForecastTool />);

    // Select Barcelona
    selectFirstSuggestion();
    expect(screen.queryByText('Mobile World Congress')).not.toBeInTheDocument();

    // Change date range to overlap Barcelona's MWC event (02-24 to 02-27)
    fireEvent.click(screen.getByRole('button', { name: 'Choose from' }));
    fireEvent.click(screen.getByRole('button', { name: /February 24, 2026/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose to' }));
    fireEvent.click(screen.getByRole('button', { name: /February 27, 2026/ }));

    expect(screen.getByText('Events During Your Dates')).toBeInTheDocument();
    expect(screen.getByText('Mobile World Congress')).toBeInTheDocument();
  });

  it('hides date-dependent results while either date draft differs from its committed value', () => {
    vi.setSystemTime(new Date(2026, 1, 24, 12));
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue({
      ...readyClimateQuery,
      data: { ...mockClimateSummary, dateFrom: '2026-02-24', dateTo: '2026-03-03' },
    });
    render(<ForecastTool />);
    selectFirstSuggestion();

    const expectResults = () => {
      expect(screen.getByText('Climate Summary')).toBeInTheDocument();
      expect(screen.getByText('Mobile World Congress')).toBeInTheDocument();
    };
    const expectNoResults = () => {
      expect(screen.queryByText('Climate Summary')).not.toBeInTheDocument();
      expect(screen.queryByText('Mobile World Congress')).not.toBeInTheDocument();
      expect(screen.queryByText('Loading climate data...')).not.toBeInTheDocument();
    };
    expectResults();

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-23' } });
    expectNoResults();
    expect(useClimateData).toHaveBeenLastCalledWith(mockLocation, '2026-02-24', '2026-03-03');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-24' } });
    expectResults();

    fireEvent.click(screen.getByRole('button', { name: 'Clear to' }));
    expectNoResults();
    expect(useClimateData).toHaveBeenLastCalledWith(mockLocation, '2026-02-24', '2026-03-03');
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-03' } });
    expectResults();
  });

  it('commits a To draft when moving From earlier makes it valid', () => {
    vi.setSystemTime(new Date(2026, 2, 15, 12));
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue({
      ...readyClimateQuery,
      data: { ...mockClimateSummary, dateFrom: '2026-03-20', dateTo: '2026-03-22' },
    });
    const { rerender } = render(<ForecastTool />);
    selectFirstSuggestion();
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    fireEvent.change(from, { target: { value: '2026-03-20' } });
    expect(screen.getByText('Climate Summary')).toBeInTheDocument();

    fireEvent.change(to, { target: { value: '2026-03-18' } });
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Climate Summary')).not.toBeInTheDocument();
    fireEvent.change(from, { target: { value: '2026-03-19' } });
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(useClimateData).toHaveBeenLastCalledWith(mockLocation, '2026-03-19', '2026-03-22');

    fireEvent.change(from, { target: { value: '2026-03-15' } });
    expect(to).not.toHaveAttribute('aria-invalid');
    expect(to).toHaveValue('2026-03-18');
    expect(useClimateData).toHaveBeenLastCalledWith(mockLocation, '2026-03-15', '2026-03-18');
    expect(screen.queryByText('Climate Summary')).not.toBeInTheDocument();
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue({
      ...readyClimateQuery,
      data: { ...mockClimateSummary, dateFrom: '2026-03-15', dateTo: '2026-03-18' },
    });
    rerender(<ForecastTool />);
    expect(screen.getByText('Climate Summary')).toBeInTheDocument();
  });

  it.each(['not-a-date', '2026-02-09', ''])('preserves invalid To draft %j when From passes committed To', (draft) => {
    vi.setSystemTime(new Date(2026, 1, 10, 12));
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue({
      ...readyClimateQuery,
      data: { ...mockClimateSummary, dateFrom: '2026-02-10', dateTo: '2026-02-17' },
    });
    const { rerender } = render(<ForecastTool />);
    selectFirstSuggestion();
    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    const toMessage = 'Enter a valid To date on or after From (YYYY-MM-DD).';
    expect(screen.getByText('Climate Summary')).toBeInTheDocument();

    fireEvent.change(to, { target: { value: draft } });
    fireEvent.change(from, { target: { value: '2026-02-24' } });
    expect(to).toHaveValue(draft);
    expect(to).toHaveAttribute('aria-invalid', 'true');
    expect(to).toHaveAccessibleDescription(expect.stringContaining(toMessage));
    expect(screen.getByText(toMessage)).toBeVisible();
    expect(useClimateData).toHaveBeenLastCalledWith(mockLocation, '2026-02-24', '2026-02-24');

    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue({
      ...readyClimateQuery,
      data: { ...mockClimateSummary, dateFrom: '2026-02-24', dateTo: '2026-02-24' },
    });
    rerender(<ForecastTool />);
    expect(screen.queryByText('Climate Summary')).not.toBeInTheDocument();
    expect(screen.queryByText('Mobile World Congress')).not.toBeInTheDocument();
    expect(screen.queryByText('Loading climate data...')).not.toBeInTheDocument();

    fireEvent.change(to, { target: { value: '2026-02-27' } });
    expect(to).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(toMessage)).not.toBeInTheDocument();
    expect(useClimateData).toHaveBeenLastCalledWith(mockLocation, '2026-02-24', '2026-02-27');
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue({
      ...readyClimateQuery,
      data: { ...mockClimateSummary, dateFrom: '2026-02-24', dateTo: '2026-02-27' },
    });
    rerender(<ForecastTool />);
    expect(screen.getByText('Climate Summary')).toBeInTheDocument();
    expect(screen.getByText('Mobile World Congress')).toBeInTheDocument();
  });

  it('clears a selected destination as soon as the destination text is edited', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    render(<ForecastTool />);
    const input = selectFirstSuggestion();
    expect(screen.getByText('Destination Summary')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Barcelon' } });

    expect(screen.queryByText('Destination Summary')).not.toBeInTheDocument();
    expect(screen.queryByText('Climate Summary')).not.toBeInTheDocument();
  });

  it('shows searching feedback instead of stale suggestions while the query is catching up', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    render(<ForecastTool />);
    fireEvent.change(screen.getByLabelText('Search destination'), { target: { value: 'Bar' } });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByText('Searching destinations...')).toBeInTheDocument();
    expect(screen.queryByText('No matching destinations found.')).not.toBeInTheDocument();
  });

  it('shows searching feedback when a previous query errored and the new query is still debouncing', () => {
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(errorGeoQuery);
    render(<ForecastTool />);
    fireEvent.change(screen.getByLabelText('Search destination'), { target: { value: 'Bar' } });

    expect(screen.getByText('Searching destinations...')).toBeInTheDocument();
    expect(screen.queryByText(/Unable to resolve destination/i)).not.toBeInTheDocument();
  });

  it('renders the daily breakdown view toggle as a radiogroup with roving focus and arrow selection', () => {
    useForecastStore.setState({ dailyBreakdownView: 'table' });
    (useClimateData as ReturnType<typeof vi.fn>).mockReturnValue(readyClimateQuery);
    (useGeocode as ReturnType<typeof vi.fn>).mockReturnValue(readyGeoQuery);
    render(<ForecastTool />);
    selectFirstSuggestion();

    const group = screen.getByRole('radiogroup', { name: 'Daily breakdown view mode' });
    const table = within(group).getByRole('radio', { name: 'Table view' });
    const day = within(group).getByRole('radio', { name: 'Day view' });
    expect(table).toHaveAttribute('aria-checked', 'true');
    expect(day).toHaveAttribute('aria-checked', 'false');
    expect([table.tabIndex, day.tabIndex]).toEqual([0, -1]);

    fireEvent.keyDown(table, { key: 'ArrowRight' });
    expect(useForecastStore.getState().dailyBreakdownView).toBe('single-day');
    expect(day).toHaveAttribute('aria-checked', 'true');
    expect(day).toHaveFocus();
    expect([table.tabIndex, day.tabIndex]).toEqual([-1, 0]);
  });
});
