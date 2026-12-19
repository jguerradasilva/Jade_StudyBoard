// The Board (ADR 025): the study tools around the cards, one entry each.
import { Link, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { COLORS, common, SPACING } from '../../ui/theme';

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
  return (
    <View style={common.screen}>
      <ScreenHeader title={text.board.title} />
      <ScrollView contentContainerStyle={common.content}>
        <Text style={common.muted}>{text.board.lead}</Text>
        <Tool href="/notes" title={text.board.notes} detail={text.board.notesDetail} />
        <Tool href="/notebook" title={text.board.notebook} detail={text.board.notebookDetail} />
        <Tool href="/calendar" title={text.board.calendar} detail={text.board.calendarDetail} />
        <Tool href="/pomodoro" title={text.board.pomodoro} detail={text.board.pomodoroDetail} />
        <Tool href="/exam" title={text.board.exam} detail={text.board.examDetail} />
        <Tool href="/stats" title={text.board.stats} detail={text.board.statsDetail} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tool: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  texts: { flex: 1, gap: 4 },
  arrow: { fontSize: 24, color: COLORS.muted },
  pressed: { backgroundColor: COLORS.selected },
});
