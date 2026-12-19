// Key entry: masked, checked with the API before it is stored (F1). The key goes from this field
// to the Keystore and to the API, and nowhere else.
import { PROVIDER_NAMES, type Provider } from '@jade/core';
import { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { saveKey } from './key-check';
import { keyServices } from './useApiKey';
import { useT } from '../../i18n';

export function ApiKeyForm({
  provider,
  submitLabel,
  onSaved,
  onCancel,
}: {
  /** Whose key is typed here (ADR 028). */
  provider: Provider;
  submitLabel: string;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const text = useT();
  const context = useDatabase();
  const names = PROVIDER_NAMES[provider];
  const [input, setInput] = useState('');
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async () => {
    if (checking) return;
    setChecking(true);
    setProblem(null);
    try {
      const result = await saveKey(input, keyServices(context, provider));
      if (result.ok) {
        setInput('');
        onSaved();
      } else {
        setProblem(result.message);
      }
    } catch {
      setProblem(text.apiKey.cannotStore);
    } finally {
      setChecking(false);
    }
  };

  return (
    <View style={styles.form}>
      <TextInput
        accessibilityLabel={text.apiKey.fieldLabel(names.company)}
        placeholder={names.keyHint}
        placeholderTextColor={COLORS.muted}
        value={input}
        onChangeText={setInput}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        editable={!checking}
        onSubmitEditing={() => void submit()}
        style={styles.input}
      />
      {problem !== null && (
        <Text style={styles.problem} accessibilityLiveRegion="polite">
          {problem}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: checking, disabled: checking }}
        disabled={checking}
        onPress={() => void submit()}
        style={({ pressed }) => [
          styles.primary,
          { backgroundColor: pressed ? COLORS.primaryPressed : COLORS.primary },
        ]}
      >
        {checking ? (
          <ActivityIndicator color={COLORS.onPrimary} accessibilityLabel={text.apiKey.checking} />
        ) : (
          <Text style={styles.primaryText}>{submitLabel}</Text>
        )}
      </Pressable>
      {onCancel !== undefined && (
        // A key being checked is stored when the check passes: cancelling then would not stop it.
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: checking }}
          disabled={checking}
          onPress={onCancel}
          style={styles.secondary}
        >
          <Text style={common.body}>{text.common.cancel}</Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="link"
        onPress={() => void Linking.openURL(names.keyPage).catch(() => undefined)}
        style={styles.secondary}
      >
        <Text style={styles.link}>{text.apiKey.createKey(names.company)}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: SPACING.small },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.small,
    paddingHorizontal: SPACING.small,
    fontSize: 16,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  },
  problem: { color: COLORS.wrong, fontSize: 14 },
  primary: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: COLORS.onPrimary, fontSize: 16, fontWeight: '600' },
  secondary: { minHeight: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' },
  link: { color: COLORS.accentText, fontSize: 15, textDecorationLine: 'underline' },
});
