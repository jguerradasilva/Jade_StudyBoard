// The interface language (ADR 023): English or Brazilian Portuguese, or the system's. The main
// process keeps the choice on this computer and switches its own texts; this window switches the
// active language, and the App draws every screen again in it.
import { LOCALE_NAMES, LOCALES, setLocale, type Locale } from '@jade/core';
import { useEffect, useId, useState } from 'react';

import { call, messageOf } from './api';
import { t } from './i18n';

const SYSTEM = 'system';

export function LanguagePicker({ showHint = false }: { showHint?: boolean }) {
  const id = useId();
  const [chosen, setChosen] = useState<Locale | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void call('preferences:get', null).then(
      (preferences) => {
        setChosen(preferences.language);
      },
      (caught: unknown) => {
        setError(messageOf(caught));
      },
    );
  }, []);

  const choose = async (value: string) => {
    const language = value === SYSTEM ? null : (LOCALES.find((locale) => locale === value) ?? null);
    try {
      const preferences = await call('preferences:setLanguage', { language });
      setChosen(preferences.language);
      setError(null);
      setLocale(preferences.locale);
      document.documentElement.lang = preferences.locale;
    } catch (caught) {
      setError(messageOf(caught));
    }
  };

  const m = t().language;
  return (
    <div className="language-picker">
      <label className="field-label" htmlFor={id}>
        {m.label}
      </label>
      <select
        id={id}
        className="text-input"
        value={chosen === undefined ? SYSTEM : (chosen ?? SYSTEM)}
        disabled={chosen === undefined}
        aria-describedby={showHint ? `${id}-hint` : undefined}
        onChange={(event) => void choose(event.target.value)}
      >
        <option value={SYSTEM}>{m.followSystem}</option>
        {LOCALES.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {LOCALE_NAMES[locale]}
          </option>
        ))}
      </select>
      {showHint && (
        <p id={`${id}-hint`} className="hint left">
          {m.hint}
        </p>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
