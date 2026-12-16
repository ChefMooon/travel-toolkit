/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { routeTree } from '@/routeTree.gen';
import { useTripStore } from '@/store/tripStore';
import { useSaveSlotStore } from '@/store/saveSlotStore';
import { beginPersistWrite, finishPersistWrite, isPersistDurabilityUnsafe } from '@/store/persist/durability';

async function renderAt(path: string) {
  await useTripStore.persist.rehydrate();
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) });
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => { act(() => useTripStore.getState().resetTrip()); vi.unstubAllGlobals(); });
beforeEach(() => vi.stubGlobal('navigator', { locks: { request: async (_name: string, _opts: unknown, run: () => unknown) => run() } }));

describe('unsaved trip navigation guard', () => {
  it('lets a clean trip navigate through the brand without a warning', async () => {
    const router = await renderAt('/trip');
    await screen.findByRole('heading', { name: 'Cost Ledger' }, { timeout: 5000 });
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Go to home page' })); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByRole('dialog', { name: 'Leave with unsaved changes?' })).not.toBeInTheDocument();
  });

  it('lets the user stay or proceed from a dirty trip navigation warning', async () => {
    const router = await renderAt('/trip');
    await screen.findByRole('heading', { name: 'Cost Ledger' }, { timeout: 5000 });
    act(() => useTripStore.getState().setTripName('Unsaved trip'));

    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Go to home page' })); });
    const dialog = await screen.findByRole('dialog', { name: 'Leave with unsaved changes?' }, { timeout: 5000 });
    await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Stay' })); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/trip'));
    expect(useTripStore.getState().tripName).toBe('Unsaved trip');

    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Go to home page' })); });
    const secondDialog = await screen.findByRole('dialog', { name: 'Leave with unsaved changes?' }, { timeout: 5000 });
    await act(async () => { fireEvent.click(within(secondDialog).getByRole('button', { name: 'Leave' })); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('keeps the route warning active while a persisted write is pending', async () => {
    const router = await renderAt('/trip');
    await screen.findByRole('heading', { name: 'Cost Ledger' }, { timeout: 5000 });
    act(() => beginPersistWrite('trip'));
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Go to home page' })); });
    expect(await screen.findByRole('dialog', { name: 'Leave with unsaved changes?' })).toBeInTheDocument();
    act(() => finishPersistWrite('trip', false));
    await waitFor(() => expect(router.state.location.pathname).toBe('/trip'));
    act(() => finishPersistWrite('trip', true));
  });

  it('blocks navigation after the real trip autosave write is rejected', async () => {
    const router = await renderAt('/trip');
    await screen.findByRole('heading', { name: 'Cost Ledger' }, { timeout: 5000 });
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === 'travel-toolkit-trip-data') throw new DOMException('blocked', 'SecurityError');
      return originalSetItem.call(this, key, value);
    });
    act(() => useTripStore.getState().setTripName('Autosave failed'));
    await waitFor(() => expect(isPersistDurabilityUnsafe(['trip'])).toBe(true));
    act(() => useTripStore.getState().markClean());
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Go to home page' })); });
    expect(await screen.findByRole('dialog', { name: 'Leave with unsaved changes?' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trip');
  });

  it('keeps navigation guarded while a real save slot write is pending', async () => {
    const router = await renderAt('/trip');
    await screen.findByRole('heading', { name: 'Cost Ledger' }, { timeout: 5000 });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.stubGlobal('navigator', { locks: { request: async (name: string, _opts: unknown, run: () => unknown) => {
      if (name.endsWith('travel-toolkit-save-slots')) await gate;
      return run();
    } } });
    const save = useSaveSlotStore.getState().saveToSlot(0, useTripStore.getState().getSnapshot());
    await waitFor(() => expect(isPersistDurabilityUnsafe(['saveSlots'])).toBe(true));
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Go to home page' })); });
    expect(await screen.findByRole('dialog', { name: 'Leave with unsaved changes?' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/trip');
    release();
    await act(async () => { await save; });
  });

  it('does not block navigation when the current route is not Trip Cost', async () => {
    const router = await renderAt('/blog');
    await screen.findByRole('heading', { name: 'Blog' }, { timeout: 5000 });
    act(() => useTripStore.getState().setTripName('Changed elsewhere'));
    await act(async () => { await router.navigate({ to: '/' }); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(screen.queryByRole('dialog', { name: 'Leave with unsaved changes?' })).not.toBeInTheDocument();
  });
});
