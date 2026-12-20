// The Board (ADR 025): the first screen. On top, the work of the day gathered by core from the
// cards, the calendar, the timer, the simulations and the notebook; below, one entry for each
// study tool around the cards.
import {
  coreMessages,
  getBoardToday,
  getLocale,
  type BoardToday,
  type CalendarEvent,
  type DbContext,
} from '@jade/core';
import { Link, router, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useCoreQuery } from '../../db/useCoreQuery';
import { useT } from '../../i18n';
import { Button } from '../../ui/controls';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { COLORS, common, SPACING } from '../../ui/theme';

const readToday = (context: DbContext): BoardToday => getBoardToday(context);

/** A calendar date has no time zone: it is formatted as the UTC day it names. */
function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(getLocale(), {
    ...options,
    timeZone: 'UTC',
  });
}

/** The local day of a moment, as "19 Dec". */
function formatMoment(at: string): string {
  return new Date(at).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' });
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <View
      style={[common.card, styles.tile]}
      accessible
      accessibilityLabel={`${String(value)} ${label}`}
    >
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={common.muted}>{label}</Text>
    </View>
  );
}

function AgendaEntry({ event, withDate }: { event: CalendarEvent; withDate: boolean }) {
  const text = useT();
  const when = [
    withDate ? formatDate(event.date, { weekday: 'short', day: 'numeric', month: 'short' }) : null,
    event.time ?? text.calendar.allDay,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  const kind = coreMessages().study.eventKinds[event.kind];
  const detail = event.collectionName === null ? kind : `${kind} · ${event.collectionName}`;
  return (
    <View style={styles.entry} accessible accessibilityLabel={`${when}. ${event.title}. ${detail}`}>
      <Text style={styles.entryTitle}>{event.title}</Text>
      <Text style={common.muted}>
        {when} · {detail}
      </Text>
    </View>
  );
}

/** One line of "Pick up where you left off": what there is, and the way to it. */
function Continue({ label, action, href }: { label: string; action: string; href: Href }) {
  return (
    <View style={styles.continue}>
      <Text style={[common.body, styles.grow]}>{label}</Text>
      <Button
        label={action}
        accessibilityLabel={`${action}. ${label}`}
        onPress={() => {
          router.navigate(href);
        }}
      />
    </View>
  );
}

function Tool({ href, title, detail }: { href: Href; title: string; detail: string }) {
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${detail}`}
        style={({ pressed }) => [common.card, styles.tool, pressed && styles.pressed]}
      >
        <View style={styles.texts}>
          <Text style={common.heading}>{title}</Text>
          <Text style={common.muted}>{detail}</Text>
        </View>
        <Text style={styles.arrow}>›</Text>
      </Pressable>
    </Link>
  );
}

export function BoardScreen() {
  const text = useT();
  const m = text.board;
  const { value: today } = useCoreQuery(readToday);
  const { day, upcoming, lastExam, lastPage } = today;
  return (
    <View style={common.screen}>
      <ScreenHeader title={m.title} />
      <ScrollView contentContainerStyle={common.content}>
        <Text style={common.heading} accessibilityRole="header">
          {m.today(formatDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' }))}
        </Text>
        <View style={styles.tiles}>
          <Tile value={day.due} label={m.toStudy(day.due)} />
          <Tile value={day.reviews} label={m.reviewed(day.reviews)} />
          <Tile value={day.focusMinutes} label={m.focus} />
          <Tile value={today.streakDays} label={text.stats.streak} />
        </View>
        {day.due > 0 && (
          <Button
            label={m.review}
            kind="primary"
            onPress={() => {
              router.navigate('/review');
            }}
          />
        )}

        <View style={common.card}>
          <Text style={common.heading} accessibilityRole="header">
            {m.agenda}
          </Text>
          {day.events.length === 0 && upcoming.length === 0 ? (
            <Text style={common.muted}>{m.agendaEmpty}</Text>
          ) : (
            <>
              {day.events.length === 0 ? (
                <Text style={common.muted}>{m.nothingToday}</Text>
              ) : (
                day.events.map((event) => (
                  <AgendaEntry key={event.id} event={event} withDate={false} />
                ))
              )}
              {upcoming.length > 0 && <Text style={styles.label}>{m.next}</Text>}
              {upcoming.map((event) => (
                <AgendaEntry key={event.id} event={event} withDate />
              ))}
            </>
          )}
          <Button
            label={m.openCalendar}
            onPress={() => {
              router.navigate('/calendar');
            }}
          />
        </View>

        <View style={common.card}>
          <Text style={common.heading} accessibilityRole="header">
            {m.continue}
          </Text>
          {today.draftCount > 0 && (
            <Continue label={m.drafts(today.draftCount)} action={m.openDrafts} href="/create" />
          )}
          <Continue
            label={lastPage ? m.lastPage(lastPage.title) : m.noPage}
            action={lastPage ? m.openPage : m.openNotebook}
            href={lastPage ? `/notebook/${lastPage.id}` : '/notebook'}
          />
          <Continue
            label={
              lastExam
                ? m.lastExam(lastExam.percent, lastExam.passed, formatMoment(lastExam.at))
                : m.noExam
            }
            action={m.newExam}
            href="/exam"
          />
        </View>

        <Text style={common.heading} accessibilityRole="header">
          {m.tools}
        </Text>
        <Tool href="/notes" title={m.notes} detail={m.notesDetail} />
        <Tool href="/notebook" title={m.notebook} detail={m.notebookDetail} />
        <Tool href="/calendar" title={m.calendar} detail={m.calendarDetail} />
        <Tool href="/pomodoro" title={m.pomodoro} detail={m.pomodoroDetail} />
        <Tool href="/music" title={m.music} detail={m.musicDetail} />
        <Tool href="/exam" title={m.exam} detail={m.examDetail} />
        <Tool href="/stats" title={m.stats} detail={m.statsDetail} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  tile: { flexBasis: '47%', flexGrow: 1, gap: 4 },
  tileValue: { fontSize: 26, fontWeight: '600', color: COLORS.text },
  entry: { gap: 2 },
  entryTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.muted, marginTop: SPACING.small },
  continue: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  grow: { flex: 1 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  texts: { flex: 1, gap: 4 },
  arrow: { fontSize: 24, color: COLORS.muted },
  pressed: { backgroundColor: COLORS.selected },
});
