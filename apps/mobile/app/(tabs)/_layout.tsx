import { Tabs } from 'expo-router/js-tabs';

import { TabBar } from '../../src/ui/TabBar';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="review" />
      <Tabs.Screen name="create" />
      <Tabs.Screen name="collections" />
    </Tabs>
  );
}
