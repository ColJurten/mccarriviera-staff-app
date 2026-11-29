import { Link, useLocalSearchParams, usePathname } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { t } from '../i18n';
import { flows, type Flow } from '../navigation/routes';
import { theme } from '../theme/tokens';
import { Action, Label, Panel, Title, Wordmark } from './ui';

export function FlowShell() {
  const path = usePathname();
  const flow: Flow = path.startsWith('/retour') ? 'retour' : 'depart';
  const { step } = useLocalSearchParams<{ step?: string }>();
  const steps = flows[flow];
  const current = step === undefined ? 1 : Number(step);
  const key = steps[current - 1];
  if (!key || !Number.isInteger(current))
    return (
      <View style={s.body}>
        <Title text="notFound.title" />
        <Action href={`/${flow}`} text={`${flow}.title`} />
      </View>
    );
  return (
    <SafeAreaView style={s.root}>
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.header}>
          <Wordmark />
          <Action href="/" text="nav.exit" secondary />
        </View>
        <View style={s.steps} accessibilityLabel={t('flow.steps')}>
          {steps.map((label, index) => (
            <Link
              key={label}
              href={index === 0 ? `/${flow}` : `/${flow}/${index + 1}`}
              asChild
            >
              <Pressable
                accessibilityRole="link"
                aria-selected={index + 1 === current}
                accessibilityState={{ selected: index + 1 === current }}
                style={StyleSheet.flatten([
                  s.step,
                  index + 1 === current && s.currentStep,
                ])}
              >
                <Text style={s.stepText}>
                  {index + 1}
                  {' · '}
                  {t(label)}
                </Text>
              </Pressable>
            </Link>
          ))}
        </View>
        <View style={s.body}>
          <Label text={`${flow}.title`} kind="overline" />
          <Title text={key} />
          <Panel>
            <Label text="flow.description" kind="muted" />
          </Panel>
          <View style={s.actions}>
            {current > 1 && (
              <Action
                href={current === 2 ? `/${flow}` : `/${flow}/${current - 1}`}
                text="nav.previous"
                secondary
              />
            )}
            <Action
              href={current === steps.length ? '/' : `/${flow}/${current + 1}`}
              text={current === steps.length ? 'nav.finish' : 'nav.next'}
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.background },
  scroll: { flexGrow: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.space.lg,
    backgroundColor: theme.colors.surfaceLow,
  },
  steps: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: theme.space.sm,
    padding: theme.space.md,
    borderBottomWidth: 1,
    borderColor: theme.colors.borderFaint,
  },
  step: {
    minHeight: theme.size.target,
    padding: theme.space.md,
    borderRadius: theme.radius.control,
  },
  currentStep: { backgroundColor: theme.colors.selected },
  stepText: {
    color: theme.colors.accentLight,
    fontFamily: theme.fonts.semibold,
    fontSize: theme.type.caption,
  },
  body: {
    width: '100%',
    maxWidth: theme.size.content,
    alignSelf: 'center',
    padding: theme.space.lg,
    gap: theme.space.lg,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.space.md },
});
