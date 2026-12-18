/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CostSummary from '@/components/CostSummary';
import CostLedger from '@/components/CostLedger';
import { useTripStore } from '@/store/tripStore';
import { useDisclosureStore } from '@/store/disclosureStore';
import { formatCurrency } from '@/i18n/format';
import type { CostEntry, Couple, ExchangeRate, Stop } from '@/store/types';

vi.mock('@/features/currency/useTripRates', () => ({ useTripRates: vi.fn() }));
import { useTripRates } from '@/features/currency/useTripRates';

// These tests render the full ledger/summary and are slow on a loaded machine: allow more than the 5s default.
vi.setConfig({ testTimeout: 30_000 });

const couples: Couple[] = [
  { id: 'c1', name: 'Alpha', colorIndex: 1, iconIndex: 1, sortOrder: 0 },
  { id: 'c2', name: 'Beta', colorIndex: 2, iconIndex: 2, sortOrder: 1 },
];
const stops: Stop[] = [
  { id: 's1', label: 'Paris' },
  { id: 's2', label: 'Lyon' },
];
const rates: ExchangeRate[] = [{ currency: 'USD', rateToUSD: 1 }];

let n = 0;
const cost = (o: Partial<CostEntry>): CostEntry => {
  n++;
  return { id: `k${n}`, name: `Cost ${n}`, currency: 'USD', value: 10, markupOverride: null, splitType: 'shared', assignedCoupleIds: [], sortOrder: n, ...o };
};

const SECRET_NAMES = ['SECRET-HOTEL-XYZ', 'SECRET-TOUR-QRS', 'SECRET-TRAIN-ABC', 'SECRET-TRAIN-DEF', 'SECRET-INS-777', 'SECRET-MISC-888'];
const secretCosts = () => [
  cost({ name: 'SECRET-HOTEL-XYZ', value: 1234.56, markupOverride: 17.25, location: { kind: 'stop', stopId: 's1' } }),
  cost({ name: 'SECRET-TOUR-QRS', value: 200.1, location: { kind: 'stop', stopId: 's1' } }),
  cost({ name: 'SECRET-TRAIN-ABC', value: 321.11, location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } }),
  cost({ name: 'SECRET-TRAIN-DEF', value: 45.67, location: { kind: 'leg', fromStopId: 's1', toStopId: 's2' } }),
  cost({ name: 'SECRET-INS-777', value: 99.99, location: { kind: 'trip' } }),
  cost({ name: 'SECRET-MISC-888', value: 54.32 }),
];

function setStore(costs: CostEntry[], extra: Partial<ReturnType<typeof useTripStore.getState>> = {}) {
  useTripStore.setState({
    tripName: 'Euro Tour', tripStartDate: '2026-06-01', tripEndDate: '2026-06-10',
    couples, costs, stops, globalMarkup: 10, exchangeRates: rates, targetCurrency: 'USD', region: 'Europe',
    ...extra,
  });
}

let printSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  n = 0;
  printSpy = vi.fn();
  window.print = printSpy as unknown as typeof window.print;
  (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
    isPending: false, isError: false, data: { rates: [], updatedAt: '2026-11-04', fetchedAt: '2026-11-05T10:00:00Z' }, refetch: vi.fn(),
  });
  setStore(secretCosts());
});
afterEach(() => {
  vi.clearAllMocks();
  useDisclosureStore.setState(useDisclosureStore.getInitialState(), true);
  localStorage.clear();
});

// The breakdown section (and the print button inside it) is collapsed by default.
function openerButton() {
  fireEvent.click(screen.getByRole('button', { name: 'Cost breakdown' }));
  return screen.getByTestId('print-open');
}

async function openPrint(mode?: 'client') {
  render(<CostSummary />);
  fireEvent.click(openerButton());
  const dialog = await screen.findByRole('dialog');
  if (mode === 'client') fireEvent.click(within(dialog).getByRole('radio', { name: 'Client' }));
  return dialog;
}

