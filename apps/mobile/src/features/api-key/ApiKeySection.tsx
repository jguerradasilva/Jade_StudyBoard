// Settings: the key's status, Test and Replace (F1).
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { createClaudeApi } from '../../platform/claude';
import { keyVault } from '../../platform/key-vault';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { ApiKeyForm } from './ApiKeyForm';
import { testStoredKey, type KeyResult } from './key-check';
import { useHasApiKey } from './useApiKey';

export function ApiKeySection() {
  const { hasKey, refresh } = useHasApiKey();
  const [replacing, setReplacing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<KeyResult | null>(null);

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await testStoredKey({ vault: keyVault, createClaudeApi }));
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={common.card}>
      <Text style={common.heading} accessibilityRole="header">
        Anthropic API key
      </Text>
      <Text style={common.muted}>
        {hasKey === true
          ? 'Stored in the Android Keystore on this phone. Not in backups.'
          : 'No API key on this phone yet. Drafting cards needs one.'}
      </Text>
      {replacing ? (
        <ApiKeyForm
          submitLabel="Verify & save"
          onCancel={() => {
            setReplacing(false);
          }}
          onSaved={() => {
            setReplacing(false);
            setResult({ ok: true });
            refresh();
          }}
        />
      ) : (
        <View style={styles.row}>
          {hasKey === true && (
            <Pressable
              accessibilityRole="button"
              disabled={testing}
              onPress={() => void test()}
              style={styles.button}
            >
              {testing ? (
                <ActivityIndicator color={COLORS.text} accessibilityLabel="Testing the key" />
              ) : (
                <Text style={common.body}>Test key</Text>
              )}
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setReplacing(true);
              setResult(null);
            }}
            style={styles.button}
          >
            <Text style={common.body}>{hasKey === true ? 'Replace key' : 'Add key'}</Text>
          </Pressable>
        </View>
      )}
      {result !== null && !replacing && (
        <Text
          style={{ color: result.ok ? COLORS.correct : COLORS.wrong, fontSize: 14 }}
          accessibilityLiveRegion="polite"
        >
          {result.ok ? '✓ The key works.' : result.message}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACING.small },
  button: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
