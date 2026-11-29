import { expect, test, vi } from 'vitest';
import { createApiEnvironment } from '../src/api/query-client';
import { ApiError } from '../src/api/client';

test('a real-client 401 cancels in-flight queries, clears data and redirects once', async () => {
  const redirect = vi.fn();
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response('PRIVATE', { status: 401 }));
  const { queryClient, api } = createApiEnvironment(redirect, fetcher);
  queryClient.setQueryData(['synthetic-client'], { name: 'Fictif' });
  let signal: AbortSignal | undefined;
  const pending = queryClient
    .fetchQuery({
      queryKey: ['pending'],
      queryFn: (context) => {
        signal = context.signal;
        return new Promise(() => {});
      },
    })
    .catch(() => {});
  await expect(api.getSession()).rejects.toMatchObject({
    kind: 'unauthorized',
  });
  await pending;
  expect(signal?.aborted).toBe(true);
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  await expect(api.getSession()).rejects.toMatchObject({
    kind: 'unauthorized',
  });
  expect(redirect).toHaveBeenCalledTimes(1);
  queryClient.clear();
});
test.each(['query', 'mutation'])(
  '401 from the %s cache has no retry and clears both caches',
  async (kind) => {
    const redirect = vi.fn();
    const { queryClient } = createApiEnvironment(redirect);
    const fail = vi.fn().mockRejectedValue(new ApiError('unauthorized'));
    const request =
      kind === 'query'
        ? queryClient.fetchQuery({ queryKey: ['session'], queryFn: fail })
        : queryClient
            .getMutationCache()
            .build(queryClient, { mutationFn: fail })
            .execute(undefined);
    await expect(request).rejects.toBeDefined();
    expect(fail).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
    queryClient.clear();
  },
);
