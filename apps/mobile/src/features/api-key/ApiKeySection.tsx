// Settings: the key's status, Test and Replace (F1).
import { PROVIDER_NAMES, type Provider } from '@jade/core';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useDatabase } from '../../db/DatabaseProvider';
import { COLORS, common, MIN_TOUCH_TARGET, RADII, SPACING } from '../../ui/theme';
import { ApiKeyForm } from './ApiKeyForm';
import { testStoredKey, type KeyResult } from './key-check';
import { keyServices, useHasApiKey } from './useApiKey';
import { useT } from '../../i18n';

export function ApiKeySection({
  provider,
  onChanged,
}: {
  /** Whose key this section is about (ADR 028). */
  provider: Provider;
  /** A key was stored: what depends on it can be read again. */
  onChanged: () => void;
}) {
  const text = useT();
  const context = useDatabase();
  const { hasKey, refresh } = useHasApiKey(provider);
  const [replacing, setReplacing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<KeyResult | null>(null);

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await testStoredKey(keyServices(context, provider)));
    } finally {
      setTesting(false);
    }
  };

  return (
    <View style={common.card}>
      <Text style={common.heading} accessibilityRole="header">
        {text.apiKey.title(PROVIDER_NAMES[provider].company)}
      </Text>
      <Text style={common.muted}>{hasKey === true ? text.apiKey.stored : text.apiKey.missing}</Text>
      {replacing ? (
        <ApiKeyForm
          provider={provider}
          submitLabel={text.apiKey.verifySave}
          onCancel={() => {
            setReplacing(false);
          }}
          onSaved={() => {
            setReplacing(false);
            setResult({ ok: true });
            refresh();
            onChanged();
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
                <ActivityIndicator color={COLORS.text} accessibilityLabel={text.apiKey.testing} />
              ) : (
                <Text style={common.body}>{text.apiKey.test}</Text>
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
            <Text style={common.body}>
              {hasKey === true ? text.apiKey.replace : text.apiKey.add}
            </Text>
          </Pressable>
        </View>
      )}
      {result !== null && !replacing && (
        <Text
          style={{ color: result.ok ? COLORS.correct : COLORS.wrong, fontSize: 14 }}
          accessibilityLiveRegion="polite"
        >
          {result.ok ? text.apiKey.works : result.message}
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
