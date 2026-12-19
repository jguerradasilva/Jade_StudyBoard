import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS, MIN_TOUCH_TARGET, SPACING } from './theme';
import { useT } from '../i18n';

/** The ways to Stats and to Settings, at the top right of each main screen. */
export function HeaderSettings() {
  const text = useT();
  return (
    <View style={styles.links}>
      <Link href="/stats" asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.nav.stats}
          style={styles.settings}
        >
          <Text style={styles.statsText}>{text.nav.stats}</Text>
        </Pressable>
      </Link>
      <Link href="/settings" asChild>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={text.nav.settings}
          style={styles.settings}
        >
          <Text style={styles.settingsText}>⚙</Text>
        </Pressable>
      </Link>
    </View>
  );
}

/** The top of a main screen: a small label, a title and the way to Settings. */
export function ScreenHeader({
  label,
  title,
  detail,
}: {
  label?: string;
  title: string;
  detail?: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + SPACING.small }]}>
      <View style={styles.titles}>
        {label !== undefined && <Text style={styles.label}>{label}</Text>}
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      </View>
      {detail !== undefined && <Text style={styles.detail}>{detail}</Text>}
      <HeaderSettings />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.small,
    paddingHorizontal: SPACING.medium,
    paddingBottom: SPACING.small,
  },
  titles: { flex: 1 },
  label: { fontSize: 13, color: COLORS.muted },
  title: { fontSize: 20, fontWeight: '600', color: COLORS.text },
  detail: { fontSize: 14, color: COLORS.muted },
  settings: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsText: { fontSize: 20, color: COLORS.text },
  statsText: { fontSize: 14, fontWeight: '600', color: COLORS.accentText },
  links: { flexDirection: 'row', alignItems: 'center' },
});