describe('TripPrintView', () => {
  it('collapsing a group card changes neither the trip total nor the print output', async () => {
    render(<CostSummary />);
    // React useId values differ per mount; only the printed content is compared.
    const stable = (html: string) => html.replace(/ (?:id|aria-labelledby)="_r_[^"]*"/g, '');
    async function capture() {
      fireEvent.click(openerButton());
      const dialog = await screen.findByRole('dialog');
      const internal = stable(screen.getByTestId('internal-sheet').innerHTML);
      fireEvent.click(within(dialog).getByRole('radio', { name: 'Client' }));
      const client = stable(screen.getByTestId('client-sheet').innerHTML);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      return { internal, client };
    }
    const tripTotalText = () => screen.getByTestId('trip-total').textContent;
    const toggle = screen.getByRole('button', { name: 'Details for Alpha' });
    const before = await capture();
    const totalBefore = tripTotalText();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(tripTotalText()).toBe(totalBefore);
    const after = await capture();
    expect(after.internal).toBe(before.internal);
    expect(after.client).toBe(before.client);
    expect(before.internal.length).toBeGreaterThan(0);
  });

  it('only offers printing when there are costs', () => {
    setStore([]);
    render(<CostSummary />);
    expect(screen.queryByTestId('print-open')).not.toBeInTheDocument();
  });

  it('lazy-opens a labelled dialog, focuses it, closes with the button and returns focus to the opener', async () => {
    render(<CostSummary />);
    const opener = openerButton();
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Print or save a summary' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });

  it('closes with Escape', async () => {
    const dialog = await openPrint();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('print button calls window.print', async () => {
    const dialog = await openPrint();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print / Save PDF' }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('renders only the selected mode and sets the light theme on the sheet', async () => {
    const dialog = await openPrint();
    expect(screen.getByTestId('internal-sheet')).toHaveAttribute('data-theme', 'light');
    expect(screen.queryByTestId('client-sheet')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Client' }));
    expect(screen.getByTestId('client-sheet')).toHaveAttribute('data-theme', 'light');
    expect(screen.queryByTestId('internal-sheet')).not.toBeInTheDocument();
  });

  it('internal sheet has route, group totals, breakdowns and costs by location', async () => {
    await openPrint();
    const sheet = screen.getByTestId('internal-sheet');
    expect(within(sheet).getByText('Euro Tour')).toBeInTheDocument();
    expect(within(sheet).getByText('Internal')).toBeInTheDocument();
    expect(within(sheet).getByText('Paris → Lyon', { selector: 'p' })).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { name: 'Group totals' })).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { name: 'Location' })).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { name: 'Type' })).toBeInTheDocument();
    expect(within(sheet).getByRole('heading', { name: 'Costs by location' })).toBeInTheDocument();
    expect(sheet.querySelectorAll('.dr-bar')).toHaveLength(2);
    for (const name of SECRET_NAMES) expect(within(sheet).getByText(name)).toBeInTheDocument();
    expect(within(sheet).getByTestId('internal-total').textContent).not.toBe('—');
  });

  it('client sheet leaks no cost names, prices, or markup anywhere in the document', async () => {
    const dialog = await openPrint('client');
    const sheet = screen.getByTestId('client-sheet');
    const html = `${document.body.innerHTML}\n${document.title}`;
    for (const name of SECRET_NAMES) expect(html).not.toContain(name);
    expect(html).not.toContain('17.25');
    for (const price of ['1234.56', '1,234.56', '1,447.50', '1447.5', '200.10', '220.11', '321.11', '353.22', '45.67', '99.99', '54.32']) {
      expect(html).not.toContain(price);
    }
    expect(sheet.innerHTML).not.toMatch(/markup|majoration|margen/i);
    expect(dialog.innerHTML).not.toContain('SECRET');
    expect(document.title).not.toMatch(/SECRET/);
    expect(within(sheet).getByText('Travel')).toBeInTheDocument();
    expect(within(sheet).getByText('General')).toBeInTheDocument();
    expect(within(sheet).getByText('Paris')).toBeInTheDocument();
    expect(within(sheet).getByText('Alpha')).toBeInTheDocument();
  });

  it('client sheet rows and columns reconcile to the displayed total', async () => {
    await openPrint('client');
    const sheet = screen.getByTestId('client-sheet');
    const rows = within(sheet).getAllByRole('row');
    const parse = (text: string) => Math.round(Number(text.replace(/[^0-9.-]/g, '')) * 100);
    const body = rows.slice(1, -1).map((r) => within(r).getAllByRole('cell').map((c) => parse(c.textContent ?? '')));
    const foot = within(rows[rows.length - 1]!).getAllByRole('cell').map((c) => parse(c.textContent ?? ''));
    expect(body.length).toBe(3);
    for (let c = 0; c < foot.length; c++) expect(body.reduce((s, r) => s + r[c]!, 0)).toBe(foot[c]);
    expect(foot.slice(0, -1).reduce((s, v) => s + v, 0)).toBe(foot[foot.length - 1]);
  });

  it('shows only the stop subtotal when a stop has a single cost (accepted limitation)', async () => {
    setStore([cost({ name: 'SECRET-SOLO', value: 100, markupOverride: 0, location: { kind: 'stop', stopId: 's1' } })]);
    await openPrint('client');
    const sheet = screen.getByTestId('client-sheet');
    expect(sheet.innerHTML).not.toContain('SECRET');
    expect(within(sheet).getAllByText(formatCurrency(100, 'USD')).length).toBeGreaterThan(0);
    expect(within(sheet).queryByText('Travel')).not.toBeInTheDocument();
  });

  it('shows preflight warnings for unassigned, excluded and missing rates, marked screen-only', async () => {
    setStore([
      ...secretCosts(),
      cost({ name: 'orphan', splitType: 'individual', assignedCoupleIds: [] }),
      cost({ name: 'yen', currency: 'JPY', value: 5000, location: { kind: 'stop', stopId: 's2' } }),
    ]);
    const dialog = await openPrint();
    expect(within(dialog).getByTestId('print-unassigned')).toHaveTextContent('1 cost has no location');
    expect(within(dialog).getByTestId('print-excluded')).toHaveTextContent('1 cost is not assigned to any group');
    expect(within(dialog).getByTestId('print-missing-rates')).toHaveTextContent('JPY');
    expect(within(dialog).getByTestId('print-preflight').closest('.print-hide')).not.toBeNull();
    expect(within(dialog).getByTestId('print-rate-note')).toHaveTextContent('Exchange rates as of');
  });

  it('with a null total, client printing is disabled and internal shows a dash', async () => {
    setStore([...secretCosts(), cost({ name: 'yen', currency: 'JPY', value: 5000, location: { kind: 'stop', stopId: 's2' } })]);
    const dialog = await openPrint();
    expect(screen.getByTestId('internal-total')).toHaveTextContent('—');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Client' }));
    const button = within(dialog).getByRole('button', { name: 'Print / Save PDF' });
    expect(button).toBeDisabled();
    expect(screen.getByTestId('print-client-disabled')).toBeInTheDocument();
    expect(screen.queryByTestId('client-sheet')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('notes manually set rates', async () => {
    setStore(secretCosts(), { exchangeRates: [{ currency: 'USD', rateToUSD: 1, isOverridden: true }] });
    const dialog = await openPrint();
    expect(within(dialog).getByTestId('print-rate-note')).toHaveTextContent('set manually');
  });
  it('client sheet omits internal rate-handling notes while preflight and internal sheet keep them', async () => {
    setStore(secretCosts(), { exchangeRates: [{ currency: 'USD', rateToUSD: 1, isOverridden: true }] });
    (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({ isPending: false, isError: false, data: undefined, refetch: vi.fn() });
    const dialog = await openPrint();
    expect(within(dialog).getByTestId('print-rate-note')).toHaveTextContent('set manually');
    expect(within(screen.getByTestId('internal-sheet')).getByText(/set manually/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Client' }));
    const sheet = screen.getByTestId('client-sheet');
    expect(sheet.textContent).not.toMatch(/set manually|undated|no date/i);
    expect(within(sheet).getByText(/Prepared/)).toBeInTheDocument();
    expect(within(dialog).getByTestId('print-rate-note')).toHaveTextContent('set manually');
  });

  it('marks wide client sheets for landscape printing', async () => {
    const many: Couple[] = Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, name: `G${i}`, colorIndex: 1, iconIndex: 1, sortOrder: i }));
    setStore(secretCosts(), { couples: many });
    await openPrint('client');
    expect(screen.getByTestId('client-sheet')).toHaveClass('ps-wide');
  });

  it('sets the print-open class and inerts the app root while open, then restores both', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    const { unmount } = render(<CostSummary />, { container: root });
    expect(document.documentElement).not.toHaveClass('print-view-open');
    const opener = openerButton();
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(document.documentElement).toHaveClass('print-view-open');
    expect(root).toHaveAttribute('inert');
    expect(root.contains(dialog)).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(document.documentElement).not.toHaveClass('print-view-open');
    expect(root).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(opener);
    unmount();
    root.remove();
  });

  it('keeps a pre-existing inert on the root and clears the class on unmount', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    root.setAttribute('inert', '');
    document.body.appendChild(root);
    const { unmount } = render(<CostSummary />, { container: root });
    fireEvent.click(openerButton());
    await screen.findByRole('dialog');
    unmount();
    expect(document.documentElement).not.toHaveClass('print-view-open');
    expect(root).toHaveAttribute('inert');
    root.remove();
  });
  it('prepared date and rates date share the UTC calendar: a future rates date is not printed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-06T12:00:00Z'));
      (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
        isPending: false, isError: false, data: { rates: [], updatedAt: '2026-11-07', fetchedAt: '2026-11-06T10:00:00Z' }, refetch: vi.fn(),
      });
      const dialog = await openPrint();
      expect(within(dialog).queryByText(/Exchange rates as of/)).not.toBeInTheDocument();
      expect(within(screen.getByTestId('internal-sheet')).getByText(/Prepared Nov 6, 2026/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('prints the rates date when it is not after the prepared date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-11-06T12:00:00Z'));
      (useTripRates as ReturnType<typeof vi.fn>).mockReturnValue({
        isPending: false, isError: false, data: { rates: [], updatedAt: '2026-11-06', fetchedAt: '2026-11-06T10:00:00Z' }, refetch: vi.fn(),
      });
      const dialog = await openPrint();
      expect(within(dialog).getByTestId('print-rate-note')).toHaveTextContent('Exchange rates as of Nov 6, 2026');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('TripPrintView confidentiality with the real ledger mounted', () => {
  it('locks the app root, keeps costs out of the client dialog, and releases the lock on close', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    const { unmount } = render(<><CostLedger /><CostSummary /></>, { container: root });
    // The real ledger is on the page with the distinctive costs, so the checks below are meaningful.
    for (const name of SECRET_NAMES) expect(root.textContent).toContain(name);

    fireEvent.click(openerButton());
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Client' }));
    expect(root).toHaveAttribute('inert');
    expect(document.documentElement).toHaveClass('print-view-open');

    const overlay = (dialog.closest('.print-view-bd') ?? dialog) as HTMLElement;
    expect(root.contains(overlay)).toBe(false);
    const html = overlay.innerHTML;
    for (const name of SECRET_NAMES) expect(html).not.toContain(name);
    for (const price of ['1234.56', '1,234.56', '1,447.50', '200.10', '321.11', '45.67', '99.99', '54.32', '17.25']) {
      expect(html).not.toContain(price);
    }
    expect(overlay.textContent).not.toMatch(/markup/i);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(root).not.toHaveAttribute('inert');
    expect(document.documentElement).not.toHaveClass('print-view-open');
    unmount();
    root.remove();
  });

  it('gates every print rule that hides body children behind html.print-view-open', async () => {
    // The app tsconfig has no node types, so load fs dynamically.
    const nodeFs = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ nodeFs)) as { readFileSync: (path: string, encoding: string) => string };
    const css = readFileSync('src/index.css', 'utf8');
    const printStart = css.indexOf('@media print');
    expect(printStart).toBeGreaterThan(-1);
    const selectors = [...css.slice(printStart).matchAll(/([^{}]*body\s*>\s*\*[^{}]*)\{/g)]
      .flatMap((match) => match[1]!.split(','))
      .map((selector) => selector.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter((selector) => /body\s*>\s*\*/.test(selector));
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) expect(selector).toMatch(/^html\.print-view-open/);
  });
});
