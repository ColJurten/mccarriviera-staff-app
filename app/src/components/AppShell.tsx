import { useEffect, useRef, type ReactNode, type ComponentRef } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, usePathname } from 'expo-router';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useClients } from '../clients/ClientProvider';
import { useFleet } from '../vehicles/VehicleProvider';
import { observePullRefresh } from '../platform/fleet-events';
import { t } from '../i18n';
import { destinations, isDestinationSelected } from '../navigation/routes';
import { theme } from '../theme/tokens';
import { Action, Wordmark, useWide } from './ui';

export function AppShell({ children }: { children: ReactNode }) {
  const wide = useWide();
  const path = usePathname();
  const fleet = useFleet();
  const clients = useClients();
  const { online, refresh, refreshing } = path.startsWith('/clients')
    ? clients
    : fleet;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (!wide && scroll.current)
      return observePullRefresh(scroll.current, () => {
        void refresh();
      });
  }, [wide, path, refresh]);
  const navigation = (
    <View
      testID={wide ? 'sidebar' : 'tab-bar'}
      accessibilityLabel={t('nav.main')}
      style={wide ? s.sidebar : s.tabs}
    >
      {wide && (
        <>
          <Wordmark />
          <View style={s.flowActions}>
            <Action href="/depart" text="depart.title" />
            <Action href="/retour" text="retour.title" secondary />
          </View>
        </>
      )}
      {destinations.map(({ href, label, icon }) => {
        const selected = isDestinationSelected(path, href);
        return (
          <Link key={href} href={href} asChild>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t(label)}
              aria-selected={selected}
              accessibilityState={{ selected }}
              style={StyleSheet.flatten([
                s.navItem,
                wide ? s.wideItem : s.tab,
                selected && wide && s.selected,
              ])}
            >
              <Ionicons
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                name={icon}
                size={theme.size.icon}
                color={selected ? theme.colors.accent : theme.colors.muted}
              />
              <Text
                style={[
                  s.navText,
                  !wide && s.tabText,
                  selected && s.activeText,
                ]}
              >
                {t(label)}
              </Text>
            </Pressable>
          </Link>
        );
      })}
      {wide && (
        <View style={s.settings}>
          <Action href="/settings" text="nav.settings" secondary />
        </View>
      )}
    </View>
  );
  return (
    <SafeAreaView style={s.root}>
      {wide && navigation}
      <View style={s.main}>
        {!wide && (
          <View style={s.topBar}>
            <Wordmark />
          </View>
        )}
        {!online && (
          <View accessibilityRole="alert" style={s.offline}>
            <Text style={s.navText}>{t('vehicle.offline')}</Text>
          </View>
        )}
        <ScrollView
          ref={scroll}
          testID="shell-scroll"
          contentContainerStyle={s.scroll}
          refreshControl={
            <RefreshControl
              enabled={!wide}
              refreshing={!wide && refreshing}
              onRefresh={() => {
                void refresh();
              }}
              tintColor={theme.colors.accent}
            />
          }
        >
          <View style={[s.content, wide && s.wideContent]}>
            {children}
            {!wide && <Action href="/settings" text="nav.settings" secondary />}
          </View>
        </ScrollView>
        {!wide && navigation}
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: theme.colors.background,
  },
  main: { flex: 1, minWidth: 0 },
  topBar: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceLow,
    borderBottomWidth: 1,
    borderColor: theme.colors.borderFaint,
  },
  scroll: { flexGrow: 1 },
  offline: { padding: theme.space.md, backgroundColor: theme.colors.selected },
  content: {
    width: '100%',
    maxWidth: theme.size.content,
    alignSelf: 'center',
    padding: theme.space.lg,
    gap: theme.space.xl,
  },
  wideContent: { padding: theme.space.wide },
  sidebar: {
    width: theme.size.sidebar,
    backgroundColor: theme.colors.surfaceLow,
    padding: theme.space.md,
    gap: theme.space.sm,
    borderRightWidth: 1,
    borderColor: theme.colors.borderFaint,
  },
  flowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.space.sm,
    marginBottom: theme.space.lg,
  },
  navItem: {
    minHeight: theme.size.target,
    gap: theme.space.sm,
    justifyContent: 'center',
  },
  wideItem: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    padding: theme.space.md,
    borderRadius: theme.radius.control,
  },
  selected: { backgroundColor: theme.colors.selected },
  navText: {
    flexShrink: 1,
    color: theme.colors.muted,
    fontFamily: theme.fonts.semibold,
    fontSize: theme.type.body,
  },
  activeText: { color: theme.colors.accent },
  tabs: {
    minHeight: theme.size.tabBar,
    flexDirection: 'row',
    backgroundColor: theme.colors.surfaceLow,
    borderTopWidth: 1,
    borderColor: theme.colors.borderFaint,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: theme.space.xs,
    paddingHorizontal: theme.space.xs,
    gap: theme.space.xs,
  },
  tabText: { fontSize: theme.type.label },
  settings: { marginTop: 'auto', paddingTop: theme.space.lg },
});
