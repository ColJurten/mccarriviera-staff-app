import { Slot, Redirect } from 'expo-router';
import { useSession } from '../../auth/SessionProvider';
import { VehicleProvider } from '../../vehicles/VehicleProvider';
import { ClientProvider } from '../../clients/ClientProvider';
import { AppShell } from '../../components/AppShell';
export { QueryErrorBoundary as ErrorBoundary } from '../../components/QueryErrorBoundary';
export default function ShellLayout() {
  const { state } = useSession();
  if (state.status !== 'authenticated') return <Redirect href="/sign-in" />;
  return (
    <VehicleProvider>
      <ClientProvider>
        <AppShell>
          <Slot />
        </AppShell>
      </ClientProvider>
    </VehicleProvider>
  );
}
