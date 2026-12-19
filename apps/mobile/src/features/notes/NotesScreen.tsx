// Sticky notes (MVP 4, ADR 025): short coloured notes, saved as they are written. The rules
// (order, limits, what a change writes) are core's, the same the desktop board uses.
import {
  coreMessages,
  createNote,
  deleteNote,
  listNotes,
  MAX_NOTE_LENGTH,
  moveNote,
  NOTE_COLORS,
  updateNote,
  type NoteColor,
  type StickyNote,
} from '@jade/core';
import { NOTE_PAPER } from '@jade/core/design';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { useCoreQuery } from '../../db/useCoreQuery';
import { useT } from '../../i18n';
import { Button } from '../../ui/controls';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';

/** How long after the last key a note is saved. */
const SAVE_DELAY_MS = 600;
/** From how few characters left the count is shown. */
const SHOW_LEFT_BELOW = 200;

function IconButton({
  label,
  glyph,
  disabled = false,
  onPress,
}: {
  label: string;
  glyph: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.iconButton, disabled && styles.off]}
    >
      <Text style={styles.glyph}>{glyph}</Text>
    </Pressable>
  );
}

interface NoteCardProps {
  note: StickyNote;
  index: number;
  total: number;
  fresh: boolean;
  onChanged: () => void;
  onProblem: (message: string) => void;
}

function NoteCard({ note, index, total, fresh, onChanged, onProblem }: NoteCardProps) {
  const text = useT();
  const m = text.notes;
  const context = useDatabase();
  const [value, setValue] = useState(note.text);
  /** The text the database has. What differs from it is still to be saved. */
  const saved = useRef(note.text);
  const latest = useRef(value);
  latest.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gone = useRef(false);

  const attempt = useCallback(
    (change: () => void) => {
      try {
        change();
        onChanged();
      } catch {
        onProblem(coreMessages().study.noteGone);
        onChanged();
      }
    },
    [onChanged, onProblem],
  );

  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = latest.current;
    if (gone.current || next === saved.current) return;
    saved.current = next;
    attempt(() => {
      updateNote(context, note.id, { text: next });
    });
  }, [attempt, context, note.id]);

  // A note that leaves the screen with unsaved text is saved on the way out.
  useEffect(() => save, [save]);

  // A sync brought another text for this note while nothing was being typed here.
  useEffect(() => {
    if (latest.current === saved.current && note.text !== saved.current) {
      saved.current = note.text;
      setValue(note.text);
    }
  }, [note.text]);

  const remove = () => {
    gone.current = true;
    attempt(() => {
      deleteNote(context, note.id);
    });
  };
  const left = MAX_NOTE_LENGTH - value.length;
  const colors = coreMessages().study.noteColors;

  return (
    <View style={[styles.note, { backgroundColor: COLORS[NOTE_PAPER[note.color]] }]}>
      <TextInput
        accessibilityLabel={m.noteText(index + 1, total)}
        placeholder={m.placeholder}
        placeholderTextColor={COLORS.muted}
        multiline
        autoFocus={fresh}
        maxLength={MAX_NOTE_LENGTH}
        textAlignVertical="top"
        value={value}
        onChangeText={(next) => {
          setValue(next);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(save, SAVE_DELAY_MS);
        }}
        onBlur={save}
        style={styles.noteText}
      />
      {left <= SHOW_LEFT_BELOW && <Text style={common.muted}>{m.left(left)}</Text>}
      <View style={styles.tools}>
        <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel={m.color}>
          {NOTE_COLORS.map((color: NoteColor) => (
            <Pressable
              key={color}
              accessibilityRole="radio"
              accessibilityLabel={colors[color]}
              accessibilityState={{ checked: note.color === color }}
              hitSlop={8}
              onPress={() => {
                if (note.color === color) return;
                attempt(() => {
                  updateNote(context, note.id, { color });
                });
              }}
              style={[
                styles.swatch,
                { backgroundColor: COLORS[NOTE_PAPER[color]] },
                note.color === color && styles.swatchChosen,
              ]}
            />
          ))}
        </View>
        <IconButton
          label={m.moveEarlier}
          glyph="↑"
          disabled={index === 0}
          onPress={() => {
            attempt(() => {
              moveNote(context, note.id, index - 1);
            });
          }}
        />
        <IconButton
          label={m.moveLater}
          glyph="↓"
          disabled={index === total - 1}
          onPress={() => {
            attempt(() => {
              moveNote(context, note.id, index + 1);
            });
          }}
        />
        <IconButton
          label={m.delete}
          glyph="✕"
          onPress={() => {
            // An empty note has nothing to lose.
            if (value.trim() === '') {
              remove();
              return;
            }
            Alert.alert(m.deleteTitle, m.deleteBody, [
              { text: text.common.cancel, style: 'cancel' },
              { text: text.common.delete, style: 'destructive', onPress: remove },
            ]);
          }}
        />
      </View>
    </View>
  );
}

export function NotesScreen() {
  const text = useT();
  const m = text.notes;
  const context = useDatabase();
  const { value: notes, refresh } = useCoreQuery(listNotes);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={common.muted}>{m.lead}</Text>
      <Button
        label={m.newNote}
        kind="primary"
        onPress={() => {
          setProblem(null);
          setFreshId(createNote(context).id);
          refresh();
        }}
      />
      {problem !== null && (
        <Text style={styles.problem} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {problem}
        </Text>
      )}
      {notes.length === 0 && <Text style={common.muted}>{m.empty}</Text>}
      {notes.map((note, index) => (
        <NoteCard
          key={note.id}
          note={note}
          index={index}
          total={notes.length}
          fresh={note.id === freshId}
          onChanged={refresh}
          onProblem={setProblem}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  note: {
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.medium,
    padding: SPACING.medium,
    paddingBottom: SPACING.small,
    gap: SPACING.small,
  },
  noteText: { minHeight: 96, padding: 0, fontSize: 16, lineHeight: 23, color: COLORS.text },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatches: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.muted,
  },
  swatchChosen: { borderWidth: 3, borderColor: COLORS.text },
  iconButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { fontSize: 20, color: COLORS.text },
  off: { opacity: 0.35 },
  problem: {
    fontSize: 14,
    color: COLORS.wrong,
    backgroundColor: COLORS.wrongSurface,
    borderRadius: RADII.small,
    padding: SPACING.small,
  },
});
