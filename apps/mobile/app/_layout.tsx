import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { DatabaseProvider } from '../src/db/DatabaseProvider';
import { KeyGate } from '../src/features/api-key/KeyGate';
import { ChatPromptSheet } from '../src/features/chat/ChatPromptSheet';
import { usePomodoroRunner } from '../src/features/pomodoro/usePomodoroRunner';
import { useReminderSchedule } from '../src/features/settings/useReminderSchedule';
import { useSyncInBackground } from '../src/features/settings/useSyncInBackground';
import { COLORS } from '../src/ui/theme';
import { useT } from '../src/i18n';

/** Work the app does while any screen is open. */
function Background() {
  useReminderSchedule();
  useSyncInBackground();
  usePomodoroRunner();
  return null;
}

export default function RootLayout() {
  const text = useT();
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
            options={{ headerShown: true, title: text.nav.settings, headerShadowVisible: false }}
          />
          {/* The simulation draws its own top bar, with the clock (ADR 027). */}
          <Stack.Screen name="exam" />
          <Stack.Screen
            name="pomodoro"
            options={{ headerShown: true, title: text.nav.pomodoro, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="notes"
            options={{ headerShown: true, title: text.nav.notes, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="calendar"
            options={{ headerShown: true, title: text.nav.calendar, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="music"
            options={{ headerShown: true, title: text.nav.music, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="notebook/index"
            options={{ headerShown: true, title: text.nav.notebook, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="notebook/[id]"
            options={{ headerShown: true, title: text.nav.page, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="stats"
            options={{ headerShown: true, title: text.nav.stats, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="collection/[id]/index"
            options={{ headerShown: true, title: text.nav.collection, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="collection/[id]/profile"
            options={{ headerShown: true, title: text.nav.profile, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="browser"
            options={{ headerShown: true, title: text.nav.browser, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="capture-review"
            options={{
              headerShown: true,
              title: text.nav.captureReview,
              headerShadowVisible: false,
            }}
          />
          <Stack.Screen
            name="drafts/[captureId]"
            options={{ headerShown: true, title: text.nav.drafts, headerShadowVisible: false }}
          />
          <Stack.Screen
            name="collection/[id]/card/[cardId]"
            options={{ headerShown: true, title: text.nav.editCard, headerShadowVisible: false }}
          />
        </Stack>
      </KeyGate>
    </DatabaseProvider>
  );
}
