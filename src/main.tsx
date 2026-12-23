import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { getRouter } from '@/router';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/500.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import '@fontsource/fraunces/700.css';
import '@fontsource/fraunces/700-italic.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/jetbrains-mono/800.css';
import '@/index.css';
import { activateLanguage } from '@/i18n';
import { useSettingsStore } from '@/store/settingsStore';
import { whenStoresHydrated } from '@/store/persist';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

const router = getRouter();
const root = createRoot(rootElement);

/** How long the first render waits for the translation before showing English; it switches once the load finishes. */
const LANGUAGE_LOAD_TIMEOUT_MS = 4000;

void whenStoresHydrated().then(() => {
  const languageReady = activateLanguage(useSettingsStore.getState().language, undefined, 'startup').catch(() => false);
  const languageTimeout = new Promise<void>((resolve) => { window.setTimeout(resolve, LANGUAGE_LOAD_TIMEOUT_MS); });

  void Promise.race([languageReady, languageTimeout]).finally(() => {
    root.render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
  });
});
