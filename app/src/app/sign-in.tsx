import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StubScreen } from '../components/StubScreen';
import { Label, Wordmark } from '../components/ui';
import { theme } from '../theme/tokens';
export default function SignIn() {
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  return (
    <SafeAreaView style={s.root}>
      <View style={s.content}>
        <Wordmark />
        {reason === 'session-ended' && <Label text="session.ended" />}
        <StubScreen title="nav.signIn" description="signIn.description" />
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
  },
  content: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: theme.layout.breakpoint,
    padding: theme.space.lg,
    gap: theme.space.lg,
  },
});
