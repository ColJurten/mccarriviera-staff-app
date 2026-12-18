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
import type { VehicleListQuery } from '@mccarriviera/shared';
import { ApiError } from '../api/client';
import { defaultVehicleQuery } from './queries';
import { useApiEnvironment } from '../api/ApiProvider';
import { isConnected, observeFleetEvents } from '../platform/fleet-events';

const FleetContext = createContext<{
  online: boolean;
  disconnected: () => void;
  refresh: () => Promise<void>;
  refreshing: boolean;
  listQuery: VehicleListQuery;
  setListQuery: Dispatch<SetStateAction<VehicleListQuery>>;
} | null>(null);
export function VehicleProvider({ children }: { children: ReactNode }) {
  const { environment } = useApiEnvironment();
  const [listQuery, setListQuery] = useState(defaultVehicleQuery);
  const [online, setOnline] = useState(isConnected);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await environment.queryClient.invalidateQueries({
        queryKey: ['vehicles'],
      });
    } finally {
      setRefreshing(false);
    }
  }, [environment]);
  useEffect(
    () =>
      environment.queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.query.queryKey[0] !== 'vehicles')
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
    <FleetContext.Provider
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
    </FleetContext.Provider>
  );
}
export function useFleet() {
  const value = useContext(FleetContext);
  if (!value) throw new Error('Missing fleet provider');
  return value;
}
