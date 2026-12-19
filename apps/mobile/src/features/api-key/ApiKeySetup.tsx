// First run (screen 01): the key, what happens to it, and the choice to do it later.
import { ScrollView, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { common, MIN_TOUCH_TARGET } from '../../ui/theme';
import { ApiKeyForm } from './ApiKeyForm';

export function ApiKeySetup({ onDone, onLater }: { onDone: () => void; onLater: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={[common.content, { paddingTop: insets.top + 32 }]}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={common.title} accessibilityRole="header">
        Connect your Anthropic API key
      </Text>
      <Text style={common.body}>
        Jade Flashcards drafts cards with Claude using your own key. Reviewing needs no key.
      </Text>
      <View style={common.card}>
        <Text style={common.muted}>
          The key stays in this phone's Keystore. It is not saved in your data, not included in
          backups, exports or the sync file, and is sent only to the Anthropic API.
        </Text>
        <ApiKeyForm submitLabel="Verify & continue" onSaved={onDone} />
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onLater}
        style={{ minHeight: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={common.body}>Later</Text>
      </Pressable>
    </ScrollView>
  );
}
