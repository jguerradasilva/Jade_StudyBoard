import type { CollectionReadiness, StudyStats } from '@jade/core';
import { useEffect, useId, useState } from 'react';

import { call, messageOf } from './api';
import { WarningIcon } from './icons';

interface StatsScreenProps {
  collections: readonly { id: string; name: string }[];
}

function percent(rate: number | null): string {
  return rate === null ? '—' : `${String(Math.round(rate * 100))}%`;
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Reviews per day, one bar a day, with the same numbers as a table for screen readers. */
function ActivityChart({ activity }: { activity: StudyStats['activity'] }) {
  const tableId = useId();
  const [showTable, setShowTable] = useState(false);
  const max = Math.max(1, ...activity.map((day) => day.reviews));
  const total = activity.reduce((sum, day) => sum + day.reviews, 0);
  return (
    <section className="card" aria-labelledby={`${tableId}-heading`}>
      <div className="card-heading-row">
        <h2 id={`${tableId}-heading`}>Reviews, last {activity.length} days</h2>
        <button
          type="button"
          className="button small"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => {
            setShowTable((shown) => !shown);
          }}
        >
          {showTable ? 'Show chart' : 'Show table'}
        </button>
      </div>
      <p className="muted">{total} reviews in all.</p>
      {showTable ? (
        <table id={tableId} className="stats-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Reviews</th>
            </tr>
          </thead>
          <tbody>
            {activity.map((day) => (
              <tr key={day.date}>
                <td>{shortDate(day.date)}</td>
                <td>{day.reviews}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div
          className="bar-chart"
          role="img"
          aria-label={`Reviews per day, ${String(total)} in all`}
        >
          <div className="bar-chart-plot">
            {activity.map((day) => (
              <div
                key={day.date}
                className="bar-slot"
                data-tooltip={`${shortDate(day.date)}: ${String(day.reviews)} ${day.reviews === 1 ? 'review' : 'reviews'}`}
              >
                {day.reviews > 0 && (
                  <span
                    className="bar"
                    style={{ height: `${String((day.reviews / max) * 100)}%` }}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="bar-chart-axis muted">
            <span>{shortDate(activity[0]?.date ?? '')}</span>
            <span>Today</span>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Readiness by exam domain (MVP 3): the mean chance of recalling the domain's cards today, with
 * cards never reviewed counted as 0, and which domains have no cards yet.
 */
function DomainReadinessView({ readiness }: { readiness: CollectionReadiness }) {
  const headingId = useId();
  if (readiness.domains.length === 0) {
    return (
      <section className="card">
        <h2>Exam domains</h2>
        <p className="muted">
          Add the domains of the exam guide to this collection&apos;s profile to see how ready you
          are in each one.
        </p>
      </section>
    );
  }
  const gaps = readiness.domains.filter((domain) => domain.cards === 0);
  return (
    <section className="card" aria-labelledby={headingId}>
      <h2 id={headingId}>Exam domains</h2>
      <p>
        Ready: <strong>{percent(readiness.overall)}</strong> · {readiness.coverage.covered} of{' '}
        {readiness.coverage.total} domains have cards
        {readiness.outsideDomains > 0 &&
          ` · ${String(readiness.outsideDomains)} cards in no domain`}
      </p>
      <table className="domain-table">
        <thead>
          <tr>
            <th scope="col">Domain</th>
            <th scope="col">Cards</th>
            <th scope="col">Studied</th>
            <th scope="col">Ready</th>
          </tr>
        </thead>
        <tbody>
          {readiness.domains.map((domain) => (
            <tr key={domain.name}>
              <th scope="row">{domain.name}</th>
              <td>{domain.cards}</td>
              <td>{domain.studied}</td>
              <td>
                <span className="domain-ready">
                  <span className="domain-track" aria-hidden="true">
                    <span
                      className="domain-fill"
                      style={{ width: `${String(Math.round((domain.readiness ?? 0) * 100))}%` }}
                    />
                  </span>
                  {percent(domain.readiness)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {gaps.length > 0 && (
        <p className="muted">No cards yet: {gaps.map((domain) => domain.name).join(', ')}.</p>
      )}
    </section>
  );
}

/** Basic statistics (MVP 2): today, the streak, how often cards were remembered, and activity. */
export function StatsScreen({ collections }: StatsScreenProps) {
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [stats, setStats] = useState<StudyStats | null>(null);
  const [readiness, setReadiness] = useState<CollectionReadiness | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const selectId = useId();

  useEffect(() => {
    let live = true;
    call('stats:get', { collectionId }).then(
      (loaded) => {
        if (live) setStats(loaded);
      },
      (caught: unknown) => {
        if (live) setProblem(messageOf(caught));
      },
    );
    setReadiness(null);
    if (collectionId !== null) {
      call('stats:readiness', { collectionId }).then(
        (loaded) => {
          if (live) setReadiness(loaded);
        },
        (caught: unknown) => {
          if (live) setProblem(messageOf(caught));
        },
      );
    }
    return () => {
      live = false;
    };
  }, [collectionId]);

  return (
    <main className="work-area">
      <header className="work-header">
        <h1>Stats</h1>
        <div className="field inline">
          <label htmlFor={selectId}>Collection</label>
          <select
            id={selectId}
            value={collectionId ?? ''}
            onChange={(event) => {
              setCollectionId(event.target.value === '' ? null : event.target.value);
            }}
          >
            <option value="">All collections</option>
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
              </option>
            ))}
          </select>
        </div>
      </header>
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
      {stats && (
        <div className="stats">
          <ul className="stat-tiles">
            <li className="stat-tile">
              <span className="stat-value">{stats.dueToday}</span>
              <span className="muted">due today</span>
            </li>
            <li className="stat-tile">
              <span className="stat-value">{stats.reviewsToday}</span>
              <span className="muted">reviewed today</span>
            </li>
            <li className="stat-tile">
              <span className="stat-value">{stats.streakDays}</span>
              <span className="muted">
                {stats.streakDays === 1 ? 'day in a row' : 'days in a row'}
              </span>
            </li>
            <li className="stat-tile">
              <span className="stat-value">{percent(stats.retention.rate)}</span>
              <span className="muted">
                remembered ({stats.retention.remembered} of {stats.retention.reviewed}, 30 days)
              </span>
            </li>
          </ul>
          <section className="card">
            <h2>Cards</h2>
            <p>
              {stats.cards.total} cards: {stats.cards.new} new, {stats.cards.learning} learning,{' '}
              {stats.cards.review} in review.
            </p>
          </section>
          {readiness && <DomainReadinessView readiness={readiness} />}
          <ActivityChart activity={stats.activity} />
        </div>
      )}
    </main>
  );
}
