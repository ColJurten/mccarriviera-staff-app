// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ClientProvider, useClients } from '../src/clients/ClientProvider';
import { useClients as useClientList } from '../src/clients/queries';
import {
  createApiEnvironment,
  type ApiEnvironment,
} from '../src/api/query-client';
let environment: ApiEnvironment;
vi.mock('../src/api/ApiProvider', () => ({
  useApiEnvironment: () => ({ environment }),
  useApi: () => environment.api,
}));
vi.mock('expo-router', () => ({
  useFocusEffect: (callback: () => () => void) =>
    useEffect(callback, [callback]),
}));
let state: ReturnType<typeof useClients>;
const transport = vi.fn();
function Probe() {
  state = useClients();
  const query = useClientList(state.listQuery);
  return <span>{query.data?.total}</span>;
}
let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  transport.mockReset();
  transport.mockImplementation(async () =>
    Response.json({ items: [], total: 0, page: 1, pageSize: 25 }),
  );
  environment = createApiEnvironment(vi.fn(), transport);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <QueryClientProvider client={environment.queryClient}>
        <ClientProvider>
          <Probe />
        </ClientProvider>
      </QueryClientProvider>,
    );
  });
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
    environment.clearMemory();
  });
  container.remove();
  vi.unstubAllGlobals();
});
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}
test('manual, foreground and reconnect refresh client queries, preserving in-memory search', async () => {
  await settle();
  await act(async () =>
    state.setListQuery((current) => ({ ...current, search: 'Étoile' })),
  );
  await settle();
  expect(transport).toHaveBeenLastCalledWith(
    expect.stringContaining('search=%C3%89toile'),
    expect.anything(),
  );
  let calls = transport.mock.calls.length;
  await act(async () => state.refresh());
  expect(transport.mock.calls.length).toBeGreaterThan(calls);
  calls = transport.mock.calls.length;
  await act(async () => window.dispatchEvent(new Event('focus')));
  await settle();
  expect(transport.mock.calls.length).toBeGreaterThan(calls);
  calls = transport.mock.calls.length;
  await act(async () => window.dispatchEvent(new Event('offline')));
  await act(async () => window.dispatchEvent(new Event('online')));
  await settle();
  expect(transport.mock.calls.length).toBeGreaterThan(calls);
  expect(state.listQuery.search).toBe('Étoile');
});
test('request-level network failure disables actions and successful manual retry reconnects', async () => {
  await settle();
  transport.mockRejectedValueOnce(new Error('PRIVATE'));
  await act(async () => state.refresh());
  await settle();
  expect(state.online).toBe(false);
  await act(async () => state.refresh());
  await settle();
  expect(state.online).toBe(true);
  expect(state.refreshing).toBe(false);
});
test('session disposal resets stored client search and drops its cached rows', async () => {
  await act(async () =>
    state.setListQuery((current) => ({
      ...current,
      search: 'Étoile',
      page: 2,
    })),
  );
  await settle();
  // Production also unmounts this tree; keep the probe mounted to observe the reset.
  await act(async () => environment.clearMemory());
  expect(state.listQuery.search).toBe('');
  expect(state.listQuery.page).toBe(1);
  expect(
    environment.queryClient
      .getQueriesData({ queryKey: ['clients'] })
      .some(([key]) => JSON.stringify(key).includes('Étoile')),
  ).toBe(false);
  expect(environment.queryClient.getMutationCache().getAll()).toHaveLength(0);
});
