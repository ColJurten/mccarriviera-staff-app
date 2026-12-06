import { expect, test, vi } from 'vitest';
import { createApiEnvironment } from '../src/api/query-client';
import { ApiError } from '../src/api/client';

test('concurrent client 401s share a redirect; a later 401 clears memory and redirects again', async () => {
  vi.useFakeTimers();
  try {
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
    const responses = await Promise.allSettled([
      api.getSession(),
      api.getSession(),
    ]);
    expect(responses).toEqual([
      expect.objectContaining({
        status: 'rejected',
        reason: expect.objectContaining({ kind: 'unauthorized' }),
      }),
      expect.objectContaining({
        status: 'rejected',
        reason: expect.objectContaining({ kind: 'cancelled' }),
      }),
    ]);
    await pending;
    expect(signal?.aborted).toBe(true);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(redirect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    queryClient.setQueryData(['later-client'], { name: 'Encore fictif' });
    await expect(api.getSession()).rejects.toMatchObject({
      kind: 'unauthorized',
    });
    expect(redirect).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    queryClient.clear();
  } finally {
    vi.useRealTimers();
  }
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

test.each(['direct', 'query', 'mutation'] as const)(
  '%s authentication refusals keep the pending flow and allow a deliberate retry',
  async (kind) => {
    const redirect = vi.fn();
    const transport = vi.fn(async () => new Response(null, { status: 401 }));
    const { api, queryClient, registerDisposer } = createApiEnvironment(
      redirect,
      transport,
    );
    const dispose = vi.fn();
    registerDisposer(dispose);
    const fail = async () => {
      throw new ApiError('unauthorized', 'authentication');
    };
    const work =
      kind === 'direct'
        ? api.verify({ kind: 'totp', code: '000000' })
        : kind === 'query'
          ? queryClient.fetchQuery({
              queryKey: ['factor-refusal'],
              queryFn: fail,
            })
          : queryClient
              .getMutationCache()
              .build(queryClient, { mutationFn: fail })
              .execute(undefined);
    await expect(work).rejects.toMatchObject({
      kind: 'unauthorized',
      unauthorizedContext: 'authentication',
    });
    expect(redirect).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
    // Auth forms use direct calls, so their arguments/results never enter these caches.
    if (kind === 'direct') {
      expect(transport).toHaveBeenCalledOnce();
      expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
      expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
      await expect(
        api.verify({ kind: 'totp', code: '123456' }),
      ).rejects.toMatchObject({ kind: 'unauthorized' });
      expect(transport).toHaveBeenCalledTimes(2);
    }
    queryClient.clear();
  },
);
