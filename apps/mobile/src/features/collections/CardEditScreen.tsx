// The editor of a saved card (screen 09, F12, F16): question, options with the correct one
// marked, explanation, source and tags, delete and save. The form and the rules of a card are
// core's: a save that breaks a rule comes back with the reason, and the card stays as it was.
import {
  contentOf,
  deleteCard,
  dismissSourceAlert,
  editCard,
  endOfLocalDay,
  formOf,
  getCollectionCards,
  type CardForm,
  type CollectionCard,
  type DbContext,
  getLocale,
} from '@jade/core';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { Message } from '../../ui/Message';
import { Button, Issues, Status } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, SPACING } from '../../ui/theme';
import { useConfirmLeave } from '../../ui/useConfirmLeave';
import { MediaFields } from '../media/CardMedia';
import { CardFields } from './CardFields';
import { useT } from '../../i18n';

function findCard(context: DbContext, collectionId: string, cardId: string): CollectionCard | null {
  const view = getCollectionCards(context, {
    collectionId,
    dayEnd: endOfLocalDay(context.clock.now()),
  });
  return view?.cards.find((entry) => entry.card.id === cardId) ?? null;
}

export function CardEditScreen() {
  const text = useT();
  const context = useDatabase();
  const { id, cardId } = useLocalSearchParams<{ id: string; cardId: string }>();
  const [entry, setEntry] = useState(() => findCard(context, id, cardId));
  const [form, setForm] = useState<CardForm | null>(() => (entry ? formOf(entry) : null));
  const [issues, setIssues] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const dirty =
    !leaving &&
    entry !== null &&
    form !== null &&
    JSON.stringify(form) !== JSON.stringify(formOf(entry));
  useConfirmLeave(dirty, 'card');
  // Leaves once the deletion turned the question off, so it is not asked about a deleted card.
  useEffect(() => {
    if (leaving) router.back();
  }, [leaving]);

  if (entry === null || form === null) {
    return <Message title={text.cardEditor.goneTitle} body={text.cardEditor.goneBody} />;
  }

  // A card with several correct answers keeps check boxes; the usual card has one.
  const several = entry.card.correctOptionIds.length > 1;
  const url = entry.card.source.url;

  const change = (next: CardForm) => {
    setForm(next);
    setSaved(false);
  };

  const save = () => {
    const result = editCard(context, entry.card.id, contentOf(form, entry.card.tags));
    if (!result.ok) {
      setIssues(result.issues);
      return;
    }
    const next = findCard(context, id, cardId);
    setIssues([]);
    setEntry(next);
    if (next) setForm(formOf(next));
    setSaved(true);
  };

  // The media is stored apart from the form (ADR 030): what is typed and not saved stays.
  const mediaSaved = () => {
    setEntry(findCard(context, id, cardId));
  };

  const remove = () => {
    deleteCard(context, entry.card.id);
    setLeaving(true);
  };

  return (
    <View style={common.screen}>
      <Stack.Screen options={{ title: text.nav.editCard }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <Text style={common.muted}>
          {entry.state === 'New'
            ? text.cardEditor.notReviewed
            : text.cardEditor.nextReview(entry.nextReview)}
        </Text>
        {entry.sourceChanged && (
          <View style={[common.card, styles.changed]}>
            <Text style={styles.changedText}>
              {text.cardEditor.sourceChanged(
                entry.sourceChanged.pageTitle,
                new Date(entry.sourceChanged.detectedAt).toLocaleDateString(getLocale()),
              )}
            </Text>
            <Button
              label={text.cardEditor.markChecked}
              kind="secondary"
              onPress={() => {
                dismissSourceAlert(context, entry.card.id);
                setEntry(findCard(context, id, cardId));
              }}
            />
          </View>
        )}

        <CardFields
          form={form}
          several={several}
          change={change}
          questionMedia={<MediaFields card={entry.card} side="question" onSaved={mediaSaved} />}
          explanationMedia={
            <MediaFields card={entry.card} side="explanation" onSaved={mediaSaved} />
          }
          sourceLink={
            url === null ? (
              <Text style={common.muted}>{text.cardEditor.pasted}</Text>
            ) : (
              <Pressable
                accessibilityRole="link"
                // Only http and https addresses are stored (core's schema).
                onPress={() => void Linking.openURL(url)}
                style={styles.textButton}
              >
                <Text style={styles.link}>{text.cardEditor.openPage}</Text>
              </Pressable>
            )
          }
        />

        <Issues title={text.cardEditor.cannotSave} issues={issues} />
        {saved && <Status>{text.cardEditor.saved}</Status>}

        {confirmingDelete ? (
          <View style={common.card} accessibilityRole="alert">
            <Text style={common.body}>{text.cardEditor.deleteAsk}</Text>
            <View style={styles.row}>
              <Button
                label={text.cardEditor.deleteCard}
                kind="danger"
                style={styles.grow}
                onPress={remove}
              />
              <Button
                label={text.common.cancel}
                style={styles.grow}
                onPress={() => {
                  setConfirmingDelete(false);
                }}
              />
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            <Button
              label={text.common.delete}
              kind="danger"
              style={styles.grow}
              onPress={() => {
                setConfirmingDelete(true);
              }}
            />
            {dirty && (
              <Button
                label={text.cardEditor.revert}
                style={styles.grow}
                onPress={() => {
                  setForm(formOf(entry));
                  setIssues([]);
                }}
              />
            )}
            <Button
              label={text.cardEditor.save}
              kind="primary"
              disabled={!dirty}
              style={styles.grow}
              onPress={save}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  changed: {
    gap: SPACING.small,
    backgroundColor: COLORS.warningSurface,
    borderColor: COLORS.warningSurface,
  },
  changedText: { color: COLORS.warning, fontSize: 15 },
  textButton: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  link: { color: COLORS.accentText, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', gap: SPACING.small },
  grow: { flex: 1 },
});
