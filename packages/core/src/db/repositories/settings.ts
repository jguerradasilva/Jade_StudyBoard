import { eq } from 'drizzle-orm';
import type { z } from 'zod';

import { nowText, type DbContext } from '../database';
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

export function setSetting(context: DbContext, key: string, value: unknown): void {
  const updatedAt = nowText(context.clock);
  context.db
    .insert(settings)
    .values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt } })
    .run();
}
