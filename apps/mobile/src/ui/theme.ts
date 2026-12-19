import { COLORS, MIN_TOUCH_TARGET, RADII } from '@jade/core/design';
import { StyleSheet } from 'react-native';

export { COLORS, MIN_TOUCH_TARGET, RADII };

export const SPACING = { small: 8, medium: 16, large: 24 } as const;

export const common = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.medium, gap: SPACING.medium },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.large,
    padding: SPACING.medium,
    gap: SPACING.small,
  },
  title: { fontSize: 22, fontWeight: '600', color: COLORS.text },
  heading: { fontSize: 17, fontWeight: '600', color: COLORS.text },
  body: { fontSize: 15, color: COLORS.text, lineHeight: 22 },
  muted: { fontSize: 14, color: COLORS.muted, lineHeight: 20 },
});
