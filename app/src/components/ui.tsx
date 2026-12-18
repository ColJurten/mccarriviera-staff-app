import type { ReactNode } from 'react';
import { Link, type Href } from 'expo-router';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { t, type TranslationKey } from '../i18n';
import { theme } from '../theme/tokens';

export function useWide() {
  return useWindowDimensions().width >= theme.layout.breakpoint;
}
export function Label({
  text,
  kind = 'body',
}: {
  text: TranslationKey;
  kind?: 'body' | 'muted' | 'overline';
}) {
  return (
    <Text
      style={[
        styles.text,
        kind === 'muted' && styles.muted,
        kind === 'overline' && styles.overline,
      ]}
    >
      {t(text)}
    </Text>
  );
}
export function Title({ text }: { text: TranslationKey }) {
  const wide = useWide();
  return (
    <Text
      accessibilityRole="header"
      style={[
        styles.title,
        { fontSize: wide ? theme.type.titleWide : theme.type.titleNarrow },
      ]}
    >
      {t(text)}
    </Text>
  );
}
export function Wordmark() {
  return (
    <View
      accessible
      accessibilityLabel={t('brand.label')}
      style={styles.wordmark}
    >
      <Text style={styles.brand}>{t('brand.name')}</Text>
      <Text style={styles.region}>{t('brand.region')}</Text>
    </View>
  );
}
export function Action({
  text,
  href,
  onPress,
  secondary = false,
  disabled = false,
  selected,
  label,
  compact = false,
  icon,
  count,
  expanded,
}: {
  text: TranslationKey;
  href?: Href;
  onPress?: () => void;
  secondary?: boolean;
  disabled?: boolean;
  selected?: boolean;
  label?: TranslationKey;
  compact?: boolean;
  icon?: ReactNode;
  count?: number;
  expanded?: boolean;
}) {
  const buttonStyle = StyleSheet.flatten([
    styles.button,
    compact && styles.compactButton,
    secondary && styles.secondaryButton,
    disabled && styles.pressed,
  ]);
  const button = (
    <Pressable
      disabled={disabled}
      accessibilityLabel={label ? t(label) : undefined}
      aria-pressed={href ? undefined : selected}
      aria-expanded={expanded}
      onPress={onPress}
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
        ...(expanded === undefined ? {} : { expanded }),
      }}
      accessibilityRole={href ? 'link' : 'button'}
      style={
        href
          ? buttonStyle
          : ({ pressed }) =>
              StyleSheet.flatten([buttonStyle, pressed && styles.pressed])
      }
    >
      {icon && (
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {icon}
        </View>
      )}
      <Text
        style={[styles.buttonText, secondary && styles.secondaryButtonText]}
      >
        {t(text)}
        {!!count && `${t('vehicle.separator')}${count}`}
      </Text>
    </Pressable>
  );
  return href ? (
    <Link href={href} asChild>
      {button}
    </Link>
  ) : (
    button
  );
}
export function Panel({
  children,
  large = false,
}: {
  children: ReactNode;
  large?: boolean;
}) {
  return (
    <View style={[styles.panel, large && { borderRadius: theme.radius.large }]}>
      {children}
    </View>
  );
}
export const styles = StyleSheet.create({
  text: {
    color: theme.colors.text,
    fontFamily: theme.fonts.body,
    fontSize: theme.type.body,
    lineHeight: theme.type.bodyLineHeight,
    flexShrink: 1,
  },
  muted: { color: theme.colors.muted },
  overline: {
    color: theme.colors.accent,
    fontFamily: theme.fonts.bold,
    fontSize: theme.type.overline,
    letterSpacing: theme.tracking.overline,
  },
  title: {
    color: theme.colors.text,
    fontFamily: theme.fonts.title,
    flexShrink: 1,
  },
  wordmark: {
    alignItems: 'center',
    gap: theme.space.xs,
    padding: theme.space.md,
  },
  brand: {
    color: theme.colors.text,
    fontFamily: theme.fonts.title,
    fontSize: theme.type.section,
  },
  region: {
    color: theme.colors.accent,
    fontFamily: theme.fonts.bold,
    fontSize: theme.type.label,
    letterSpacing: theme.tracking.overline,
  },
  button: {
    minHeight: theme.size.target,
    borderRadius: theme.radius.control,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: theme.space.md,
    paddingVertical: theme.space.sm,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.accent,
  },
  secondaryButton: {
    backgroundColor: theme.colors.card,
    borderColor: theme.colors.borderGold,
  },
  compactButton: {
    height: theme.size.target,
    minWidth: theme.size.target,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: theme.space.sm,
    paddingVertical: 0,
  },
  buttonText: {
    color: theme.colors.onAccent,
    fontFamily: theme.fonts.bold,
    fontSize: theme.type.body,
    textAlign: 'center',
    flexShrink: 1,
  },
  secondaryButtonText: { color: theme.colors.accentLight },
  pressed: { opacity: theme.opacity.pressed },
  panel: {
    padding: theme.space.lg,
    gap: theme.space.md,
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.card,
  },
  stack: { gap: theme.space.lg },
});

export function Field({
  label,
  ...props
}: import('react-native').TextInputProps & { label: TranslationKey }) {
  return (
    <View style={{ gap: theme.space.sm }}>
      <Label text={label} kind="overline" />
      <TextInput
        {...props}
        accessibilityLabel={t(label)}
        placeholderTextColor={theme.colors.placeholder}
        style={[
          styles.text,
          {
            minHeight: theme.size.control,
            backgroundColor: theme.colors.field,
            borderColor: theme.colors.borderField,
            borderWidth: 1,
            borderRadius: theme.radius.control,
            padding: theme.space.md,
          },
          props.style,
        ]}
      />
    </View>
  );
}
