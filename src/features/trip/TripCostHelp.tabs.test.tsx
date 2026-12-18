/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import TripCostPage from './TripCostPage';

// Real App and MobileNav; only the heavy tab content and toolbar are stubbed.
vi.mock('@/components/TripToolbar', () => ({ default: () => null }));
vi.mock('@/components/GroupSetup', () => ({ default: () => <h2 id="party-heading">Travelling Party</h2> }));
vi.mock('@/components/CostLedger', () => ({ default: () => <h2 id="cost-ledger-heading">Cost Ledger</h2> }));
vi.mock('@/components/CostSummary', () => ({ default: () => <h2 id="cost-summary-heading">Cost Summary</h2> }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ to, search, children, ...props }: React.ComponentProps<'a'> & { to: string; search?: unknown }) => <a href={to} {...props}>{children}</a> }));

describe('Trip Cost FAQ on every mobile tab', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    act(() => { window.dispatchEvent(new Event('resize')); });
  });

  it('stays rendered and outside <main> on the party, costs and summary tabs', () => {
    render(<TripCostPage />);
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('data-viewport', 'mobile');
    for (const [tab, name] of [['party', 'Trip'], ['costs', 'Costs'], ['summary', 'Summary']] as const) {
      fireEvent.click(screen.getByRole('tab', { name }));
      expect(main).toHaveAttribute('data-mobile-tab', tab);
      const faq = screen.getByRole('region', { name: 'Trip Cost help' });
      expect(main).not.toContainElement(faq);
    }
  });
});
