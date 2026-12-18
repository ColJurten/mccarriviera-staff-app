import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { clientIdSchema, type ClientListQuery } from '@mccarriviera/shared';
import { useApi } from '../api/ApiProvider';

export const isClientId = (id: string) =>
  clientIdSchema.safeParse({ id }).success;
export const defaultClientQuery: ClientListQuery = {
  search: '',
  page: 1,
  pageSize: 25,
};
export const clientKeys = {
  list: (query: ClientListQuery) => ['clients', 'list', query] as const,
  detail: (id: string) => ['clients', 'detail', id] as const,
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
export function useClients(query: ClientListQuery, enabled = true) {
  const api = useApi();
  const visible = useVisible();
  return useQuery({
    queryKey: clientKeys.list(query),
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => api.listClients(query, signal),
    enabled: visible && enabled,
  });
}
export function useClient(id: string) {
  const api = useApi();
  const visible = useVisible();
  return useQuery({
    queryKey: clientKeys.detail(id),
    queryFn: ({ signal }) => api.getClient(id, signal),
    enabled: visible && isClientId(id),
  });
}
