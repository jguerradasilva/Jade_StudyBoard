import { getLocale, type CollectionReadiness, type StudyStats } from '@jade/core';
import { useEffect, useId, useState } from 'react';

import { call, messageOf } from './api';
import { WarningIcon } from './icons';
import { t } from './i18n';

interface StatsScreenProps {
  collections: readonly { id: string; name: string }[];
}

function percent(rate: number | null): string {
  return rate === null ? '—' : `${String(Math.round(rate * 100))}%`;
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(getLocale(), {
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
  const m = t().stats;
  return (
    <section className="card" aria-labelledby={`${tableId}-heading`}>
      <div className="card-heading-row">
        <h2 id={`${tableId}-heading`}>{m.reviewsLastDays(activity.length)}</h2>
        <button
          type="button"
          className="button small"
          aria-expanded={showTable}
          aria-controls={tableId}
          onClick={() => {
            setShowTable((shown) => !shown);
          }}
        >
          {showTable ? m.showChart : m.showTable}
        </button>
      </div>
      <p className="muted">{m.reviewsInAll(total)}</p>
      {showTable ? (
        <table id={tableId} className="stats-table">
          <thead>
            <tr>
              <th scope="col">{m.day}</th>
              <th scope="col">{m.reviews}</th>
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
        <div className="bar-chart" role="img" aria-label={m.chartLabel(total)}>
          <div className="bar-chart-plot">
            {activity.map((day) => (
              <div
                key={day.date}
                className="bar-slot"
                data-tooltip={m.dayReviews(shortDate(day.date), day.reviews)}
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
            <span>{m.today}</span>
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
  const m = t().stats;
  if (readiness.domains.length === 0) {
    return (
      <section className="card">
        <h2>{m.domainsTitle}</h2>
        <p className="muted">{m.domainsEmpty}</p>
      </section>
    );
  }
  const gaps = readiness.domains.filter((domain) => domain.cards === 0);
  return (
    <section className="card" aria-labelledby={headingId}>
      <h2 id={headingId}>{m.domainsTitle}</h2>
      <p>
        {m.ready}
        <strong>{percent(readiness.overall)}</strong>
        {m.covered(readiness.coverage.covered, readiness.coverage.total)}
        {readiness.outsideDomains > 0 && m.outside(readiness.outsideDomains)}
      </p>
      <table className="domain-table">
        <thead>
          <tr>
            <th scope="col">{m.domain}</th>
            <th scope="col">{m.cards}</th>
            <th scope="col">{m.studied}</th>
            <th scope="col">{m.readyColumn}</th>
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
        <p className="muted">{m.gaps(gaps.map((domain) => domain.name).join(', '))}</p>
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

  const m = t().stats;
  return (
    <main className="work-area">
      <header className="work-header">
        <h1>{m.title}</h1>
        <div className="field inline">
          <label htmlFor={selectId}>{m.collection}</label>
          <select
            id={selectId}
            value={collectionId ?? ''}
            onChange={(event) => {
              setCollectionId(event.target.value === '' ? null : event.target.value);
            }}
          >
            <option value="">{m.all}</option>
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
              <span className="muted">{m.dueToday}</span>
            </li>
            <li className="stat-tile">
              <span className="stat-value">{stats.reviewsToday}</span>
              <span className="muted">{m.reviewedToday}</span>
            </li>
            <li className="stat-tile">
              <span className="stat-value">{stats.streakDays}</span>
              <span className="muted">{m.streak(stats.streakDays)}</span>
            </li>
            <li className="stat-tile">
              <span className="stat-value">{percent(stats.retention.rate)}</span>
              <span className="muted">
                {m.remembered(stats.retention.remembered, stats.retention.reviewed)}
              </span>
            </li>
          </ul>
          <section className="card">
            <h2>{m.cardsTitle}</h2>
            <p>
              {m.cardStates(
                stats.cards.total,
                stats.cards.new,
                stats.cards.learning,
                stats.cards.review,
              )}
            </p>
          </section>
          {readiness && <DomainReadinessView readiness={readiness} />}
          <ActivityChart activity={stats.activity} />
        </div>
      )}
    </main>
  );
}
