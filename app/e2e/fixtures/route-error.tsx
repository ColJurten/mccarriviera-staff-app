// Imported by a route wrapper only in the harness's temporary build context.
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../../src/api/ApiProvider';
import { Label } from '../../src/components/ui';
// Catch at the screen, as the original Settings query did, to preserve its navigator.
export { QueryErrorBoundary as ErrorBoundary } from '../../src/components/QueryErrorBoundary';

export default function RouteErrorFixture() {
  const api = useApi();
  const { data } = useQuery({
    queryKey: ['e2e-route-error'],
    queryFn: ({ signal }) => api.getSession({}, signal),
    throwOnError: true,
  });
  return <Label text={data ? 'session.valid' : 'loading.label'} />;
}
