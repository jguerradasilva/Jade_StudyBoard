// Choices that belong to one device and are never synced: which model drafts cards on this
// computer or phone, and whether this device shows a daily reminder (F1, F21). Both apps read and
// write them through these functions, so the defaults and the reminder rule are the same.
import { z } from 'zod';

import { DEFAULT_DRAFT_MODEL, DRAFT_MODELS, type DraftModel } from '../claude/draft';
import {
  DEFAULT_PROVIDER,
  LISTED_PROVIDERS,
  type ListedProvider,
  MODEL_ID_PATTERN,
  PROVIDER_NAMES,
  PROVIDERS,
  suggestModel,
  type Provider,
} from '../claude/providers';
import type { DbContext } from '../db/database';
import { getSetting, setSetting } from '../db/repositories/settings';
import { endOfLocalDay } from '../scheduling/day';
import { getWorkspaceSummary } from './workspace';
import { coreMessages, LOCALES, resolveLocale, type Locale } from '../i18n/index';

const KEY_DRAFT_MODEL = 'device.draftModel';
const KEY_DRAFT_VIA = 'device.draftVia';
const KEY_PROVIDER = 'device.provider';
const KEY_PROVIDER_MODELS = 'device.providerModels';
const KEY_REMINDER = 'device.reminder';
const KEY_LANGUAGE = 'device.language';
const KEY_REMINDER_SHOWN_ON = 'device.reminderShownOn';
const KEY_ANSWER_SOUNDS = 'device.answerSounds';

const MINUTE_MS = 60_000;

export interface ReminderPreference {
  enabled: boolean;
  /** Local time of day, `HH:MM` on a 24-hour clock. */
  time: string;
}

/**
 * How this device asks Claude (ADR 022): with the user's API key, or through the Claude chat, the
 * user copying each prompt there and pasting the answer back.
 */
export const DRAFT_VIA = ['api', 'chat'] as const;
export type DraftVia = (typeof DRAFT_VIA)[number];
/** How Settings names each way for a provider, in the active language. */
export function draftViaLabels(provider: Provider = DEFAULT_PROVIDER): Record<DraftVia, string> {
  const names = PROVIDER_NAMES[provider];
  const labels = coreMessages().draftVia;
  return { api: labels.api(names.company), chat: labels.chat(names.assistant) };
}

export interface DevicePreferences {
  draftModel: DraftModel;
  draftVia: DraftVia;
  reminder: ReminderPreference;
  /** The interface language chosen on this device, or null to follow the system (ADR 023). */
  language: Locale | null;
  /** Who answers on this device (ADR 028). `draftModel` is the model when it is Anthropic. */
  provider: Provider;
  /** The model chosen for each other provider. Null until the user chose one. */
  providerModels: Record<ListedProvider, string | null>;
  /** A short sound marks a right and a wrong answer in a review (ADR 033). On by default. */
  answerSounds: boolean;
}

export const DEFAULT_REMINDER: ReminderPreference = { enabled: false, time: '09:00' };

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const reminderSchema = z.strictObject({ enabled: z.boolean(), time: timeSchema });
const modelSchema = z.enum(DRAFT_MODELS);
const languageSchema = z.enum([...LOCALES, 'system']);
const providerSchema = z.enum(PROVIDERS);
const modelIdSchema = z.string().regex(MODEL_ID_PATTERN);
const providerModelsSchema = z.object({
  openai: modelIdSchema.nullable().catch(null),
  gemini: modelIdSchema.nullable().catch(null),
});

function languageOf(stored: z.infer<typeof languageSchema> | null): Locale | null {
  return stored === null || stored === 'system' ? null : stored;
}

export function getDevicePreferences(context: DbContext): DevicePreferences {
  return {
    draftModel: getSetting(context, KEY_DRAFT_MODEL, modelSchema) ?? DEFAULT_DRAFT_MODEL,
    draftVia: getSetting(context, KEY_DRAFT_VIA, z.enum(DRAFT_VIA)) ?? 'api',
    reminder: getSetting(context, KEY_REMINDER, reminderSchema) ?? DEFAULT_REMINDER,
    language: languageOf(getSetting(context, KEY_LANGUAGE, languageSchema)),
    provider: getSetting(context, KEY_PROVIDER, providerSchema) ?? DEFAULT_PROVIDER,
    providerModels: getSetting(context, KEY_PROVIDER_MODELS, providerModelsSchema) ?? {
      openai: null,
      gemini: null,
    },
    answerSounds: getSetting(context, KEY_ANSWER_SOUNDS, z.boolean()) ?? true,
  };
}

