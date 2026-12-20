// Settings (screen 10): sync, who answers and how Jade asks, the API key, the model, the daily
// reminder and the app.
import { getDevicePreferences } from '@jade/core';
import Constants from 'expo-constants';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { ApiKeySection } from '../src/features/api-key/ApiKeySection';
import { useDatabase } from '../src/db/DatabaseProvider';
import {
  DraftViaSection,
  LanguageSection,
  ListedModelSection,
  ModelSection,
  ProviderSection,
  AnswerSoundsSection,
  ReminderSection,
} from '../src/features/settings/PreferencesSections';
import { SyncSection } from '../src/features/settings/SyncSection';
import { common } from '../src/ui/theme';
import { useT } from '../src/i18n';

export default function Settings() {
  const text = useT();
  const context = useDatabase();
  const [preferences, setPreferences] = useState(() => getDevicePreferences(context));
  const { provider, draftVia } = preferences;
  return (
    <ScrollView
      style={common.screen}
      contentContainerStyle={common.content}
      keyboardShouldPersistTaps="handled"
    >
      <LanguageSection />
      <SyncSection />
      <ProviderSection value={provider} onChange={setPreferences} />
      <DraftViaSection provider={provider} value={draftVia} onChange={setPreferences} />
      {draftVia === 'api' && (
        <ApiKeySection
          // Each provider has its own key: nothing typed for one is shown for another.
          key={provider}
          provider={provider}
          onChanged={() => {
            // The first key of OpenAI or Gemini that works also picks a model.
            setPreferences(getDevicePreferences(context));
          }}
        />
      )}
      {draftVia === 'api' && provider === 'anthropic' && <ModelSection />}
      {draftVia === 'api' && provider !== 'anthropic' && (
        <ListedModelSection
          key={provider}
          provider={provider}
          model={preferences.providerModels[provider]}
          onChange={setPreferences}
        />
      )}
      <ReminderSection />
      <AnswerSoundsSection />
      <View style={common.card}>
        <Text style={common.heading}>Jade StudyBoard</Text>
        <Text style={common.muted}>
          {text.settings.about(Constants.expoConfig?.version ?? text.settings.unknownVersion)}
        </Text>
      </View>
    </ScrollView>
  );
}
