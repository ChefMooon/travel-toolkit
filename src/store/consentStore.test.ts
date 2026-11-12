import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useConsentStore } from '@/store/consentStore';
import { resetVersionedStorageSession } from '@/store/persist';
import { seedPersisted } from './persistTestHelpers';

afterEach(() => resetVersionedStorageSession());

describe('consentStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useConsentStore.getState().resetConsent();
  });

  it('defaults to unset consent with analytics disabled', () => {
    const state = useConsentStore.getState();
    expect(state.consentChoice).toBe('unset');
    expect(state.analyticsConsent).toBe(false);
  });

  it('acceptAll enables analytics consent', () => {
    useConsentStore.getState().acceptAll();
    const state = useConsentStore.getState();
    expect(state.consentChoice).toBe('accepted');
    expect(state.analyticsConsent).toBe(true);
  });

  it('rejectAll disables analytics consent', () => {
    useConsentStore.getState().acceptAll();
    useConsentStore.getState().rejectAll();
    const state = useConsentStore.getState();
    expect(state.consentChoice).toBe('rejected');
    expect(state.analyticsConsent).toBe(false);
  });

  it('resetConsent returns to default state', () => {
    useConsentStore.getState().acceptAll();
    useConsentStore.getState().resetConsent();
    const state = useConsentStore.getState();
    expect(state.consentChoice).toBe('unset');
    expect(state.analyticsConsent).toBe(false);
  });

  it('consent: an invalid stored choice falls back', async () => {
    seedPersisted('travel-toolkit-consent-data', { consentChoice: 'maybe', analyticsConsent: false }, 0);
    await useConsentStore.persist.rehydrate();
    expect(useConsentStore.getState().consentChoice).toBe('unset');
  });
});
