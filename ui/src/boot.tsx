import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FALLBACK_LOCALE } from '../../src/shared/locale';
import { App } from './App';
import { applyDocumentLocale, loadLocale } from './i18n';
import { initialLanguage } from './lib/prefs';

/**
 * How long the first render waits for the user's language. The dictionary is
 * a small file from the same local service, normally there in a few
 * milliseconds; past this, the panel shows in the built-in language and
 * switches when the file arrives (rather than staying blank).
 */
export const LOCALE_WAIT_MS = 1500;

/**
 * Renders the panel once the dictionary of the language it opens in is
 * loaded, so people who don't read Chinese never see a frame of it first.
 */
export async function startPanel(el: HTMLElement, waitMs = LOCALE_WAIT_MS): Promise<Root> {
  const locale = initialLanguage();
  applyDocumentLocale(locale);
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    // When it cannot load, English (the fallback language) rather than the built-in Chinese.
    loadLocale(locale)
      .catch(() => (locale === FALLBACK_LOCALE ? undefined : loadLocale(FALLBACK_LOCALE)))
      .catch(() => undefined),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, waitMs);
    }),
  ]);
  clearTimeout(timer);
  const root = createRoot(el);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return root;
}
