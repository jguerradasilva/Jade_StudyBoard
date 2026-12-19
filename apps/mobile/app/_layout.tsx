import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { DatabaseProvider } from '../src/db/DatabaseProvider';
import { KeyGate } from '../src/features/api-key/KeyGate';
import { COLORS } from '../src/ui/theme';

export default function RootLayout() {
  return (
    <DatabaseProvider>
      <StatusBar style="dark" />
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
        </Stack>
      </KeyGate>
    </DatabaseProvider>
  );
}
