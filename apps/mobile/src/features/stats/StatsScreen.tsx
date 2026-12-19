// Basic statistics (MVP 2), the same numbers as the desktop Stats screen: core's getStudyStats.
import {
  getCollectionReadiness,
  getStudyStats,
  type CollectionReadiness,
  type DbContext,
  type StudyStats,
} from '@jade/core';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { readSummary } from '../../db/today';
import { useCoreQuery } from '../../db/useCoreQuery';
import { Button } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import {
  barHeights,
  cardsText,
  domainCardsText,
  percent,
  readinessText,
  reviewsText,
  shortDate,
} from './present';
import { useT } from '../../i18n';

const CHART_HEIGHT = 140;

export function StatsScreen() {
  const text = useT();
  const { value: summary } = useCoreQuery(readSummary);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const read = useCallback(
    (context: DbContext) => getStudyStats(context, { collectionId }),
    [collectionId],
  );
  const { value: stats } = useCoreQuery(read);
  const readReadiness = useCallback(
    (context: DbContext) =>
      collectionId === null ? null : getCollectionReadiness(context, collectionId),
    [collectionId],
  );
  const { value: readiness } = useCoreQuery(readReadiness);

  const scopes = [
    { id: null, name: text.stats.allCollections },
    ...summary.collections.map((entry) => ({ id: entry.id, name: entry.name })),
  ];

  return (
    <ScrollView style={common.screen} contentContainerStyle={common.content}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scopes}
        accessibilityRole="radiogroup"
        accessibilityLabel={text.stats.collection}
      >
        {scopes.map((scope) => {
          const selected = scope.id === collectionId;
          return (
            <Pressable
              key={scope.id ?? 'all'}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => {
                setCollectionId(scope.id);
              }}
              style={[styles.scope, selected && styles.scopeSelected]}
            >
              <Text style={[styles.scopeText, selected && styles.scopeTextSelected]}>
                {scope.name}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.tiles}>
        <Tile value={String(stats.dueToday)} label={text.stats.dueToday} />
        <Tile value={String(stats.reviewsToday)} label={text.stats.reviewedToday} />
        <Tile value={String(stats.streakDays)} label={text.stats.streak} />
        <Tile
          value={percent(stats.retention.rate)}
          label={text.stats.remembered(
            stats.retention.remembered,
            stats.retention.reviewed,
            stats.activity.length,
          )}
        />
      </View>

      <View style={common.card}>
        <Text style={common.heading} accessibilityRole="header">
          {text.stats.cardsTitle}
        </Text>
        <Text style={common.body}>{cardsText(stats.cards)}</Text>
      </View>

      {readiness !== null && <DomainReadinessView readiness={readiness} />}

      <ActivityChart activity={stats.activity} />
    </ScrollView>
  );
}

/** Readiness by exam domain (MVP 3), the same numbers as on the desktop. */
function DomainReadinessView({ readiness }: { readiness: CollectionReadiness }) {
  const text = useT();
  if (readiness.domains.length === 0) {
    return (
      <View style={common.card}>
        <Text style={common.heading} accessibilityRole="header">
          {text.stats.domainsTitle}
        </Text>
        <Text style={common.muted}>{text.stats.domainsEmpty}</Text>
      </View>
    );
  }
  const gaps = readiness.domains.filter((domain) => domain.cards === 0);
  return (
    <View style={common.card}>
      <Text style={common.heading} accessibilityRole="header">
        {text.stats.domainsTitle}
      </Text>
      <Text style={common.body}>{readinessText(readiness)}</Text>
      {readiness.domains.map((domain) => (
        <View
          key={domain.name}
          style={styles.domain}
          accessible
          accessibilityLabel={text.stats.domainLabel(
            domain.name,
            percent(domain.readiness),
            domainCardsText(domain),
          )}
        >
          <View style={styles.domainHead}>
            <Text style={[common.body, styles.grow]}>{domain.name}</Text>
            <Text style={styles.bold}>{percent(domain.readiness)}</Text>
          </View>
          <View style={styles.domainTrack}>
            <View
              style={[
                styles.domainFill,
                { width: `${String(Math.round((domain.readiness ?? 0) * 100))}%` },
              ]}
            />
          </View>
          <Text style={common.muted}>{domainCardsText(domain)}</Text>
        </View>
      ))}
      {gaps.length > 0 && (
        <Text style={common.muted}>
          {text.stats.gaps(gaps.map((domain) => domain.name).join(', '))}
        </Text>
      )}
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={[common.card, styles.tile]} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={common.muted}>{label}</Text>
    </View>
  );
}

/** Reviews per day, one bar a day. A tap on a day shows its number; the table has them all. */
function ActivityChart({ activity }: { activity: StudyStats['activity'] }) {
  const text = useT();
  const [showTable, setShowTable] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const heights = barHeights(activity);
  const total = activity.reduce((sum, day) => sum + day.reviews, 0);
  const pickedDay = picked === null ? undefined : activity[picked];
  return (
    <View style={common.card}>
      <View style={styles.headingRow}>
        <Text style={[common.heading, styles.grow]} accessibilityRole="header">
          {text.stats.lastDays(activity.length)}
        </Text>
        <Button
          label={showTable ? text.stats.showChart : text.stats.showTable}
          onPress={() => {
            setShowTable((shown) => !shown);
          }}
        />
      </View>
      <Text style={common.muted}>
        {pickedDay === undefined
          ? text.stats.inAll(reviewsText(total))
          : text.stats.dayReviews(shortDate(pickedDay.date), reviewsText(pickedDay.reviews))}
      </Text>
      {showTable ? (
        <View>
          <View style={[styles.tableRow, styles.tableHead]}>
            <Text style={[styles.tableCell, styles.bold]}>{text.stats.day}</Text>
            <Text style={[styles.tableNumber, styles.bold]}>{text.stats.reviewsColumn}</Text>
          </View>
          {activity.map((day) => (
            <View key={day.date} style={styles.tableRow}>
              <Text style={styles.tableCell}>{shortDate(day.date)}</Text>
              <Text style={styles.tableNumber}>{day.reviews}</Text>
            </View>
          ))}
        </View>
      ) : (
        <View>
          <View
            style={styles.plot}
            accessible
            accessibilityRole="image"
            accessibilityLabel={text.stats.chartLabel(total)}
          >
            {activity.map((day, index) => {
              const height = heights[index] ?? 0;
              return (
                <Pressable
                  key={day.date}
                  style={styles.slot}
                  onPress={() => {
                    setPicked((current) => (current === index ? null : index));
                  }}
                >
                  {height > 0 && (
                    <View
                      style={[
                        styles.bar,
                        picked === index && styles.barPicked,
                        { height: Math.max(2, height * CHART_HEIGHT) },
                      ]}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
          <View style={styles.axis}>
            <Text style={styles.axisText}>{shortDate(activity[0]?.date ?? '')}</Text>
            <Text style={styles.axisText}>{text.stats.today}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  domain: { gap: 4, paddingVertical: 4 },
  domainHead: { flexDirection: 'row', alignItems: 'center' },
  domainTrack: { height: 8, borderRadius: 4, backgroundColor: COLORS.border, overflow: 'hidden' },
  domainFill: { height: '100%', borderRadius: 4, backgroundColor: COLORS.primary },
  scopes: { gap: SPACING.small },
  scope: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: SPACING.medium,
    borderRadius: RADII.large,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  scopeSelected: { backgroundColor: COLORS.selected, borderColor: COLORS.primary },
  scopeText: { fontSize: 14, color: COLORS.text },
  scopeTextSelected: { color: COLORS.accentText, fontWeight: '600' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  tile: { flexBasis: '47%', flexGrow: 1, gap: 4 },
  tileValue: { fontSize: 26, fontWeight: '600', color: COLORS.text },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  grow: { flex: 1 },
  plot: {
    height: CHART_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  // 2px gaps between bars; the whole slot is the tap target.
  slot: { flex: 1, height: CHART_HEIGHT, justifyContent: 'flex-end', paddingHorizontal: 1 },
  bar: {
    backgroundColor: COLORS.primary,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  barPicked: { backgroundColor: COLORS.text },
  axis: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
  axisText: { fontSize: 12, color: COLORS.muted },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  tableHead: { borderBottomWidth: 1 },
  tableCell: { flex: 1, fontSize: 14, color: COLORS.text },
  tableNumber: { fontSize: 14, color: COLORS.text, textAlign: 'right', minWidth: 64 },
  bold: { fontWeight: '600' },
});
