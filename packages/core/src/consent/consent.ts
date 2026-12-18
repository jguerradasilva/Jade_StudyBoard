// The user's confirmation, once per domain, that they may use a site's content for personal
// study (F23). It is stored on the device only and is not part of the sync file.
import { eq } from 'drizzle-orm';

import { nowText, type DbContext } from '../db/database';
import { domainConsents } from '../db/schema';
import { robotsInfoSchema, type RobotsInfo } from './robots';

export interface DomainConsent {
  domain: string;
  confirmedAt: string;
  /** What robots.txt said when the user confirmed. Null when it was not checked. */
  robots: RobotsInfo | null;
}

/**
 * The domain a consent covers: the host name in lower case, without a leading "www." and without
 * the port. Null for anything that is not an http or https address.
 */
export function domainOf(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
  return host === '' ? null : host;
}

export function getDomainConsent(context: DbContext, domain: string): DomainConsent | null {
  const row = context.db
    .select()
    .from(domainConsents)
    .where(eq(domainConsents.domain, domain))
    .get();
  if (!row) return null;
  const robots = robotsInfoSchema.safeParse(row.robots);
  return {
    domain: row.domain,
    confirmedAt: row.confirmedAt,
    robots: robots.success ? robots.data : null,
  };
}

/**
 * True when the user has to confirm before the first capture of this address. Pasted text has no
 * address and needs no confirmation. This reads the database only, so it works offline.
 */
export function needsDomainConsent(context: DbContext, url: string | null): boolean {
  if (url === null) return false;
  const domain = domainOf(url);
  // An address without a domain cannot be confirmed, so it cannot be captured either.
  if (domain === null) return true;
  return getDomainConsent(context, domain) === null;
}

/**
 * Stores the confirmation for the domain of `url`. A domain that is already confirmed keeps its
 * first confirmation.
 */
export function confirmDomainConsent(
  context: DbContext,
  input: { url: string; robots?: RobotsInfo | null },
): DomainConsent {
  const domain = domainOf(input.url);
  if (domain === null) throw new Error('Only http and https addresses can be confirmed.');
  const existing = getDomainConsent(context, domain);
  if (existing) return existing;
  const consent: DomainConsent = {
    domain,
    confirmedAt: nowText(context.clock),
    robots: input.robots ? robotsInfoSchema.parse(input.robots) : null,
  };
  context.db.insert(domainConsents).values(consent).run();
  return consent;
}
