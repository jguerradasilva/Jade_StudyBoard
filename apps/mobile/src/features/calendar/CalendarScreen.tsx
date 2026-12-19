// The calendar (MVP 4, ADR 025): a month with what each day holds, the chosen day under it, and
// the form to add or change an entry. The month, the day and the form are read by core, as on
// the desktop.
import {
  coreMessages,
  createEvent,
  currentMonth,
  deleteEvent,
  emptyEventForm,
  EVENT_KINDS,
  eventFormOf,
  getCalendarMonth,
  getLocale,
  listCollections,
  readEventForm,
  shiftMonth,
  STUDY_LIMITS,
  updateEvent,
  type CalendarDay,
  type CalendarEvent,
  type DbContext,
  type EventForm,
  type EventFormErrors,
  type EventKind,
} from '@jade/core';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { useCoreQuery } from '../../db/useCoreQuery';
import { useT } from '../../i18n';
import { Button, Field, Segmented } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';

/** A calendar date has no time zone: it is formatted as the UTC day it names. */
function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(getLocale(), {
    ...options,
    timeZone: 'UTC',
  });
}

const KIND_COLORS: Record<EventKind, { text: string; surface: string }> = {
  study: { text: COLORS.selectedText, surface: COLORS.selected },
  exam: { text: COLORS.warning, surface: COLORS.warningSurface },
  other: { text: COLORS.text, surface: COLORS.choiceSurface },
};

