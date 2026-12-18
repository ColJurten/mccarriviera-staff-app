import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { ClientListQuery } from '@mccarriviera/shared';
import { ApiError } from '../api/client';
import { defaultClientQuery } from './queries';
import { useApiEnvironment } from '../api/ApiProvider';
import { isConnected, observeFleetEvents } from '../platform/fleet-events';

const ClientsContext = createContext<{
  online: boolean;
  disconnected: () => void;
  refresh: () => Promise<void>;
  refreshing: boolean;
  listQuery: ClientListQuery;
  setListQuery: Dispatch<SetStateAction<ClientListQuery>>;
} | null>(null);
export function ClientProvider({ children }: { children: ReactNode }) {
  const { environment } = useApiEnvironment();
  const [listQuery, setListQuery] = useState(defaultClientQuery);
  const [online, setOnline] = useState(isConnected);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await environment.queryClient.invalidateQueries({
        queryKey: ['clients'],
      });
    } finally {
      setRefreshing(false);
    }
  }, [environment]);
  useEffect(
    () => environment.registerDisposer(() => setListQuery(defaultClientQuery)),
    [environment],
  );
  useEffect(
    () =>
      environment.queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.query.queryKey[0] !== 'clients')
          return;
        if (
          event.query.state.error instanceof ApiError &&
          event.query.state.error.kind === 'network'
        )
          setOnline(false);
        if (
          event.query.state.status === 'success' &&
          event.query.state.fetchStatus === 'idle'
        )
          setOnline(isConnected());
      }),
    [environment],
  );
  useEffect(
    () =>
      observeFleetEvents(setOnline, () => {
        void refresh();
      }),
    [refresh],
  );
  return (
    <ClientsContext.Provider
      value={{
        online,
        disconnected: () => setOnline(false),
        refresh,
        refreshing,
        listQuery,
        setListQuery,
      }}
    >
      {children}
    </ClientsContext.Provider>
  );
}
export function useClients() {
  const value = useContext(ClientsContext);
  if (!value) throw new Error('Missing client provider');
  return value;
}
