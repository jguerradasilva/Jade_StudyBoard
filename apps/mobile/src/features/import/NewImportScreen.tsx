// New import (screen 03, F4, F5, F8): the collection the cards go to, its generation profile, and
// where the content comes from: a web page in the in-app browser or pasted text. Captures whose
// drafts wait for a decision are listed here too.
import {
  CAPTURE_LIMITS,
  captureFromText,
  getCollection,
  listCapturesWithDrafts,
  type DbContext,
} from '@jade/core';
import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { readSummary } from '../../db/today';
import { useCoreQuery } from '../../db/useCoreQuery';
import { Button, Field, Segmented } from '../../ui/controls';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { COLORS, common, MIN_TOUCH_TARGET, SPACING } from '../../ui/theme';
import { profileSummary } from '../collections/present';
import { holdCapture } from './pending';
import { sentence } from './present';
import { onShared, takeShared } from './shared';

type Source = 'web' | 'paste';

const readWaiting = (context: DbContext) => listCapturesWithDrafts(context);

export function NewImportScreen() {
  const context = useDatabase();
  const { value: summary } = useCoreQuery(readSummary);
  const { value: waiting } = useCoreQuery(readWaiting);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [source, setSource] = useState<Source>('web');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // A page another app shared (F18): the browser opens on it.
  const [sharedUrl, setSharedUrl] = useState<string | null>(null);

  useEffect(() => {
    const take = () => {
      const shared = takeShared();
      if (shared === null) return;
      if (shared.kind === 'url') {
        setSharedUrl(shared.url);
        setSource('web');
      } else {
        setText(shared.text);
        setSource('paste');
      }
      setProblem(null);
    };
    take();
    return onShared(take);
  }, []);

  // The collection chosen here, or the first one while none is chosen or it was deleted.
  const collectionId =
    summary.collections.find((entry) => entry.id === chosenId)?.id ??
    summary.collections[0]?.id ??
    null;
  const collection = collectionId === null ? null : getCollection(context, collectionId);

  const usePasted = () => {
    if (collection === null) return;
    const result = captureFromText({ text, capturedAt: context.clock.now().toISOString() });
    if (!result.ok) {
      setProblem(sentence(result.error));
      return;
    }
    setProblem(null);
    // Pasted text has no address: there is no page to compare (ADR 020).
    holdCapture({
      collectionId: collection.id,
      capture: result.capture,
      screenshot: null,
      sourceChangedCount: 0,
    });
    router.push('/capture-review');
  };

  return (
    <View style={common.screen}>
      <ScreenHeader title="New import" />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        {waiting.length > 0 && (
          <View style={common.card}>
            <Text style={common.heading}>Drafts waiting</Text>
            {waiting.map((capture) => (
              <Link key={capture.id} href={`/drafts/${capture.id}`} asChild>
                <Pressable accessibilityRole="button" style={styles.waiting}>
                  <Text style={[common.body, styles.grow]} numberOfLines={1}>
                    {capture.title}
                  </Text>
                  <Text style={common.muted}>
                    {capture.draftCount} {capture.draftCount === 1 ? 'draft' : 'drafts'} ›
                  </Text>
                </Pressable>
              </Link>
            ))}
          </View>
        )}

        {collection === null ? (
          <View style={common.card}>
            <Text style={common.heading}>Create a collection first</Text>
            <Text style={common.muted}>
              Cards go into a collection. Create one, then come back.
            </Text>
            <Button
              label="Go to Collections"
              onPress={() => {
                router.navigate('/collections');
              }}
            />
          </View>
        ) : (
          <>
            <Segmented
              legend="Collection"
              value={collection.id}
              choices={summary.collections.map((entry) => [entry.id, entry.name] as const)}
              onChange={setChosenId}
            />
            <View style={[common.card, styles.profile]}>
              <View style={styles.grow}>
                <Text style={common.heading}>Generation profile</Text>
                <Text style={common.muted}>{profileSummary(collection.generationProfile)}</Text>
              </View>
              <Link href={`/collection/${collection.id}/profile`} asChild>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit the generation profile"
                  style={styles.edit}
                >
                  <Text style={styles.link}>Edit</Text>
                </Pressable>
              </Link>
            </View>

            <Segmented
              legend="Source"
              value={source}
              choices={[
                ['web', 'Web page'],
                ['paste', 'Paste text'],
              ]}
              onChange={setSource}
            />
            {source === 'web' ? (
              <View style={common.card}>
                <Text style={common.body}>
                  Open the page in the app's browser, sign in if the course asks, and capture it.
                  Your sign-in stays in the app's browser for next time.
                </Text>
                {sharedUrl !== null && (
                  <Text style={common.muted} numberOfLines={2}>
                    Shared page: {sharedUrl}
                  </Text>
                )}
                <Button
                  label={sharedUrl === null ? 'Open the browser' : 'Open the shared page'}
                  kind="primary"
                  onPress={() => {
                    const params: Record<string, string> = { collection: collection.id };
                    if (sharedUrl !== null) params.url = sharedUrl;
                    setSharedUrl(null);
                    router.push({ pathname: '/browser', params });
                  }}
                />
              </View>
            ) : (
              <View style={common.card}>
                <Field
                  label="Text to draft from"
                  placeholder="Paste notes, a transcript or a lesson."
                  multiline
                  value={text}
                  maxLength={CAPTURE_LIMITS.maxCharsPerFrame}
                  onChangeText={setText}
                  style={styles.paste}
                />
                {problem !== null && (
                  <Text style={styles.problem} accessibilityLiveRegion="polite">
                    {problem}
                  </Text>
                )}
                <Button
                  label="Continue"
                  kind="primary"
                  disabled={text.trim() === ''}
                  onPress={usePasted}
                />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  waiting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    minHeight: MIN_TOUCH_TARGET,
  },
  profile: { flexDirection: 'row', alignItems: 'center' },
  edit: { minHeight: MIN_TOUCH_TARGET, minWidth: MIN_TOUCH_TARGET, justifyContent: 'center' },
  link: { color: COLORS.primary, fontSize: 15, fontWeight: '600' },
  paste: { minHeight: 200 },
  problem: { color: COLORS.wrong, fontSize: 14 },
});
