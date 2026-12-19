// The controls the forms of the app share: buttons, labelled text fields, a choice out of a few
// and the list of problems core reported.
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from './theme';

type ButtonKind = 'primary' | 'secondary' | 'danger';

export function Button({
  label,
  kind = 'secondary',
  busy = false,
  disabled = false,
  accessibilityLabel,
  style,
  onPress,
}: {
  label: string;
  kind?: ButtonKind;
  busy?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
}) {
  const off = disabled || busy;
  const textColor =
    kind === 'primary' ? COLORS.onPrimary : kind === 'danger' ? COLORS.wrong : COLORS.accentText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary'
          ? { backgroundColor: pressed ? COLORS.primaryPressed : COLORS.primary }
          : {
              backgroundColor: pressed ? COLORS.selected : COLORS.surface,
              borderColor: kind === 'danger' ? COLORS.wrong : COLORS.primary,
              borderWidth: 1,
            },
        off && styles.off,
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={textColor} />
      ) : (
        <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** A text field with its label above it. */
export function Field({
  label,
  hint,
  style,
  ...input
}: { label: string; hint?: string } & Omit<TextInputProps, 'accessibilityLabel'>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={COLORS.muted}
        textAlignVertical={input.multiline ? 'top' : 'center'}
        {...input}
        style={[styles.input, input.multiline && styles.multiline, style]}
      />
      {hint !== undefined && <Text style={common.muted}>{hint}</Text>}
    </View>
  );
}

/** One choice out of a few, side by side. */
export function Segmented<Value extends string | number>({
  legend,
  value,
  choices,
  disabled = false,
  onChange,
}: {
  legend: string;
  value: Value;
  choices: readonly (readonly [value: Value, label: string])[];
  disabled?: boolean;
  onChange: (value: Value) => void;
}) {
  return (
    <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel={legend}>
      <Text style={styles.label}>{legend}</Text>
      <View style={styles.segments}>
        {choices.map(([choice, label]) => {
          const selected = choice === value;
          return (
            <Pressable
              key={choice}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => {
                onChange(choice);
              }}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const SHOWN_ISSUES = 20;

/** What core said is wrong, under a sentence that says what was refused. */
export function Issues({ title, issues }: { title: string; issues: readonly string[] }) {
  if (issues.length === 0) return null;
  const hidden = issues.length - SHOWN_ISSUES;
  return (
    <View style={styles.issues} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={common.body}>{title}</Text>
      {issues.slice(0, SHOWN_ISSUES).map((issue) => (
        <Text key={issue} style={common.body}>
          • {issue}
        </Text>
      ))}
      {hidden > 0 && (
        <Text style={common.body}>
          And {String(hidden)} more {hidden === 1 ? 'problem' : 'problems'}.
        </Text>
      )}
    </View>
  );
}

/** A short line that says what just happened, for screen readers too. */
export function Status({ children }: { children: ReactNode }) {
  return (
    <Text style={common.muted} accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

/** Runs an action that may fail, with a flag while it runs and its error in words. */
export function useAction(): {
  busy: boolean;
  error: string | null;
  setError: (error: string | null) => void;
  run: (action: () => Promise<void> | void) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void> | void) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.medium,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.medium,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  off: { opacity: 0.5 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.small,
    paddingHorizontal: SPACING.small,
    backgroundColor: COLORS.surface,
    fontSize: 16,
    color: COLORS.text,
  },
  multiline: { minHeight: 96, paddingVertical: SPACING.small },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.small },
  segment: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACING.medium,
    borderRadius: RADII.medium,
    borderColor: COLORS.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  segmentSelected: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  segmentText: { fontSize: 15, color: COLORS.text },
  segmentTextSelected: { color: COLORS.onPrimary, fontWeight: '600' },
  issues: {
    gap: 4,
    padding: SPACING.small,
    borderRadius: RADII.small,
    borderColor: COLORS.warning,
    borderWidth: 1,
    backgroundColor: COLORS.warningSurface,
  },
});
