import { Slot, Redirect } from 'expo-router';
import { useSession } from '../../auth/SessionProvider';
export { ErrorBoundary } from '../_layout';
export default function FlowsLayout() {
  const { state } = useSession();
  if (state.status !== 'authenticated') return <Redirect href="/sign-in" />;
  return <Slot />;
}