function FieldError({ message }: { message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

function EntryForm({
  editing,
  date,
  onDone,
}: {
  editing: CalendarEvent | null;
  date: string;
  /** Saved (with the day the entry is on) or cancelled (null). */
  onDone: (savedOn: string | null) => void;
}) {
  const text = useT();
  const m = text.calendar;
  const context = useDatabase();
  const [form, setForm] = useState<EventForm>(() =>
    editing ? eventFormOf(editing) : emptyEventForm(date),
  );
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const { value: collections } = useCoreQuery(listCollections);
  const kinds = coreMessages().study.eventKinds;
  const set = (patch: Partial<EventForm>) => {
    setForm((now) => ({ ...now, ...patch }));
  };

  const save = () => {
    const read = readEventForm(form);
    if (!read.ok) {
      setErrors(read.errors);
      return;
    }
    try {
      if (editing) updateEvent(context, editing.id, read.data);
      else createEvent(context, read.data);
      onDone(read.data.date);
    } catch {
      setProblem(coreMessages().study.eventGone);
    }
  };

  return (
    <View style={common.card}>
      <Text style={common.heading} accessibilityRole="header">
        {editing ? m.editEntry : m.addEntry}
      </Text>
      <Field
        label={m.entryTitle}
        autoFocus
        maxLength={STUDY_LIMITS.maxTitleLength}
        value={form.title}
        onChangeText={(title) => {
          set({ title });
        }}
      />
      <FieldError message={errors.title} />
      <Field
        label={m.date}
        hint={m.dateHint}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        value={form.date}
        onChangeText={(next) => {
          set({ date: next });
        }}
      />
      <FieldError message={errors.date} />
      <Field
        label={m.time}
        hint={m.timeHint}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        value={form.time}
        onChangeText={(time) => {
          set({ time });
        }}
      />
      <FieldError message={errors.time} />
      <Field
        label={m.duration}
        keyboardType="number-pad"
        maxLength={4}
        value={form.duration}
        onChangeText={(duration) => {
          set({ duration });
        }}
      />
      <FieldError message={errors.duration} />
      <Segmented
        legend={m.kind}
        value={form.kind}
        choices={EVENT_KINDS.map((kind) => [kind, kinds[kind]] as const)}
        onChange={(kind) => {
          set({ kind });
        }}
      />
      {collections.length > 0 && (
        <View style={styles.group} accessibilityRole="radiogroup" accessibilityLabel={m.collection}>
          <Text style={styles.label}>{m.collection}</Text>
          <View style={styles.chips}>
            {[{ id: null, name: m.noCollection }, ...collections].map((collection) => {
              const chosen = form.collectionId === collection.id;
              return (
                <Pressable
                  key={collection.id ?? 'none'}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: chosen }}
                  onPress={() => {
                    set({ collectionId: collection.id });
                  }}
                  style={[styles.chip, chosen && styles.chipChosen]}
                >
                  <Text
                    style={[styles.chipText, chosen && styles.chipTextChosen]}
                    numberOfLines={1}
                  >
                    {collection.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      <Field
        label={m.notes}
        multiline
        maxLength={STUDY_LIMITS.maxEventNotesLength}
        value={form.notes}
        onChangeText={(notes) => {
          set({ notes });
        }}
      />
      <FieldError message={errors.notes} />
      <FieldError message={problem ?? undefined} />
      <Button label={m.saveEntry} kind="primary" onPress={save} />
      <Button
        label={text.common.cancel}
        onPress={() => {
          onDone(null);
        }}
      />
    </View>
  );
}

function DayCell({
  day,
  selected,
  onSelect,
}: {
  day: CalendarDay;
  selected: boolean;
  onSelect: (date: string) => void;
}) {
  const m = useT().calendar;
  const label = formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={m.dayLabel(label, day.events.length, day.due)}
      accessibilityState={{ selected }}
      onPress={() => {
        onSelect(day.date);
      }}
      style={[styles.day, selected && styles.daySelected]}
    >
      <View style={[styles.number, day.today && styles.numberToday]}>
        <Text
          style={[
            styles.numberText,
            !day.inMonth && styles.outside,
            day.today && styles.numberTextToday,
          ]}
        >
          {day.dayOfMonth}
        </Text>
      </View>
      <View style={styles.dots}>
        {day.events.slice(0, 3).map((event) => (
          <View
            key={event.id}
            style={[styles.dot, { backgroundColor: KIND_COLORS[event.kind].text }]}
          />
        ))}
      </View>
      <Text style={styles.dueText}>{day.due > 0 ? String(day.due) : ' '}</Text>
    </Pressable>
  );
}

type Editing = { mode: 'new' } | { mode: 'edit'; event: CalendarEvent } | null;

export function CalendarScreen() {
  const text = useT();
  const m = text.calendar;
  const context = useDatabase();
  const [at, setAt] = useState(() => currentMonth(context));
  const { value: month, refresh } = useCoreQuery(
    useCallback((db: DbContext) => getCalendarMonth(db, at), [at]),
  );
  const [selected, setSelected] = useState(month.today);
  const [editing, setEditing] = useState<Editing>(null);

  const days = month.weeks.flat();
  const day = days.find((entry) => entry.date === selected) ?? null;
  const show = (next: { year: number; month: number }, select?: string) => {
    setEditing(null);
    setAt(next);
    // Another month starts on its first day, unless a day was asked for.
    setSelected(select ?? `${String(next.year)}-${String(next.month).padStart(2, '0')}-01`);
  };
  const monthLabel = formatDate(
    `${String(month.year)}-${String(month.month).padStart(2, '0')}-01`,
    { month: 'long', year: 'numeric' },
  );
  const hasActivity = day !== null && day.reviews + day.focusMinutes + day.exams + day.due > 0;
  const timeOf = (event: CalendarEvent) =>
    event.time === null
      ? m.allDay
      : event.durationMinutes === null
        ? event.time
        : `${event.time} · ${m.minutes(event.durationMinutes)}`;

  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m.previousMonth}
          onPress={() => {
            show(shiftMonth(at, -1));
          }}
          style={styles.barButton}
        >
          <Text style={styles.barGlyph}>‹</Text>
        </Pressable>
        <Text style={styles.month} accessibilityRole="header" accessibilityLiveRegion="polite">
          {monthLabel}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m.nextMonth}
          onPress={() => {
            show(shiftMonth(at, 1));
          }}
          style={styles.barButton}
        >
          <Text style={styles.barGlyph}>›</Text>
        </Pressable>
        <Button
          label={m.today}
          onPress={() => {
            show(currentMonth(context), month.today);
          }}
        />
      </View>

      <View style={[common.card, styles.grid]}>
        <View style={styles.week} importantForAccessibility="no-hide-descendants">
          {(month.weeks[0] ?? []).map((weekday) => (
            <Text key={weekday.date} style={styles.weekday}>
              {formatDate(weekday.date, { weekday: 'narrow' })}
            </Text>
          ))}
        </View>
        {month.weeks.map((week) => (
          <View key={week[0]?.date} style={styles.week}>
            {week.map((entry) => (
              <DayCell
                key={entry.date}
                day={entry}
                selected={entry.date === selected}
                onSelect={(date) => {
                  setSelected(date);
                  setEditing(null);
                }}
              />
            ))}
          </View>
        ))}
      </View>

      {day !== null && editing !== null && (
        <EntryForm
          key={editing.mode === 'edit' ? editing.event.id : 'new'}
          editing={editing.mode === 'edit' ? editing.event : null}
          date={day.date}
          onDone={(savedOn) => {
            setEditing(null);
            if (savedOn === null) return;
            show(
              { year: Number(savedOn.slice(0, 4)), month: Number(savedOn.slice(5, 7)) },
              savedOn,
            );
            refresh();
          }}
        />
      )}

      {day !== null && editing === null && (
        <View style={common.card}>
          <Text style={[common.heading, styles.capital]} accessibilityRole="header">
            {formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>
          <Text style={styles.label}>{m.activity}</Text>
          {!hasActivity && <Text style={common.muted}>{m.nothing}</Text>}
          {day.due > 0 && <Text style={common.body}>{m.due(day.due)}</Text>}
          {day.due > 0 && day.today && (
            <Button
              label={m.reviewNow}
              onPress={() => {
                router.navigate('/review');
              }}
            />
          )}
          {day.reviews > 0 && <Text style={common.body}>{m.reviews(day.reviews)}</Text>}
          {day.focusMinutes > 0 && <Text style={common.body}>{m.focus(day.focusMinutes)}</Text>}
          {day.exams > 0 && <Text style={common.body}>{m.exams(day.exams)}</Text>}

          <Text style={styles.label}>{m.entries}</Text>
          {day.events.length === 0 && <Text style={common.muted}>{m.noEntries}</Text>}
          {day.events.map((event) => {
            const colors = KIND_COLORS[event.kind];
            return (
              <View key={event.id} style={[styles.entry, { backgroundColor: colors.surface }]}>
                <Text style={[styles.entryTitle, { color: colors.text }]}>{event.title}</Text>
                <Text style={[styles.entryDetail, { color: colors.text }]}>
                  {timeOf(event)} · {coreMessages().study.eventKinds[event.kind]}
                  {event.collectionName ? ` · ${event.collectionName}` : ''}
                </Text>
                {event.notes !== '' && (
                  <Text style={[common.body, { color: colors.text }]}>{event.notes}</Text>
                )}
                <View style={styles.entryActions}>
                  <Button
                    label={m.edit}
                    accessibilityLabel={m.editOf(event.title)}
                    style={styles.entryAction}
                    onPress={() => {
                      setEditing({ mode: 'edit', event });
                    }}
                  />
                  <Button
                    label={text.common.delete}
                    kind="danger"
                    accessibilityLabel={m.deleteOf(event.title)}
                    style={styles.entryAction}
                    onPress={() => {
                      Alert.alert(m.deleteTitle, m.deleteBody(event.title), [
                        { text: text.common.cancel, style: 'cancel' },
                        {
                          text: text.common.delete,
                          style: 'destructive',
                          onPress: () => {
                            deleteEvent(context, event.id);
                            refresh();
                          },
                        },
                      ]);
                    }}
                  />
                </View>
              </View>
            );
          })}
          <Button
            label={m.newEntry}
            kind="primary"
            onPress={() => {
              setEditing({ mode: 'new' });
            }}
          />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barGlyph: { fontSize: 28, color: COLORS.text },
  month: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.text,
    textAlign: 'center',
    textTransform: 'capitalize',
  },
  grid: { padding: SPACING.small, gap: 2 },
  week: { flexDirection: 'row' },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.muted,
    textTransform: 'uppercase',
    paddingVertical: 4,
  },
  day: {
    flex: 1,
    minHeight: 58,
    alignItems: 'center',
    paddingVertical: 4,
    gap: 2,
    borderRadius: RADII.small,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  daySelected: { borderColor: COLORS.text },
  number: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberToday: { backgroundColor: COLORS.primary },
  numberText: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  numberTextToday: { color: COLORS.onPrimary },
  outside: { color: COLORS.muted, fontWeight: '400' },
  dots: { flexDirection: 'row', gap: 3, height: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dueText: { fontSize: 11, color: COLORS.muted },
  capital: { textTransform: 'capitalize' },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text, marginTop: 4 },
  entry: { borderRadius: RADII.medium, padding: SPACING.small + 4, gap: 4 },
  entryTitle: { fontSize: 16, fontWeight: '600' },
  entryDetail: { fontSize: 13 },
  entryActions: { flexDirection: 'row', gap: SPACING.small, marginTop: 4 },
  entryAction: { flex: 1 },
  group: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    maxWidth: '100%',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  chipChosen: { borderColor: COLORS.selectedText, backgroundColor: COLORS.selected },
  chipText: { fontSize: 14, color: COLORS.text },
  chipTextChosen: { color: COLORS.selectedText, fontWeight: '600' },
  error: { fontSize: 13, color: COLORS.wrong },
});
