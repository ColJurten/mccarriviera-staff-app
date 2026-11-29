import { useQuery } from '@tanstack/react-query';
import { View } from 'react-native';
import { useApi } from '../../api/ApiProvider';
import { Action, Label, styles } from '../../components/ui';
import { StubScreen } from '../../components/StubScreen';
// Catch data errors at the screen so retry preserves the shell navigator.
export { QueryErrorBoundary as ErrorBoundary } from '../../components/QueryErrorBoundary';
export default function Settings() {
  const api = useApi();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: ({ signal }) => api.getSession({}, signal),
    enabled: false,
  });
  if (session.isError) throw session.error;
  return (
    <View style={styles.stack}>
      <StubScreen title="nav.settings" />
      <Action
        text={session.isFetching ? 'session.checking' : 'session.check'}
        disabled={session.isFetching}
        onPress={() => {
          void session.refetch();
        }}
        secondary
      />
      {session.isSuccess && <Label text="session.valid" />}
      <Action href="/sign-in" text="nav.signIn" secondary />
    </View>
  );
}
