// The chat mode (ADR 022): while a request waits for the Claude chat, this sheet hands the prompt
// to the Claude app (or anything that takes text: "Copy" is in the share sheet) and takes
// Claude's answer back. The request itself waits in core's drafter.
import { getDevicePreferences, PROVIDER_NAMES } from '@jade/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, Modal, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppData } from '../../db/DatabaseProvider';
import { Button, Field } from '../../ui/controls';
import { COLORS, common, SPACING } from '../../ui/theme';
import { useT } from '../../i18n';

export function ChatPromptSheet() {
  const { chat, drafter, context } = useAppData();
  const { pending } = useSyncExternalStore(chat.subscribe, chat.getState);
  const insets = useSafeAreaInsets();
  const text = useT();
  const [answer, setAnswer] = useState('');
  const [shared, setShared] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setAnswer('');
    setShared(false);
    setProblem(null);
  }, [pending?.id]);

  if (!pending) return null;
  // The chat of the provider chosen in Settings (ADR 028).
  const { assistant, chatPage } = PROVIDER_NAMES[getDevicePreferences(context).provider];

  const share = async () => {
    try {
      const result = await Share.share({ message: pending.text });
      if (result.action === Share.sharedAction) setShared(true);
    } catch {
      setProblem(text.chat.shareFailed);
    }
  };

  const submit = () => {
    const result = chat.answer(answer);
    if (!result.ok) setProblem(result.message);
  };

  return (
    <Modal visible animationType="slide" onRequestClose={drafter.cancel}>
      <ScrollView
        style={common.screen}
        contentContainerStyle={[common.content, { paddingTop: insets.top + SPACING.medium }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={common.title} accessibilityRole="header">
          {text.chat.title(assistant)}
        </Text>
        <View style={common.card}>
          <Text style={common.body}>{text.chat.shareStep(assistant)}</Text>
          <Button
            label={shared ? text.chat.shared : text.chat.share}
            kind="primary"
            onPress={() => void share()}
          />
          <Button
            label={text.chat.openSite(assistant)}
            onPress={() => void Linking.openURL(chatPage).catch(() => undefined)}
          />
          <Text style={common.body}>{text.chat.pasteStep(assistant)}</Text>
          {pending.leftOutImages > 0 && (
            <Text style={styles.warning}>{text.chat.imagesLeftOut(pending.leftOutImages)}</Text>
          )}
          <Field
            label={text.chat.answer(assistant)}
            placeholder={text.chat.answerPlaceholder}
            multiline
            numberOfLines={8}
            autoCorrect={false}
            autoCapitalize="none"
            value={answer}
            onChangeText={(text) => {
              setAnswer(text);
              setProblem(null);
            }}
          />
          {problem !== null && (
            <Text style={styles.warning} accessibilityRole="alert">
              {problem}
            </Text>
          )}
          <Button
            label={text.chat.useAnswer}
            kind="primary"
            disabled={answer.trim() === ''}
            onPress={submit}
          />
          <Button label={text.common.cancel} onPress={drafter.cancel} />
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  warning: { fontSize: 14, lineHeight: 20, color: COLORS.warning },
});
