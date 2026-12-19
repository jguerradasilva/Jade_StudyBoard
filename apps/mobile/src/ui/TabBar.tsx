// The bottom bar of the Focus layout: Review, a round "+" for a new import, Collections.
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { COLORS, MIN_TOUCH_TARGET } from './theme';

const LABELS: Record<string, string> = {
  index: 'Review',
  create: 'New import',
  collections: 'Collections',
};

export function TabBar({ state, navigateToTab, insets }: BottomTabBarProps) {
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const label = LABELS[route.name] ?? route.name;
        const go = () => {
          if (!focused) navigateToTab(route.key);
        };
        if (route.name === 'create') {
          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              onPress={go}
              style={({ pressed }) => [
                styles.plus,
                { backgroundColor: pressed ? COLORS.primaryPressed : COLORS.primary },
              ]}
            >
              <Text style={styles.plusText}>+</Text>
            </Pressable>
          );
        }
        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            onPress={go}
            style={styles.tab}
          >
            <Text style={[styles.label, focused && styles.labelFocused]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: COLORS.surface,
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    paddingTop: 8,
  },
  tab: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 13, color: COLORS.muted },
  labelFocused: { color: COLORS.selectedText, fontWeight: '600' },
  plus: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: { color: COLORS.onPrimary, fontSize: 30, lineHeight: 32 },
});
