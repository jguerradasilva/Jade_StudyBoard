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
import { useT } from '../../i18n';

const LETTERS = 'ABCDEFGHIJ';

export function DraftsScreen() {
  const { context, drafter } = useAppData();
  const text = useT();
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
    return <Message title={text.drafts.goneTitle} body={text.drafts.goneBody} />;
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
          ? text.drafts.regeneratedRejected(result.rejectedCount)
          : text.drafts.regenerated,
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
          ? text.drafts.checkedOk(result.checkedCount)
          : text.drafts.checkedWeak(result.checkedCount, result.weakCount),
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
      <Stack.Screen options={{ title: text.nav.drafts }} />
      <ScrollView contentContainerStyle={common.content} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={common.heading} numberOfLines={2}>
            {state.title}
          </Text>
          <Text style={common.muted}>
            {text.drafts.summary(
              state.drafts.length,
              collection ? collection.name : null,
              state.keptCount,
              state.discardedCount,
            )}
          </Text>
        </View>
        {notice !== null && <Status>{notice}</Status>}

        {state.drafts.map((draft, index) =>
          editing?.id === draft.id ? (
            <View key={draft.id} style={common.card}>
              <Text style={common.heading}>{text.drafts.editDraft(index + 1)}</Text>
              <CardFields
                form={editing.form}
                several={draft.card.correctOptionIds.length > 1}
                change={(form) => {
                  setEditing({ id: draft.id, form });
                }}
              />
              <Issues title={text.drafts.cannotSave} issues={issues} />
              <View style={styles.row}>
                <Button
                  label={text.drafts.saveDraft}
                  kind="primary"
                  style={styles.grow}
                  onPress={() => {
                    saveEdit(draft, editing.form);
                  }}
                />
                <Button
                  label={text.common.cancel}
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
          <Text style={common.heading}>{text.drafts.checkTitle}</Text>
          <Text style={common.muted}>{text.drafts.checkLead}</Text>
          <Button
            label={text.drafts.checkTitle}
            busy={checking}
            disabled={busy || editing !== null}
            onPress={() => void checkQuality()}
          />
        </View>

        <View style={common.card}>
          <Text style={common.heading}>{text.drafts.regenerateTitle}</Text>
          <Field
            label={text.drafts.adjustment}
            placeholder={text.drafts.adjustmentPlaceholder}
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
            label={text.drafts.draftAgain}
            busy={regenerating}
            disabled={checking}
            accessibilityLabel={text.drafts.regenerateLabel}
            onPress={() => void regenerate()}
          />
          {regenerating && (
            <Button
              label={text.common.cancel}
              onPress={() => {
                drafter.cancel();
              }}
            />
          )}
        </View>

        <Button
          label={text.drafts.saveAll(toSave)}
          kind="primary"
          disabled={toSave === 0 || busy || editing !== null}
          onPress={save}
        />
        <Button label={text.drafts.discardAll} kind="danger" disabled={busy} onPress={discardAll} />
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
  const text = useT();
  const { card } = draft;
  const discarded = draft.decision === 'discard';
  return (
    <View
      style={[common.card, discarded && styles.discarded]}
      accessibilityLabel={text.drafts.draftLabel(index + 1, draft.decision)}
    >
      <Text style={common.body}>{card.question}</Text>
      {card.options.map((option, at) => {
        const correct = card.correctOptionIds.includes(option.id);
        return (
          <View key={option.id} style={[styles.option, correct && styles.correct]}>
            <Text style={styles.letter}>{LETTERS[at] ?? '•'}</Text>
            <Text style={[common.body, styles.grow]}>{option.text}</Text>
            {correct && (
              <Text style={styles.correctText}>
                <Text style={styles.check}>✓ </Text>
                {text.drafts.correct}
              </Text>
            )}
          </View>
        );
      })}
      <Text style={common.muted}>{card.explanation}</Text>
      <Text style={common.muted}>
        “{card.source.excerpt}”{card.source.section ? ` · § ${card.source.section}` : ''}
      </Text>
      {!draft.excerptFound && <Text style={styles.warning}>{text.drafts.excerptMissing}</Text>}
      {draft.quality?.verdict === 'weak' && (
        <View
          accessible
          accessibilityLabel={text.drafts.weakLabel(draft.quality.problems.join(' '))}
        >
          <Text style={styles.warning}>{text.drafts.qualityFound}</Text>
          {draft.quality.problems.map((problem) => (
            <Text key={problem} style={styles.warning}>
              • {problem}
            </Text>
          ))}
        </View>
      )}
      {draft.quality?.verdict === 'ok' && <Text style={common.muted}>{text.drafts.qualityOk}</Text>}
      {draft.similarTo !== null && (
        <Text style={styles.warning}>{text.drafts.similar(draft.similarTo.question)}</Text>
      )}
      <View style={styles.row}>
        <Button
          label={draft.decision === 'keep' ? text.drafts.kept : text.drafts.keep}
          kind={draft.decision === 'keep' ? 'primary' : 'secondary'}
          style={styles.grow}
          disabled={disabled}
          onPress={onKeep}
        />
        <Button label={text.drafts.edit} style={styles.grow} disabled={disabled} onPress={onEdit} />
        <Button
          label={discarded ? text.drafts.undo : text.drafts.discard}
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
  correctText: { color: COLORS.text, fontWeight: '600', fontSize: 13 },
  check: { color: COLORS.correct },
  warning: { color: COLORS.warning, fontSize: 14 },
  problem: { color: COLORS.wrong, fontSize: 14 },
});
