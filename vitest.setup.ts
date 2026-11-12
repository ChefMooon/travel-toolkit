/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import '@testing-library/jest-dom';
import { expect, afterEach } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import i18n from '@/i18n';
import { useDisclosureStore } from '@/store/disclosureStore';
import { resetVersionedStorageSession } from '@/store/persist/versionedStorage';

expect.extend(matchers);

// Cleanup after each test
afterEach(async () => {
  resetVersionedStorageSession();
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
