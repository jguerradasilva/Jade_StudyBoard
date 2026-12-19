import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { DatabaseProvider } from '../src/db/DatabaseProvider';
import { KeyGate } from '../src/features/api-key/KeyGate';
import { ChatPromptSheet } from '../src/features/chat/ChatPromptSheet';
import { useReminderSchedule } from '../src/features/settings/useReminderSchedule';
import { useSyncInBackground } from '../src/features/settings/useSyncInBackground';
import { COLORS } from '../src/ui/theme';

/** Work the app does while any screen is open. */
function Background() {
  useReminderSchedule();
  useSyncInBackground();
  return null;
}

export default function RootLayout() {
  return (
    <DatabaseProvider>
      <Background />
      <StatusBar style="dark" />
      <ChatPromptSheet />
      <KeyGate>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: COLORS.background },
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="settings"
            options={{ headerShown: true, title: 'Settings', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="stats"
            options={{ headerShown: true, title: 'Stats', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="collection/[id]/index"
            options={{ headerShown: true, title: 'Collection', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="collection/[id]/profile"
            options={{ headerShown: true, title: 'Generation profile', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="browser"
            options={{ headerShown: true, title: 'Browser', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="capture-review"
            options={{ headerShown: true, title: 'Review capture', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="drafts/[captureId]"
            options={{ headerShown: true, title: 'Drafts', headerShadowVisible: false }}
          />
          <Stack.Screen
            name="collection/[id]/card/[cardId]"
            options={{ headerShown: true, title: 'Edit card', headerShadowVisible: false }}
          />
        </Stack>
      </KeyGate>
    </DatabaseProvider>
  );
}
