// Settings (screen 10): sync, how Jade asks Claude, the API key, the model, the daily reminder
// and the app.
import { getDevicePreferences } from '@jade/core';
import Constants from 'expo-constants';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { ApiKeySection } from '../src/features/api-key/ApiKeySection';
import { useDatabase } from '../src/db/DatabaseProvider';
import {
  DraftViaSection,
  LanguageSection,
  ModelSection,
  ReminderSection,
} from '../src/features/settings/PreferencesSections';
import { SyncSection } from '../src/features/settings/SyncSection';
import { common } from '../src/ui/theme';
import { useT } from '../src/i18n';

export default function Settings() {
  const text = useT();
  const context = useDatabase();
  const [via, setVia] = useState(() => getDevicePreferences(context).draftVia);
  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <LanguageSection />
      <SyncSection />
      <DraftViaSection value={via} onChange={setVia} />
      {via === 'api' && <ApiKeySection />}
      {via === 'api' && <ModelSection />}
      <ReminderSection />
      <View style={common.card}>
        <Text style={common.heading}>Jade Flashcards</Text>
        <Text style={common.muted}>
          {text.settings.about(Constants.expoConfig?.version ?? text.settings.unknownVersion)}
        </Text>
      </View>
    </ScrollView>
  );
}
