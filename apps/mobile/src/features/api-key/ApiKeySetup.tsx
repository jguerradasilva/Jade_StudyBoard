// First run (screen 01): the key, what happens to it, and the choice to do it later.
import { ScrollView, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../../ui/controls';
import { common, MIN_TOUCH_TARGET } from '../../ui/theme';
import { ApiKeyForm } from './ApiKeyForm';
import { useT } from '../../i18n';
import { LanguageSection } from '../settings/PreferencesSections';

export function ApiKeySetup({
  onDone,
  onLater,
  onUseChat,
}: {
  onDone: () => void;
  onLater: () => void;
  /** The user chose the Claude chat instead of a key (ADR 022). */
  onUseChat: () => void;
}) {
  const insets = useSafeAreaInsets();
  const text = useT();
  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={[common.content, { paddingTop: insets.top + 32 }]}
      keyboardShouldPersistTaps="handled"
    >
      <LanguageSection />
      <Text style={common.title} accessibilityRole="header">
        {text.apiKey.setupTitle}
      </Text>
      <Text style={common.body}>{text.apiKey.setupLead}</Text>
      <View style={common.card}>
        <Text style={common.muted}>{text.apiKey.setupSafety}</Text>
        <ApiKeyForm submitLabel={text.apiKey.verifyContinue} onSaved={onDone} />
      </View>
      <View style={common.card}>
        <Text style={common.muted}>{text.apiKey.noKeyHint}</Text>
        <Button label={text.apiKey.useChat} onPress={onUseChat} />
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onLater}
        style={{ minHeight: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={common.body}>{text.common.later}</Text>
      </Pressable>
    </ScrollView>
  );
}
