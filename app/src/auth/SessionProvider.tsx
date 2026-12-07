import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { View } from 'react-native';
import { useApiEnvironment } from '../api/ApiProvider';
import { observeActivity } from '../platform/activity';
import { Label, styles } from '../components/ui';
import type { SessionController, SessionState } from './session-controller';

const SessionContext = createContext<{
  state: SessionState;
  controller: SessionController;
} | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const { controller } = useApiEnvironment();
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  useEffect(() => {
    void controller.start();
    const stop = observeActivity(controller.activity, controller.resume);
    return () => {
      stop();
      controller.dispose();
    };
  }, [controller]);
  return (
    <SessionContext.Provider value={{ state, controller }}>
      {state.warning && (
        <View style={styles.panel} accessibilityRole="alert">
          <Label text="session.warning" />
        </View>
      )}
      {children}
    </SessionContext.Provider>
  );
}
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Missing session provider');
  return session;
}
