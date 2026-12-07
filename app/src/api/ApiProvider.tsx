import { createContext, useContext, useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createApiEnvironment, type ApiEnvironment } from './query-client';
import {
  createSessionController,
  type SessionController,
} from '../auth/session-controller';

const ApiContext = createContext<{
  environment: ApiEnvironment;
  controller: SessionController;
} | null>(null);
export function ApiProvider({ children }: { children: ReactNode }) {
  const [value] = useState(() => {
    const environment = createApiEnvironment((context) =>
      controller.unauthorized(context),
    );
    const controller = createSessionController(environment);
    return { environment, controller };
  });
  return (
    <ApiContext.Provider value={value}>
      <QueryClientProvider client={value.environment.queryClient}>
        {children}
      </QueryClientProvider>
    </ApiContext.Provider>
  );
}
export function useApiEnvironment() {
  const value = useContext(ApiContext);
  if (!value) throw new Error('Missing API provider');
  return value;
}
export function useApi() {
  return useApiEnvironment().environment.api;
}
