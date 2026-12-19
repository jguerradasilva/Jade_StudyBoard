// Settings (screen 10). The API key, model, reminder, backup and sync arrive with their issues.
import Constants from 'expo-constants';
import { ScrollView, Text, View } from 'react-native';

import { common } from '../src/ui/theme';

export default function Settings() {
  return (
    <ScrollView style={common.screen} contentContainerStyle={common.content}>
      <View style={common.card}>
        <Text style={common.heading}>Jade Flashcards</Text>
        <Text style={common.muted}>
          Version {Constants.expoConfig?.version ?? 'unknown'}. Your cards stay on this phone.
        </Text>
      </View>
    </ScrollView>
  );
}
