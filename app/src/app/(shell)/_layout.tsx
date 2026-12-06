import { Slot, Redirect } from 'expo-router';
import { useSession } from '../../auth/SessionProvider';
import { AppShell } from '../../components/AppShell';
export { QueryErrorBoundary as ErrorBoundary } from '../../components/QueryErrorBoundary';
export default function ShellLayout() {
  const { state } = useSession();
  if (state.status !== 'authenticated') return <Redirect href="/sign-in" />;
  return (
    <AppShell>
      <Slot />
    </AppShell>
  );
}
