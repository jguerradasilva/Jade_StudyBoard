// Drafts (screen 06, F11, F12, F20): the multiple-choice drafts of a capture with the correct
// option marked, Keep, Edit and Discard on each, Regenerate, and one action that saves the kept
// drafts to the collection. The triage is core's view model, the same the desktop uses; a draft
// is saved unless the user discarded it.
import {
  contentOf,
  createDraftTriage,
  formOfCard,
  getCollection,
  LIMITS,
  regenerateDrafts,
  checkCaptureQuality,
  type CardForm,
  type TriageDraft,
} from '@jade/core';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAppData } from '../../db/DatabaseProvider';
import { loadScreenshot, removeCaptureFiles } from '../../platform/capture-files';
import { Message } from '../../ui/Message';
import { Button, Field, Issues, Status } from '../../ui/controls';
import { COLORS, common, RADII, SPACING } from '../../ui/theme';
import { CardFields } from '../collections/CardFields';
import { plural } from '../collections/present';

const LETTERS = 'ABCDEFGHIJ';

export function DraftsScreen() {
  const { context, drafter } = useAppData();
  const { captureId, notice: arrived } = useLocalSearchParams<{
    captureId: string;
    notice?: string;
  }>();
  // A new view model after Regenerate, which stores the new drafts through its own.
  const [version, setVersion] = useState(0);
  const triage = useMemo(
    () => createDraftTriage({ context, captureId }),
    [context, captureId, version],
  );
  const state = useSyncExternalStore(triage.subscribe, triage.getState);
  const [editing, setEditing] = useState<{ id: string; form: CardForm } | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const [adjustment, setAdjustment] = useState('');
  const [regenerating, setRegenerating] = useState(false);
  const [checking, setChecking] = useState(false);
  const busy = regenerating || checking;
  const [notice, setNotice] = useState<string | null>(arrived ?? null);
  const [problem, setProblem] = useState<string | null>(null);

  if (state.status !== 'open') {
    return (
      <Message
        title="These drafts are gone"
        body="They were saved or discarded. Start a new import from the + tab."
      />
    );
  }
  const collection =
    state.collectionId === null ? null : getCollection(context, state.collectionId);
  const toSave = state.drafts.length - state.discardedCount;

  const save = () => {
    // On this screen a draft is kept unless the user discarded it.
    triage.keepAllUndecided();
    const saved = triage.save();
    removeCaptureFiles(captureId);
    router.replace({
      pathname: '/collection/[id]',
      params: { id: state.collectionId ?? '', saved: String(saved.length) },
    });
  };

  const discardAll = () => {
    triage.discardAll();
    removeCaptureFiles(captureId);
    router.back();
  };

  const regenerate = async () => {
    setRegenerating(true);
    setProblem(null);
    setNotice(null);
    try {
      const screenshot = await loadScreenshot(captureId).catch(() => null);
      const result = await regenerateDrafts(context, drafter, {
        captureId,
        adjustment,
        screenshots: screenshot === null ? [] : [{ mediaType: 'image/jpeg', base64: screenshot }],
      });
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      setVersion((value) => value + 1);
      setEditing(null);
      setAdjustment('');
      setNotice(
        result.rejectedCount > 0
          ? `New drafts are here. ${plural(result.rejectedCount, 'card was', 'cards were')} left out: a check failed.`
          : 'New drafts are here.',
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setRegenerating(false);
    }
  };

  const checkQuality = async () => {
    setChecking(true);
    setProblem(null);
    setNotice(null);
    try {
      const result = await checkCaptureQuality(context, drafter, captureId);
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      // The verdicts are stored with the drafts: read them again.
      setVersion((value) => value + 1);
      setNotice(
        result.weakCount === 0
          ? `Checked ${plural(result.checkedCount, 'draft', 'drafts')}: no problem found.`
          : `Checked ${plural(result.checkedCount, 'draft', 'drafts')}: ${plural(result.weakCount, 'looks', 'look')} weak.`,
      );
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setChecking(false);
    }
  };

  const saveEdit = (draft: TriageDraft, form: CardForm) => {
    const result = triage.edit(draft.id, contentOf(form, draft.card.tags));
    if (!result.ok) {
      setIssues(result.issues);
      return;
    }
    setIssues([]);
    setEditing(null);
  };

  return (
    <View style={common.screen}>
      <Stack.Screen options={{ title: 'Drafts' }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={common.heading} numberOfLines={2}>
            {state.title}
          </Text>
          <Text style={common.muted}>
            {plural(state.drafts.length, 'draft', 'drafts')}
            {collection ? ` for ${collection.name}` : ''} · {state.keptCount} kept ·{' '}
            {state.discardedCount} discarded
          </Text>
        </View>
        {notice !== null && <Status>{notice}</Status>}

        {state.drafts.map((draft, index) =>
          editing?.id === draft.id ? (
            <View key={draft.id} style={common.card}>
              <Text style={common.heading}>Edit draft {index + 1}</Text>
              <CardFields
                form={editing.form}
                several={draft.card.correctOptionIds.length > 1}
                change={(form) => {
                  setEditing({ id: draft.id, form });
                }}
              />
              <Issues title="This draft cannot be saved as it is:" issues={issues} />
              <View style={styles.row}>
                <Button
                  label="Save draft"
                  kind="primary"
                  style={styles.grow}
                  onPress={() => {
                    saveEdit(draft, editing.form);
                  }}
                />
                <Button
                  label="Cancel"
                  style={styles.grow}
                  onPress={() => {
                    setEditing(null);
                    setIssues([]);
                  }}
                />
              </View>
            </View>
          ) : (
            <DraftCard
              key={draft.id}
              draft={draft}
              index={index}
              disabled={busy}
              onKeep={() => {
                if (draft.decision === 'keep') triage.reset(draft.id);
                else triage.keep(draft.id);
              }}
              onDiscard={() => {
                if (draft.decision === 'discard') triage.reset(draft.id);
                else triage.discard(draft.id);
              }}
              onEdit={() => {
                setIssues([]);
                setEditing({ id: draft.id, form: formOfCard(draft.card) });
              }}
            />
          ),
        )}

        <View style={common.card}>
          <Text style={common.heading}>Check quality</Text>
          <Text style={common.muted}>
            Asks Claude to look for weak drafts: two right answers, an implausible option, an answer
            the page does not support. One more request with your API key.
          </Text>
          <Button
            label="Check quality"
            busy={checking}
            disabled={busy || editing !== null}
            onPress={() => void checkQuality()}
          />
        </View>

        <View style={common.card}>
          <Text style={common.heading}>Regenerate</Text>
          <Field
            label="What to change (optional)"
            placeholder="For example: harder questions, fewer about dates"
            value={adjustment}
            maxLength={LIMITS.maxFocusLength}
            editable={!busy}
            onChangeText={setAdjustment}
          />
          {problem !== null && (
            <Text style={styles.problem} accessibilityLiveRegion="polite">
              {problem}
            </Text>
          )}
          <Button
            label="Draft again"
            busy={regenerating}
            disabled={checking}
            accessibilityLabel="Regenerate the drafts"
            onPress={() => void regenerate()}
          />
          {regenerating && (
            <Button
              label="Cancel"
              onPress={() => {
                drafter.cancel();
              }}
            />
          )}
        </View>

        <Button
          label={`Save ${plural(toSave, 'card', 'cards')} to the collection`}
          kind="primary"
          disabled={toSave === 0 || busy || editing !== null}
          onPress={save}
        />
        <Button label="Discard all" kind="danger" disabled={busy} onPress={discardAll} />
      </ScrollView>
    </View>
  );
}

function DraftCard({
  draft,
  index,
  disabled,
  onKeep,
  onDiscard,
  onEdit,
}: {
  draft: TriageDraft;
  index: number;
  disabled: boolean;
  onKeep: () => void;
  onDiscard: () => void;
  onEdit: () => void;
}) {
  const { card } = draft;
  const discarded = draft.decision === 'discard';
  return (
    <View
      style={[common.card, discarded && styles.discarded]}
      accessibilityLabel={`Draft ${String(index + 1)}${discarded ? ', discarded' : draft.decision === 'keep' ? ', kept' : ''}`}
    >
      <Text style={common.body}>{card.question}</Text>
      {card.options.map((option, at) => {
        const correct = card.correctOptionIds.includes(option.id);
        return (
          <View key={option.id} style={[styles.option, correct && styles.correct]}>
            <Text style={styles.letter}>{LETTERS[at] ?? '•'}</Text>
            <Text style={[common.body, styles.grow]}>{option.text}</Text>
            {correct && <Text style={styles.correctText}>✓ Correct</Text>}
          </View>
        );
      })}
      <Text style={common.muted}>{card.explanation}</Text>
      <Text style={common.muted}>
        “{card.source.excerpt}”{card.source.section ? ` · § ${card.source.section}` : ''}
      </Text>
      {!draft.excerptFound && (
        <Text style={styles.warning}>The excerpt was not found on the page: check this card.</Text>
      )}
      {draft.quality?.verdict === 'weak' && (
        <View accessible accessibilityLabel={`Weak: ${draft.quality.problems.join(' ')}`}>
          <Text style={styles.warning}>The quality check found:</Text>
          {draft.quality.problems.map((text) => (
            <Text key={text} style={styles.warning}>
              • {text}
            </Text>
          ))}
        </View>
      )}
      {draft.quality?.verdict === 'ok' && (
        <Text style={common.muted}>The quality check found no problem.</Text>
      )}
      {draft.similarTo !== null && (
        <Text style={styles.warning}>
          Asks almost the same as “{draft.similarTo.question}”. Keep it only if it adds something.
        </Text>
      )}
      <View style={styles.row}>
        <Button
          label={draft.decision === 'keep' ? 'Kept ✓' : 'Keep'}
          kind={draft.decision === 'keep' ? 'primary' : 'secondary'}
          style={styles.grow}
          disabled={disabled}
          onPress={onKeep}
        />
        <Button label="Edit" style={styles.grow} disabled={disabled} onPress={onEdit} />
        <Button
          label={discarded ? 'Undo' : 'Discard'}
          kind="danger"
          style={styles.grow}
          disabled={disabled}
          onPress={onDiscard}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACING.small },
  grow: { flex: 1 },
  discarded: { opacity: 0.5 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    padding: SPACING.small,
    borderRadius: RADII.small,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  correct: { borderColor: COLORS.correct, backgroundColor: COLORS.correctSurface },
  letter: { fontWeight: '600', color: COLORS.muted, width: 16 },
  correctText: { color: COLORS.correct, fontWeight: '600', fontSize: 13 },
  warning: { color: COLORS.warning, fontSize: 14 },
  problem: { color: COLORS.wrong, fontSize: 14 },
});
