import { endOfLocalDay, getWorkspaceSummary, type DbContext } from '@jade/core';

/** What the navigation shows: the collections with their numbers, today, on this device. */
export const readSummary = (context: DbContext) =>
  getWorkspaceSummary(context, { dayEnd: endOfLocalDay(context.clock.now()) });
