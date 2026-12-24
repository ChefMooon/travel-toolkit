import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { routeTree } from '@/routeTree.gen';
import { useTripStore } from '@/store/tripStore';

function renderCountdown(initialEntry: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  });

  render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  useTripStore.getState().resetTrip();
  window.localStorage.clear();
});

describe('countdown route', () => {
  it('prefills the trip dates when opened from the trip', async () => {
    useTripStore.getState().setTripDates('2999-01-01', '2999-01-05');

    renderCountdown('/countdown?fromTrip=true');

    expect(await screen.findByLabelText('Start date')).toHaveValue('2999-01-01');
    expect(screen.getByLabelText('End date (optional)')).toHaveValue('2999-01-05');
  });

  it('starts empty when opened directly', async () => {
    useTripStore.getState().setTripDates('2999-01-01', '2999-01-05');

    renderCountdown('/countdown');

    expect(await screen.findByLabelText('Start date')).toHaveValue('');
    expect(screen.getByLabelText('End date (optional)')).toHaveValue('');
  });
});
