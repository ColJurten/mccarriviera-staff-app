import { Slot } from 'expo-router';
import { AppShell } from '../../components/AppShell';
export { QueryErrorBoundary as ErrorBoundary } from '../../components/QueryErrorBoundary';
export default function ShellLayout() {
  return (
    <AppShell>
      <Slot />
    </AppShell>
  );
}