/** Turns the sounds of a review on or off on this device (ADR 033). */
export function setAnswerSounds(context: DbContext, enabled: boolean): DevicePreferences {
  setSetting(context, KEY_ANSWER_SOUNDS, z.boolean().parse(enabled));
  return getDevicePreferences(context);
}

/** The model that answers with the API on this device, or null when none was chosen yet. */
export function activeModel(preferences: DevicePreferences): string | null {
  return preferences.provider === 'anthropic'
    ? preferences.draftModel
    : preferences.providerModels[preferences.provider];
}

/** Throws a `ZodError` for a provider the app does not have. */
export function setProvider(context: DbContext, provider: string): DevicePreferences {
  setSetting(context, KEY_PROVIDER, providerSchema.parse(provider));
  return getDevicePreferences(context);
}

/**
 * The model of OpenAI or Gemini to use, as the provider lists it. Throws a `ZodError` for
 * Anthropic (its models are the tested list of `setDraftModel`) or for a text that cannot be a
 * model id.
 */
export function setProviderModel(
  context: DbContext,
  provider: string,
  model: string,
): DevicePreferences {
  const listed = z.enum(LISTED_PROVIDERS).parse(provider);
  const models = { ...getDevicePreferences(context).providerModels };
  models[listed] = modelIdSchema.parse(model);
  setSetting(context, KEY_PROVIDER_MODELS, models);
  return getDevicePreferences(context);
}

/** Throws a `ZodError` for a model outside the tested list. */
/**
 * After a key of OpenAI or Gemini worked: when no model was chosen for that provider yet, the
 * one `suggestModel` picks from what the provider listed becomes the choice. A choice the user
 * already made is left alone.
 */
export function adoptSuggestedModel(
  context: DbContext,
  provider: ListedProvider,
  listed: readonly string[],
): DevicePreferences {
  const preferences = getDevicePreferences(context);
  if (preferences.providerModels[provider] !== null) return preferences;
  const suggested = suggestModel(provider, listed);
  return suggested === null ? preferences : setProviderModel(context, provider, suggested);
}

export function setDraftModel(context: DbContext, model: string): DevicePreferences {
  setSetting(context, KEY_DRAFT_MODEL, modelSchema.parse(model));
  return getDevicePreferences(context);
}

/** Throws a `ZodError` for anything but `api` or `chat`. */
export function setDraftVia(context: DbContext, via: string): DevicePreferences {
  setSetting(context, KEY_DRAFT_VIA, z.enum(DRAFT_VIA).parse(via));
  return getDevicePreferences(context);
}

/** Throws a `ZodError` for a language the app does not have. Null follows the system. */
export function setLanguage(context: DbContext, language: string | null): DevicePreferences {
  // Stored as 'system' when the user follows the system: a setting is never null.
  setSetting(context, KEY_LANGUAGE, languageSchema.parse(language ?? 'system'));
  return getDevicePreferences(context);
}

/** The interface language for this device: the chosen one, or the system's. */
export function interfaceLanguage(context: DbContext, systemTag: string | null): Locale {
  return getDevicePreferences(context).language ?? resolveLocale(systemTag);
}

/** Throws a `ZodError` for a time that is not `HH:MM`. */
export function setReminder(context: DbContext, reminder: ReminderPreference): DevicePreferences {
  setSetting(context, KEY_REMINDER, reminderSchema.parse(reminder));
  return getDevicePreferences(context);
}

/** `YYYY-MM-DD` of the local day that contains `now`. */
function localDate(now: Date, timezoneOffsetMinutes?: number): string {
  const local =
    timezoneOffsetMinutes === undefined
      ? new Date(now.getTime() - now.getTimezoneOffset() * MINUTE_MS)
      : new Date(now.getTime() - timezoneOffsetMinutes * MINUTE_MS);
  return local.toISOString().slice(0, 10);
}

