# 020. Alerts when a source page changes, checked on a new capture

- Status: proposed
- Date: 2026-12-19
- Brief reference: Roadmap (MVP 3: "alerts when the source page changes and the cards may be
  out of date"), F12, D2 (local-first)

## Context

Course pages change: a limit is raised, a feature is renamed. A card drafted from the old page
then teaches something wrong. The app keeps no copy of a page after its drafts are saved, and
there is no backend that could watch pages. Many study pages need the user's login, which only
the capture browser has, so fetching them from the app would mostly return a login page.

Each saved card keeps its page address and an excerpt quoted word for word from the page
(F12). That excerpt is the part of the page the card depends on.

## Decision

- The check runs as soon as the user captures a page again, on either app, before and whether
  or not drafts are asked for. It needs no network request of its own and no request to Claude.
- The saved cards of every collection whose address names the same page (scheme, host, path
  without a final slash, and query; not the fragment) are looked up. A card's address was stored
  without its query only when it was too long to store; only for such a captured address does
  the address without the query match too. Each one whose excerpt is
  not in the new capture gets an alert. The whole captured page counts, hidden content and page
  furniture included, even when the user kept only some parts for drafting. Text is compared
  as drafting compares excerpts (case, accents and punctuation do not count). A card whose
  excerpt is found again loses its alert.
- Alerts are kept in a new table, `source_alerts` (migration `0003_source_alerts`), on this
  device only, like drafts. They are not in the sync file and not in exports: any device that
  captures the page again finds the same thing.
- The collection shows how many cards are marked, a filter for them, and "Page changed" on each
  one. The card editor says when the page was captured again and offers "Mark as checked".
  Saving an edit of the card also removes its alert. Right after a capture, both apps say how
  many saved cards of the page were marked.

## Consequences

- No background work and no fetching: a page that changes but is never captured again raises
  nothing. A scheduled check of public pages could come later; it would need its own ADR.
- A card whose excerpt was never found on the page (drafting warns about these) is marked on
  the next capture too. That is wanted: its source cannot be confirmed.
- An alert raised on the desktop is not seen on the phone until the page is captured there.
- A page whose address changes (a moved lesson) is not matched.
