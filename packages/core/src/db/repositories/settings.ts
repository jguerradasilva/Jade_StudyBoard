import { eq } from 'drizzle-orm';
import type { z } from 'zod';

import { nextUpdatedAt, nowText, type DbContext } from '../database';
import { settings } from '../schema';

/**
 * Reads a setting and validates it. Returns null when the key is not set or when the stored
 * value no longer matches the schema, so a caller always falls back to its default.
 * The API key is never a setting: it lives only in the system vault.
 */
export function getSetting<T>(context: DbContext, key: string, schema: z.ZodType<T>): T | null {
  const row = context.db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) return null;
  const parsed = schema.safeParse(row.value);
  return parsed.success ? parsed.data : null;
}

/**
 * Writes a setting. Like every synced record, a later write always gets a later `updatedAt`, even
 * when the clock did not move or went back (ADR 003).
 */
export function setSetting(context: DbContext, key: string, value: unknown): void {
  const existing = context.db
    .select({ updatedAt: settings.updatedAt })
    .from(settings)
    .where(eq(settings.key, key))
    .get();
  if (!existing) {
    context.db
      .insert(settings)
      .values({ key, value, updatedAt: nowText(context.clock) })
      .run();
    return;
  }
  context.db
    .update(settings)
    .set({ value, updatedAt: nextUpdatedAt(context.clock, existing.updatedAt) })
    .where(eq(settings.key, key))
    .run();
}
