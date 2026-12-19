// The chat mode (ADR 022): while a request waits for the Claude chat, this sheet hands the prompt
// to the Claude app (or anything that takes text: "Copy" is in the share sheet) and takes
// Claude's answer back. The request itself waits in core's drafter.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, Modal, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppData } from '../../db/DatabaseProvider';
import { Button, Field } from '../../ui/controls';
import { COLORS, common, SPACING } from '../../ui/theme';

const CLAUDE_CHAT = 'https://claude.ai/new';

export function ChatPromptSheet() {
  const { chat, drafter } = useAppData();
  const { pending } = useSyncExternalStore(chat.subscribe, chat.getState);
  const insets = useSafeAreaInsets();
  const [answer, setAnswer] = useState('');
  const [shared, setShared] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setAnswer('');
    setShared(false);
    setProblem(null);
  }, [pending?.id]);

  if (!pending) return null;

  const share = async () => {
    try {
      const result = await Share.share({ message: pending.text });
      if (result.action === Share.sharedAction) setShared(true);
    } catch {
      setProblem('The prompt could not be shared. Try again.');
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
          Ask Claude in the chat
        </Text>
        <View style={common.card}>
          <Text style={common.body}>
            1. Share the prompt to the Claude app, or choose Copy and paste it into a new chat.
          </Text>
          <Button
            label={shared ? 'Shared' : 'Share prompt'}
            kind="primary"
            onPress={() => void share()}
          />
          <Button
            label="Open claude.ai"
            onPress={() => void Linking.openURL(CLAUDE_CHAT).catch(() => undefined)}
          />
          <Text style={common.body}>2. Copy Claude&apos;s whole reply and paste it below.</Text>
          {pending.leftOutImages > 0 && (
            <Text style={styles.warning}>
              {`${String(pending.leftOutImages)} image${pending.leftOutImages === 1 ? ' is' : 's are'} left out: the chat mode sends text only.`}
            </Text>
          )}
          <Field
            label="Claude's answer"
            placeholder="Paste the reply here"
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
            label="Use this answer"
            kind="primary"
            disabled={answer.trim() === ''}
            onPress={submit}
          />
          <Button label="Cancel" onPress={drafter.cancel} />
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  warning: { fontSize: 14, lineHeight: 20, color: COLORS.warning },
});
