import { Text, View } from 'react-native';

import { common } from './theme';

/** A whole-screen message, for states with nothing else to show. */
export function Message({ title, body }: { title: string; body: string }) {
  return (
    <View style={[common.screen, common.content, { justifyContent: 'center' }]}>
      <Text style={common.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={common.muted}>{body}</Text>
    </View>
  );
}
