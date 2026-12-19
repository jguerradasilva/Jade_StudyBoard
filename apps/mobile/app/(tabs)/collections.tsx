// Collections: the list with today's numbers, and a new collection by name (F2).
import { createCollection, LIMITS } from '@jade/core';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ZodError } from 'zod';

import { useDatabase } from '../../src/db/DatabaseProvider';
import { readSummary } from '../../src/db/today';
import { useCoreQuery } from '../../src/db/useCoreQuery';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../src/ui/theme';

function describe(cardCount: number, toStudy: number): string {
  const cards = `${String(cardCount)} ${cardCount === 1 ? 'card' : 'cards'}`;
  return toStudy === 0 ? cards : `${cards} · ${String(toStudy)} to study today`;
}

export default function Collections() {
  const context = useDatabase();
  const { value: summary, refresh } = useCoreQuery(readSummary);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const create = () => {
    try {
      createCollection(context, { name });
      setName('');
      setProblem(null);
      refresh();
    } catch (error) {
      // The rules for a name are core's; its message says what is wrong.
      if (!(error instanceof ZodError)) throw error;
      setProblem(error.issues[0]?.message ?? 'This name cannot be used.');
    }
  };

  return (
    <View style={common.screen}>
      <ScreenHeader title="Collections" />
      <FlatList
        contentContainerStyle={common.content}
        data={summary.collections}
        keyExtractor={(collection) => collection.id}
        ListHeaderComponent={
          <View style={common.card}>
            <Text style={common.heading}>New collection</Text>
            <TextInput
              accessibilityLabel="Collection name"
              placeholder="For example, Biology"
              placeholderTextColor={COLORS.muted}
              value={name}
              maxLength={LIMITS.maxCollectionNameLength}
              onChangeText={setName}
              onSubmitEditing={create}
              returnKeyType="done"
              style={styles.input}
            />
            {problem !== null && (
              <Text style={styles.problem} accessibilityLiveRegion="polite">
                {problem}
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={create}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: pressed ? COLORS.primaryPressed : COLORS.primary },
              ]}
            >
              <Text style={styles.buttonText}>Create collection</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={<Text style={common.muted}>No collections yet.</Text>}
        renderItem={({ item }) => (
          <View style={common.card} accessible accessibilityLabel={item.name}>
            <Text style={common.heading}>{item.name}</Text>
            <Text style={common.muted}>
              {describe(item.cardCount, item.dueCount + item.newCount)}
            </Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.small,
    paddingHorizontal: SPACING.small,
    fontSize: 16,
    color: COLORS.text,
  },
  problem: { color: COLORS.wrong, fontSize: 14 },
  button: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: COLORS.onPrimary, fontSize: 16, fontWeight: '600' },
});
