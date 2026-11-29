import { createContext, useContext, useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { createApiEnvironment } from './query-client';

const ApiContext = createContext<
  ReturnType<typeof createApiEnvironment>['api'] | null
>(null);
export function ApiProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [environment] = useState(() =>
    createApiEnvironment(() => router.replace('/sign-in?reason=session-ended')),
  );
  return (
    <ApiContext.Provider value={environment.api}>
      <QueryClientProvider client={environment.queryClient}>
        {children}
      </QueryClientProvider>
    </ApiContext.Provider>
  );
}
export function useApi() {
  const api = useContext(ApiContext);
  if (!api) throw new Error('Missing API provider');
  return api;
}
