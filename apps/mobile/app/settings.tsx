// Settings (screen 10). Model, reminder and sync arrive with their issues.
import Constants from 'expo-constants';
import { ScrollView, Text, View } from 'react-native';

import { ApiKeySection } from '../src/features/api-key/ApiKeySection';
import { common } from '../src/ui/theme';

export default function Settings() {
  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <ApiKeySection />
      <View style={common.card}>
        <Text style={common.heading}>Jade Flashcards</Text>
        <Text style={common.muted}>
          Version {Constants.expoConfig?.version ?? 'unknown'}. Your cards stay on this phone.
          Android backs up your cards and reviews with your Google account; the API key and the
          device id are left out.
        </Text>
      </View>
    </ScrollView>
  );
}
