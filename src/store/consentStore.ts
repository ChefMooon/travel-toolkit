import { createPersistedStore, pickField, readRecord } from '@/store/persist';

export type ConsentChoice = 'unset' | 'accepted' | 'rejected';

interface ConsentStore {
  consentChoice: ConsentChoice;
  analyticsConsent: boolean;
  acceptAll: () => void;
  rejectAll: () => void;
  resetConsent: () => void;
}

export const useConsentStore = createPersistedStore<ConsentStore, { consentChoice: ConsentChoice; analyticsConsent: boolean }>({
  id: 'consent',
  version: 0,
  scope: 'device-local',
  partialize: (state) => ({ consentChoice: state.consentChoice, analyticsConsent: state.analyticsConsent }),
  validate: (persisted, current) => {
    const { value, issues } = readRecord(persisted);
    const picked = {
      consentChoice: pickField(value, 'consentChoice', (field): field is ConsentChoice => field === 'unset' || field === 'accepted' || field === 'rejected', current.consentChoice, issues),
      analyticsConsent: pickField(value, 'analyticsConsent', (field): field is boolean => typeof field === 'boolean', current.analyticsConsent, issues),
    };
    return { value: { ...current, ...picked }, issues };
  },
}, (set) => ({
  consentChoice: 'unset',
  analyticsConsent: false,
  acceptAll: () => set({ consentChoice: 'accepted', analyticsConsent: true }),
  rejectAll: () => set({ consentChoice: 'rejected', analyticsConsent: false }),
  resetConsent: () => set({ consentChoice: 'unset', analyticsConsent: false }),
}));
