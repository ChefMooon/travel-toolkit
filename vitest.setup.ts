/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import '@testing-library/jest-dom';
import { expect, afterEach } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import i18n from '@/i18n';
import { useDisclosureStore } from '@/store/disclosureStore';
import { resetVersionedStorageSession } from '@/store/persist/versionedStorage';
import { resetPersistDurability } from '@/store/persist/durability';
import { resetCoordinatedStoreSessions } from '@/store/persist/createPersistedStore';

const lockQueues = new Map<string, Promise<void>>();
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    request: async (name: string, _options: unknown, run: () => unknown) => {
      const previous = lockQueues.get(name) ?? Promise.resolve();
      let release!: () => void;
      const next = previous.then(() => new Promise<void>((resolve) => { release = resolve; }));
      lockQueues.set(name, next);
      await previous;
      try { return await run(); }
      finally {
        release();
        if (lockQueues.get(name) === next) lockQueues.delete(name);
      }
    },
  },
});

expect.extend(matchers);

// Cleanup after each test
afterEach(async () => {
  resetVersionedStorageSession();
  resetPersistDurability();
  resetCoordinatedStoreSessions();
  cleanup();
  if (i18n.resolvedLanguage !== 'en') {
    await i18n.changeLanguage('en');
  }
  document.documentElement.lang = 'en';
  document.documentElement.dir = 'ltr';
  useDisclosureStore.setState({ open: {} });
  try {
    window.localStorage.removeItem('travel-toolkit-ui-state');
  } catch {
    // ignore storage failures in tests that mock localStorage
  }
});
