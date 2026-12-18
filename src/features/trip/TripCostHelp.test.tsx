/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import TripCostHelp from './TripCostHelp';
import { resources } from '@/i18n';
import esES from '@/i18n/locales/es-ES';
import esMX from '@/i18n/locales/es-MX';
import frCA from '@/i18n/locales/fr-CA';
import frFR from '@/i18n/locales/fr-FR';

const en = resources.en.translation as Record<string, string>;
const helpKeys = Object.keys(en).filter((key) => key.startsWith('tripCostHelp'));

describe('TripCostHelp', () => {
  it('is a region labelled by an h2 whose native button toggles the answers', () => {
    render(<TripCostHelp />);
    const region = screen.getByRole('region', { name: 'Trip Cost help' });
    const heading = within(region).getByRole('heading', { level: 2, name: 'Trip Cost help' });
    expect(heading).toBeInTheDocument();
    expect(screen.getAllByRole('region')).toHaveLength(1);
    const toggle = within(heading).getByRole('button', { name: 'Trip Cost help' });
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle).toHaveAttribute('type', 'button');
    expect(toggle).toBeEnabled();
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toBeInTheDocument();
  });

  it('starts closed with its content inert and hidden, and opens without moving focus', () => {
    render(<TripCostHelp />);
    const toggle = screen.getByRole('button', { name: 'Trip Cost help' });
    const body = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(body).toHaveAttribute('inert');
    expect(body).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('heading', { level: 3 })).not.toBeInTheDocument();
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(body).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(toggle);
    expect(within(body).getAllByRole('heading', { level: 3 })).toHaveLength(6);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(body).toHaveAttribute('inert');
    expect(document.activeElement).toBe(toggle);
  });

  it('does not remember its state after a remount', () => {
    const { unmount } = render(<TripCostHelp />);
    fireEvent.click(screen.getByRole('button', { name: 'Trip Cost help' }));
    expect(screen.getByRole('button', { name: 'Trip Cost help' })).toHaveAttribute('aria-expanded', 'true');
    unmount();
    render(<TripCostHelp />);
    expect(screen.getByRole('button', { name: 'Trip Cost help' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps the answers within what the app does', () => {
    render(<TripCostHelp />);
    fireEvent.click(screen.getByRole('button', { name: 'Trip Cost help' }));
    const text = document.body.textContent ?? '';
    expect(text).toContain('does not send your trip');
    expect(text).toContain('Frankfurter');
    expect(text).not.toMatch(/offline|other devices|across devices|sync/i);
  });
});

describe('Trip Cost help translations', () => {
  const placeholders = (value: string) => [...value.matchAll(/{{\s*[\w.]+\s*}}/g)].map((m) => m[0]).sort();

  it('has every help key, with the same placeholders, in all four locales', () => {
    expect(helpKeys).toHaveLength(13);
    const locales = { 'fr-FR': frFR, 'fr-CA': frCA, 'es-ES': esES, 'es-MX': esMX } as Record<string, Record<string, string>>;
    for (const [code, catalog] of Object.entries(locales)) {
      for (const key of helpKeys) {
        expect(catalog[key], `${code} ${key}`).toBeTruthy();
        expect(placeholders(catalog[key]!), `${code} ${key}`).toEqual(placeholders(en[key]!));
      }
    }
  });
});

describe('Trip Cost help layout', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

  it('clears the fixed mobile navigation (58px) on mobile and tablet widths', () => {
    const mobile = css.match(/@media \(max-width: 479px\) \{ \.trip-cost-help \{ padding: ([^;]+); \} \}/);
    const tablet = css.match(/@media \(min-width: 480px\) and \(max-width: 767px\) \{ \.trip-cost-help \{ padding: ([^;]+); \} \}/);
    expect(mobile?.[1]).toMatch(/ 74px$/);
    expect(tablet?.[1]).toMatch(/ 74px$/);
  });
});
