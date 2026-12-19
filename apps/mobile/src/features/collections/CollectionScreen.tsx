// A collection (screen 08, F2, F15, F17): its numbers, Review now, the generation profile, the
// search and the cards, and export and import as JSON. Renaming and deleting are in the menu at
// the top. The list, the search and the rules are core's.
import {
  endOfLocalDay,
  getCollection,
  getCollectionCards,
  LIMITS,
  removeCollection,
  renameCollection,
  type CollectionCard,
  type DbContext,
} from '@jade/core';
import { Link, Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { ZodError } from 'zod';

import { useDatabase } from '../../db/DatabaseProvider';
import { useCoreQuery } from '../../db/useCoreQuery';
import { removeCaptureFiles } from '../../platform/capture-files';
import { Message } from '../../ui/Message';
import { Button, Field, Issues, Status, useAction } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { cardLine, exportedText, plural, profileSummary } from './present';
import { importPickedFile, shareCollection } from './transfer';

type Panel = 'none' | 'menu' | 'rename' | 'delete' | 'export';

function readCollection(context: DbContext, id: string, query: string, changedOnly: boolean) {
  const collection = getCollection(context, id);
  if (!collection) return null;
  const view = getCollectionCards(context, {
    collectionId: id,
    dayEnd: endOfLocalDay(context.clock.now()),
    filter: { query, sourceChanged: changedOnly },
  });
  return view ? { collection, view } : null;
}

export function CollectionScreen() {
  const context = useDatabase();
  const { id, saved } = useLocalSearchParams<{ id: string; saved?: string }>();
  const [query, setQuery] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
  const read = useCallback(
    (db: DbContext) => readCollection(db, id, query, changedOnly),
    [id, query, changedOnly],
  );
  const { value, refresh } = useCoreQuery(read);
  const [panel, setPanel] = useState<Panel>('none');
  const [name, setName] = useState('');
  const [withReviews, setWithReviews] = useState(true);
  // Coming from the drafts: how many cards were just saved here.
  const [notice, setNotice] = useState<string | null>(() =>
    saved === undefined ? null : `Saved ${plural(Number(saved), 'card', 'cards')}.`,
  );
  const [importIssues, setImportIssues] = useState<string[]>([]);
  const action = useAction();

  if (value === null) {
    return (
      <>
        <Stack.Screen options={{ title: 'Collection' }} />
        <Message title="This collection is gone" body="It was deleted. Go back to the list." />
      </>
    );
  }
  const { collection, view } = value;

  const open = (next: Panel) => {
    setPanel(next);
    action.setError(null);
    if (next === 'rename') setName(collection.name);
  };

  const rename = () => {
    try {
      renameCollection(context, collection.id, name);
      setPanel('none');
      refresh();
    } catch (error) {
      if (!(error instanceof ZodError)) throw error;
      action.setError(error.issues[0]?.message ?? 'This name cannot be used.');
    }
  };

  const remove = () => {
    for (const captureId of removeCollection(context, collection.id)) {
      removeCaptureFiles(captureId);
    }
    router.back();
  };

  const exportFile = () =>
    action.run(async () => {
      const result = await shareCollection(context, collection.id, withReviews);
      setPanel('none');
      setNotice(exportedText(result.cardCount, withReviews ? result.reviewCount : null));
    });

  const importFile = () =>
    action.run(async () => {
      setImportIssues([]);
      const result = await importPickedFile(context);
      if (result.status === 'refused') setImportIssues(result.issues);
      if (result.status === 'imported') router.push(`/collection/${result.collectionId}`);
    });

  const header = (
    <View style={styles.header}>
      {panel === 'menu' && (
        <View style={common.card}>
          <Button
            label="Rename collection"
            onPress={() => {
              open('rename');
            }}
          />
          <Button
            label="Delete collection"
            kind="danger"
            onPress={() => {
              open('delete');
            }}
          />
          <Button
            label="Close"
            onPress={() => {
              open('none');
            }}
          />
        </View>
      )}
      {panel === 'rename' && (
        <View style={common.card}>
          <Field
            label="Collection name"
            value={name}
            maxLength={LIMITS.maxCollectionNameLength}
            onChangeText={setName}
            onSubmitEditing={rename}
            returnKeyType="done"
            autoFocus
          />
          {action.error !== null && <Text style={styles.problem}>{action.error}</Text>}
          <View style={styles.row}>
            <Button label="Rename" kind="primary" style={styles.grow} onPress={rename} />
            <Button
              label="Cancel"
              style={styles.grow}
              onPress={() => {
                open('none');
              }}
            />
          </View>
        </View>
      )}
      {panel === 'delete' && (
        <View style={common.card} accessibilityRole="alert">
          <Text style={common.body}>
            Delete {collection.name} and its {plural(view.cardCount, 'card', 'cards')}? Drafts
            waiting for it are deleted too.
          </Text>
          <View style={styles.row}>
            <Button label="Delete" kind="danger" style={styles.grow} onPress={remove} />
            <Button
              label="Cancel"
              style={styles.grow}
              onPress={() => {
                open('none');
              }}
            />
          </View>
        </View>
      )}

      <View style={styles.row}>
        <Stat value={view.cardCount} label={view.cardCount === 1 ? 'card' : 'cards'} />
        <Stat value={view.dueTodayCount} label="due today" accent />
        <Stat
          value={view.sources.length}
          label={view.sources.length === 1 ? 'source' : 'sources'}
        />
      </View>
      <View style={styles.row}>
        <Button
          label="Review now"
          kind="primary"
          style={styles.grow}
          disabled={view.dueTodayCount === 0}
          onPress={() => {
            router.navigate({
              pathname: '/',
              params: { collection: collection.id, at: String(Date.now()) },
            });
          }}
        />
        <Button
          label="Add cards"
          style={styles.grow}
          onPress={() => {
            router.navigate('/create');
          }}
        />
      </View>

      <Link href={`/collection/${collection.id}/profile`} asChild>
        <Pressable accessibilityRole="button" style={[common.card, styles.linkRow]}>
          <View style={styles.grow}>
            <Text style={common.heading}>Generation profile</Text>
            <Text style={common.muted}>{profileSummary(collection.generationProfile)}</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </Link>

      {notice !== null && <Status>{notice}</Status>}
      <Issues title="This file was not imported. Nothing was changed:" issues={importIssues} />

      {(view.sourceChangedCount > 0 || changedOnly) && (
        <View style={[common.card, styles.changed]}>
          <Text style={styles.changedText}>
            {view.sourceChangedCount === 0
              ? 'No card is marked any more.'
              : `${plural(view.sourceChangedCount, 'card quotes', 'cards quote')} text that was not on the page when it was captured again: check ${view.sourceChangedCount === 1 ? 'it' : 'them'}.`}
          </Text>
          <Button
            label={changedOnly ? 'Show all cards' : 'Show them'}
            kind="secondary"
            onPress={() => {
              setChangedOnly((only) => !only);
            }}
          />
        </View>
      )}

      <Field
        label="Search cards"
        placeholder="Words in the question, options or tags"
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        autoCorrect={false}
      />
      {query.trim() !== '' && (
        <Status>{plural(view.cards.length, 'card matches', 'cards match')}</Status>
      )}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {panel === 'export' ? (
        <View style={common.card}>
          <Text style={common.heading}>Export JSON</Text>
          <View style={styles.switchRow}>
            <Text style={[common.body, styles.grow]}>
              Include the review history, so the schedule comes along
            </Text>
            <Switch
              accessibilityLabel="Include the review history"
              value={withReviews}
              onValueChange={setWithReviews}
            />
          </View>
          {action.error !== null && <Text style={styles.problem}>{action.error}</Text>}
          <View style={styles.row}>
            <Button
              label="Export…"
              kind="primary"
              style={styles.grow}
              busy={action.busy}
              onPress={() => void exportFile()}
            />
            <Button
              label="Cancel"
              style={styles.grow}
              onPress={() => {
                open('none');
              }}
            />
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          <Button
            label="Export JSON"
            style={styles.grow}
            onPress={() => {
              setNotice(null);
              open('export');
            }}
          />
          <Button
            label="Import JSON"
            style={styles.grow}
            busy={action.busy}
            onPress={() => void importFile()}
          />
        </View>
      )}
      {panel !== 'export' && action.error !== null && panel === 'none' && (
        <Text style={styles.problem}>{action.error}</Text>
      )}
    </View>
  );

  return (
    <View style={common.screen}>
      <Stack.Screen
        options={{
          title: collection.name,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Collection actions"
              onPress={() => {
                open(panel === 'menu' ? 'none' : 'menu');
              }}
              style={styles.menuButton}
            >
              <Text style={styles.menuText}>⋯</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        contentContainerStyle={common.content}
        data={view.cards}
        keyExtractor={(entry) => entry.card.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        ListEmptyComponent={
          <Text style={common.muted}>
            {view.cardCount === 0
              ? 'No cards yet. Add cards from a page or from text.'
              : 'No card has all these words.'}
          </Text>
        }
        ListFooterComponent={footer}
        renderItem={({ item }) => <CardRow collectionId={collection.id} entry={item} />}
      />
    </View>
  );
}

function Stat({
  value,
  label,
  accent = false,
}: {
  value: number;
  label: string;
  accent?: boolean;
}) {
  return (
    <View
      style={[common.card, styles.stat]}
      accessible
      accessibilityLabel={`${String(value)} ${label}`}
    >
      <Text style={[styles.statValue, accent && { color: COLORS.primary }]}>{value}</Text>
      <Text style={common.muted}>{label}</Text>
    </View>
  );
}

function CardRow({ collectionId, entry }: { collectionId: string; entry: CollectionCard }) {
  return (
    <Link href={`/collection/${collectionId}/card/${entry.card.id}`} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens the card editor"
        style={({ pressed }) => [styles.cardRow, pressed && { backgroundColor: COLORS.selected }]}
      >
        <View style={styles.grow}>
          <Text style={common.body} numberOfLines={1}>
            {entry.card.question}
          </Text>
          <Text style={common.muted}>{cardLine(entry)}</Text>
          {entry.sourceChanged && <Text style={styles.changedChip}>Page changed</Text>}
        </View>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  changed: {
    gap: SPACING.small,
    backgroundColor: COLORS.warningSurface,
    borderColor: COLORS.warningSurface,
  },
  changedText: { color: COLORS.warning, fontSize: 15 },
  changedChip: { color: COLORS.warning, fontSize: 13, fontWeight: '600' },
  header: { gap: SPACING.medium },
  footer: { gap: SPACING.small, paddingTop: SPACING.small },
  row: { flexDirection: 'row', gap: SPACING.small },
  grow: { flex: 1 },
  stat: { flex: 1, gap: 2 },
  statValue: { fontSize: 22, fontWeight: '600', color: COLORS.text },
  linkRow: { flexDirection: 'row', alignItems: 'center' },
  chevron: { fontSize: 24, color: COLORS.muted, paddingHorizontal: SPACING.small },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: SPACING.small,
    paddingHorizontal: SPACING.medium,
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.medium,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.small },
  problem: { color: COLORS.wrong, fontSize: 14 },
  menuButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuText: { fontSize: 22, color: COLORS.text },
});
