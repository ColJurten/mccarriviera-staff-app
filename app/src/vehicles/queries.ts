import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { vehicleIdSchema, type VehicleListQuery } from '@mccarriviera/shared';
import { useApi } from '../api/ApiProvider';

export const isVehicleId = (id: string) =>
  vehicleIdSchema.safeParse({ id }).success;
export const defaultVehicleQuery: VehicleListQuery = {
  search: '',
  status: 'all',
  sort: 'default',
  direction: 'asc',
  page: 1,
  pageSize: 25,
};
export const vehicleKeys = {
  list: (query: VehicleListQuery) => ['vehicles', 'list', query] as const,
  detail: (id: string) => ['vehicles', 'detail', id] as const,
};
function useVisible() {
  const [visible, setVisible] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setVisible(true);
      return () => setVisible(false);
    }, []),
  );
  return visible;
}
export function useVehicles(query: VehicleListQuery, enabled = true) {
  const api = useApi();
  const visible = useVisible();
  return useQuery({
    queryKey: vehicleKeys.list(query),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => api.listVehicles(query, signal),
    enabled: visible && enabled,
  });
}
export function useVehicle(id: string) {
  const api = useApi();
  const visible = useVisible();
  return useQuery({
    queryKey: vehicleKeys.detail(id),
    queryFn: ({ signal }) => api.getVehicle(id, signal),
    enabled: visible && isVehicleId(id),
  });
}
