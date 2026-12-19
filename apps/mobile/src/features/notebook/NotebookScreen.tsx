// The notebook (MVP 4, ADR 029): the list of pages. A page opens on a screen of its own, where
// it is typed on and drawn over.
import { createPage, listPages } from '@jade/core';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { useCoreQuery } from '../../db/useCoreQuery';
import { useT } from '../../i18n';
import { Button } from '../../ui/controls';
import { COLORS, common, SPACING } from '../../ui/theme';

export function NotebookScreen() {
  const text = useT();
  const m = text.notebook;
  const context = useDatabase();
  const router = useRouter();
  const { value: pages } = useCoreQuery(listPages);

  return (
    <ScrollView style={common.screen} contentContainerStyle={common.content}>
      <Text style={common.muted}>{m.lead}</Text>
      <Button
        label={m.newPage}
        kind="primary"
        onPress={() => {
          const page = createPage(context);
          router.push({ pathname: '/notebook/[id]', params: { id: page.id, fresh: '1' } });
        }}
      />
      {pages.length === 0 && <Text style={common.muted}>{m.empty}</Text>}
      {pages.map((page) => {
        const detail = page.preview === '' ? (page.hasInk ? m.inkOnly : m.emptyPage) : page.preview;
        return (
          <Pressable
            key={page.id}
            accessibilityRole="button"
            accessibilityLabel={`${page.title}. ${detail}`}
            onPress={() => {
              router.push({ pathname: '/notebook/[id]', params: { id: page.id } });
            }}
            style={({ pressed }) => [common.card, styles.page, pressed && styles.pressed]}
          >
            <View style={styles.texts}>
              <Text style={common.heading} numberOfLines={1}>
                {page.title}
              </Text>
              <Text style={common.muted} numberOfLines={1}>
                {detail}
              </Text>
            </View>
            <Text style={styles.arrow}>›</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  texts: { flex: 1, gap: 4 },
  arrow: { fontSize: 24, color: COLORS.muted },
  pressed: { backgroundColor: COLORS.selected },
});
