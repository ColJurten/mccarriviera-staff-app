import { useFonts } from 'expo-font';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../auth/SessionProvider';
import { ApiProvider } from '../api/ApiProvider';
import { ErrorScreen } from '../components/ErrorScreen';
import { t } from '../i18n';
import { theme } from '../theme/tokens';

export const unstable_settings = { initialRouteName: '(shell)' };

export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return <ErrorScreen retry={retry} />;
}
export default function RootLayout() {
  const [loaded, error] = useFonts({
    CormorantGaramond600: require('../../assets/fonts/CormorantGaramond_600SemiBold.ttf'),
    Manrope400: require('../../assets/fonts/Manrope_400Regular.ttf'),
    Manrope500: require('../../assets/fonts/Manrope_500Medium.ttf'),
    Manrope600: require('../../assets/fonts/Manrope_600SemiBold.ttf'),
    Manrope700: require('../../assets/fonts/Manrope_700Bold.ttf'),
  });
  if (error) throw error;
  if (!loaded)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator
          color={theme.colors.accent}
          accessibilityLabel={t('loading.label')}
        />
      </View>
    );
  return (
    <SafeAreaProvider>
      <ApiProvider>
        <SessionProvider>
          <StatusBar style="light" />
          <SessionNavigator />
        </SessionProvider>
      </ApiProvider>
    </SafeAreaProvider>
  );
}
function SessionNavigator() {
  const { state } = useSession();
  if (state.status === 'loading')
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator
          color={theme.colors.accent}
          accessibilityLabel={t('loading.label')}
        />
      </View>
    );
  const authenticated = state.status === 'authenticated';
  return (
    <Stack
      key={state.epoch}
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
        animation: 'none',
      }}
    >
      <Stack.Protected guard={authenticated}>
        <Stack.Screen name="(shell)" />
        <Stack.Screen name="(flows)" />
      </Stack.Protected>
      <Stack.Protected guard={!authenticated}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
