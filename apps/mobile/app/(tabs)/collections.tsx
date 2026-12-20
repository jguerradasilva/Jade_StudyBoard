// Collections: the list with today's numbers, a new collection by name (F2) and the import of
// an export file as a new collection (F17). A collection opens its own screen.
import { createCollection, LIMITS } from '@jade/core';
import { Link, router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ZodError } from 'zod';

import { useDatabase } from '../../src/db/DatabaseProvider';
import { readSummary } from '../../src/db/today';
import { useCoreQuery } from '../../src/db/useCoreQuery';
import { importedRoute, importPickedFile } from '../../src/features/collections/transfer';
import { Button, Issues, useAction } from '../../src/ui/controls';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../src/ui/theme';
import { useT } from '../../src/i18n';

export default function Collections() {
  const context = useDatabase();
  const text = useT();
  const { value: summary, refresh } = useCoreQuery(readSummary);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [importIssues, setImportIssues] = useState<string[]>([]);
  const importing = useAction();

  const importFile = () =>
    importing.run(async () => {
      setImportIssues([]);
      const result = await importPickedFile(context);
      if (result.status === 'refused') setImportIssues(result.issues);
      if (result.status === 'imported') {
        refresh();
        router.push(importedRoute(result));
      }
    });

  const create = () => {
    try {
      createCollection(context, { name });
      setName('');
      setProblem(null);
      refresh();
    } catch (error) {
      // The rules for a name are core's; its message says what is wrong.
      if (!(error instanceof ZodError)) throw error;
      setProblem(error.issues[0]?.message ?? text.collections.nameUnusable);
    }
  };

  return (
    <View style={common.screen}>
      <ScreenHeader title={text.collections.title} />
      <FlatList
        contentContainerStyle={common.content}
        data={summary.collections}
        keyExtractor={(collection) => collection.id}
        ListHeaderComponent={
          <View style={common.card}>
            <Text style={common.heading}>{text.collections.newCollection}</Text>
            <TextInput
              accessibilityLabel={text.collections.name}
              placeholder={text.collections.namePlaceholder}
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
              <Text style={styles.buttonText}>{text.collections.create}</Text>
            </Pressable>
            <Button
              label={text.collections.importJson}
              busy={importing.busy}
              accessibilityLabel={text.collections.importLabel}
              onPress={() => void importFile()}
            />
            {importing.error !== null && <Text style={styles.problem}>{importing.error}</Text>}
            <Issues title={text.common.importRefused} issues={importIssues} />
          </View>
        }
        ListEmptyComponent={<Text style={common.muted}>{text.collections.empty}</Text>}
        renderItem={({ item }) => (
          <Link href={`/collection/${item.id}`} asChild>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [
                common.card,
                pressed && { backgroundColor: COLORS.selected },
              ]}
            >
              <Text style={common.heading}>{item.name}</Text>
              <Text style={common.muted}>
                {text.collections.describe(item.cardCount, item.dueCount + item.newCount)}
              </Text>
            </Pressable>
          </Link>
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
