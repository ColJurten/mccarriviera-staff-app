import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError, createApiClient, type Transport } from './client';

export function createApiEnvironment(
  redirectToSignIn: () => void,
  transport?: Transport,
) {
  let sessionEnded = false;
  const unauthorized = () => {
    if (sessionEnded) return;
    sessionEnded = true;
    // Cancellation signals are propagated by query functions; remove all in-memory data.
    void queryClient.cancelQueries();
    queryClient.clear();
    redirectToSignIn();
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
