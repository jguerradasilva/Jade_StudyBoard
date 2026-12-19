// The language of the interface (ADR 023). One language is active at a time in each process; the
// apps set it from the device preference, or from the system when the user chose none, and draw
// the screens again when it changes. Prompts sent to Claude are not translated: the language of
// the cards is the profile's (F3).

/** The interface languages, English first: it is the fallback. */
export const LOCALES = ['en', 'pt-BR'] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language named in itself, so a user who cannot read the current one still finds theirs. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  'pt-BR': 'Português (Brasil)',
};

/** The interface language for a system language tag: any Portuguese gives pt-BR, else English. */
export function resolveLocale(tag: string | null | undefined): Locale {
  const lower = (tag ?? '').trim().toLowerCase().replace('_', '-');
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt-BR';
  return 'en';
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

let active: Locale = 'en';
const listeners = new Set<(locale: Locale) => void>();

export function getLocale(): Locale {
  return active;
}

/** Makes a language the active one and tells the listeners. */
export function setLocale(locale: Locale): void {
  if (locale === active) return;
  active = locale;
  for (const listener of listeners) listener(locale);
}

/** Calls `listener` whenever the language changes. Returns the function that stops it. */
export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The catalog of the active language, from one catalog per language. */
export function pick<Messages>(catalogs: Readonly<Record<Locale, Messages>>): Messages {
  return catalogs[active];
}

/** A number written the way the active language writes it: "1.5" or "1,5". */
export function formatNumber(value: number, maximumFractionDigits = 1): string {
  return new Intl.NumberFormat(active, { maximumFractionDigits }).format(value);
}

/** A calendar date (YYYY-MM-DD) written the way the active language writes it. */
export function formatDay(day: string): string {
  const [year, month, date] = day.slice(0, 10).split('-').map(Number);
  if (year === undefined || month === undefined || date === undefined) return day;
  const at = new Date(Date.UTC(year, month - 1, date));
  if (Number.isNaN(at.getTime())) return day;
  return new Intl.DateTimeFormat(active, { dateStyle: 'medium', timeZone: 'UTC' }).format(at);
}
