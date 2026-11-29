import { useQueryClient } from '@tanstack/react-query';
import type { ErrorBoundaryProps } from 'expo-router';
import { ErrorScreen } from './ErrorScreen';

export function QueryErrorBoundary({ retry }: ErrorBoundaryProps) {
  const queryClient = useQueryClient();
  return (
    <ErrorScreen
      retry={() => {
        queryClient.removeQueries();
        void retry();
      }}
    />
  );
}
