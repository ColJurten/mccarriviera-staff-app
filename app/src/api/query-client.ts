import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import {
  ApiError,
  createApiClient,
  type Transport,
  type UnauthorizedContext,
} from './client';

export function createApiEnvironment(
  onUnauthorized: (context: UnauthorizedContext) => void,
  transport?: Transport,
) {
  const disposers = new Set<() => void>();
  const clearMemory = () => {
    api.cancelAll();
    void queryClient.cancelQueries();
    queryClient.clear();
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
        /* Continue clearing the remaining resources. */
      }
    }
    disposers.clear();
  };
  let redirectPending = false;
  const unauthorized = (context: UnauthorizedContext = 'session') => {
    if (context === 'authentication') return;
    if (redirectPending) return;
    redirectPending = true;
    clearMemory();
    onUnauthorized(context);
    queueMicrotask(() => {
      redirectPending = false;
    });
  };
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.kind === 'unauthorized')
      unauthorized(error.unauthorizedContext);
  };
  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: { retry: false },
    },
  });
  const api = createApiClient(unauthorized, transport);
  return {
    queryClient,
    api,
    clearMemory,
    registerDisposer(dispose: () => void) {
      disposers.add(dispose);
      return () => {
        disposers.delete(dispose);
      };
    },
  };
}
export type ApiEnvironment = ReturnType<typeof createApiEnvironment>;