/** Minutes since local midnight. */
function localMinutes(now: Date, timezoneOffsetMinutes?: number): number {
  if (timezoneOffsetMinutes === undefined) return now.getHours() * 60 + now.getMinutes();
  const local = new Date(now.getTime() - timezoneOffsetMinutes * MINUTE_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

export interface DueReminder {
  /** Cards to study today, due and new. */
  count: number;
  title: string;
  body: string;
}

/**
 * The reminder to show now, or null. A reminder is shown at most once a local day, at or after
 * the chosen time, and only when there are cards to study. Showing it is recorded here, so the
 * app calls this on a timer and shows what it gets.
 * `timezoneOffsetMinutes` has the meaning of `Date.prototype.getTimezoneOffset`; without it the
 * device's time zone is used.
 */
export function takeDueReminder(
  context: DbContext,
  timezoneOffsetMinutes?: number,
): DueReminder | null {
  const { reminder } = getDevicePreferences(context);
  if (!reminder.enabled) return null;
  const now = context.clock.now();
  const today = localDate(now, timezoneOffsetMinutes);
  if (getSetting(context, KEY_REMINDER_SHOWN_ON, z.string()) === today) return null;
  if (localMinutes(now, timezoneOffsetMinutes) < minutesOf(reminder.time)) return null;
  const { reviewCount } = getWorkspaceSummary(context, {
    dayEnd: endOfLocalDay(now, timezoneOffsetMinutes),
  });
  if (reviewCount === 0) return null;
  setSetting(context, KEY_REMINDER_SHOWN_ON, today);
  return {
    count: reviewCount,
    title: coreMessages().reminder.title,
    body: coreMessages().reminder.body(reviewCount),
  };
}

export interface PlannedReminder extends DueReminder {
  /** When to show it. */
  at: Date;
}

/**
 * The next reminder to schedule ahead, for a device that cannot check on a timer while the app is
 * closed (Android). It is at the chosen time today, if that is still ahead and not shown yet, or
 * else tomorrow; and only when cards will be waiting then. The app schedules it again each time it
 * opens or goes to the background, so the count follows the reviews.
 */
export function planReminder(
  context: DbContext,
  timezoneOffsetMinutes?: number,
): PlannedReminder | null {
  const { reminder } = getDevicePreferences(context);
  if (!reminder.enabled) return null;
  const now = context.clock.now();
  const todayEnd = endOfLocalDay(now, timezoneOffsetMinutes);
  const shownToday =
    getSetting(context, KEY_REMINDER_SHOWN_ON, z.string()) ===
    localDate(now, timezoneOffsetMinutes);
  const minutes = minutesOf(reminder.time);
  const atToday =
    timezoneOffsetMinutes === undefined
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minutes)
      : new Date(todayEnd.getTime() - 24 * 60 * MINUTE_MS + minutes * MINUTE_MS);
  const today = !shownToday && atToday.getTime() > now.getTime();
  const at = today
    ? atToday
    : timezoneOffsetMinutes === undefined
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, minutes)
      : new Date(atToday.getTime() + 24 * 60 * MINUTE_MS);
  const { reviewCount } = getWorkspaceSummary(context, {
    dayEnd: endOfLocalDay(at, timezoneOffsetMinutes),
  });
  if (reviewCount === 0) return null;
  return {
    at,
    count: reviewCount,
    title: coreMessages().reminder.title,
    body: coreMessages().reminder.body(reviewCount),
  };
}

/** How many days of reminders a device that cannot check on a timer schedules ahead. */
export const REMINDER_DAYS_AHEAD = 7;

/**
 * The reminders to schedule ahead for the next days, so they keep coming while the app stays
 * closed: the first as `planReminder` gives it, then one a day at the chosen time with the count
 * of cards due by the end of that day if no review happens before. Days with nothing due are
 * left out. Opening the app plans them again with the real counts.
 */
export function planReminders(
  context: DbContext,
  days: number = REMINDER_DAYS_AHEAD,
  timezoneOffsetMinutes?: number,
): PlannedReminder[] {
  const { reminder } = getDevicePreferences(context);
  if (!reminder.enabled) return [];
  const first = planReminder(context, timezoneOffsetMinutes);
  const now = context.clock.now();
  const minutes = minutesOf(reminder.time);
  // The first day the plan may use: today when its time is still ahead and nothing was shown.
  const shownToday =
    getSetting(context, KEY_REMINDER_SHOWN_ON, z.string()) ===
    localDate(now, timezoneOffsetMinutes);
  const todayEnd = endOfLocalDay(now, timezoneOffsetMinutes);
  const atOn = (offsetDays: number) =>
    timezoneOffsetMinutes === undefined
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, 0, minutes)
      : new Date(todayEnd.getTime() + (offsetDays - 1) * 24 * 60 * MINUTE_MS + minutes * MINUTE_MS);
  const start = !shownToday && atOn(0).getTime() > now.getTime() ? 0 : 1;

  const planned: PlannedReminder[] = [];
  for (let offset = start; offset < start + days; offset += 1) {
    const at = atOn(offset);
    if (first !== null && at.getTime() === first.at.getTime()) {
      planned.push(first);
      continue;
    }
    const { reviewCount } = getWorkspaceSummary(context, {
      dayEnd: endOfLocalDay(at, timezoneOffsetMinutes),
    });
    if (reviewCount === 0) continue;
    planned.push({
      at,
      count: reviewCount,
      title: coreMessages().reminder.title,
      body: coreMessages().reminder.body(reviewCount),
    });
  }
  return planned;
}
