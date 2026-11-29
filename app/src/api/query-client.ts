import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError, createApiClient, type Transport } from './client';

export function createApiEnvironment(
  redirectToSignIn: () => void,
  transport?: Transport,
) {
  let redirectPending = false;
  const unauthorized = () => {
    if (redirectPending) return;
    redirectPending = true;
    try {
      // Cancellation signals are propagated by query functions; remove all in-memory data.
      void queryClient.cancelQueries();
      queryClient.clear();
      redirectToSignIn();
    } finally {
      // Collapse this turn's client/cache callbacks, then allow later 401s.
      setTimeout(() => {
        redirectPending = false;
      }, 0);
    }
  };
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.kind === 'unauthorized')
      unauthorized();
  };
  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
  const api = createApiClient(unauthorized, transport);
  return { queryClient, api };
}
