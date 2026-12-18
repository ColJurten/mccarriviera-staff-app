import { expect, test, vi } from 'vitest';
import { createApiEnvironment } from '../src/api/query-client';
import { client } from './client-fixture';

test.each(['read', 'write'] as const)(
  'a client %s 401 disposes drafts, caches and in-flight personal replies',
  async (method) => {
    let finish!: (response: Response) => void;
    const transport = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(new Response('PRIVATE', { status: 401 }));
    const expired = vi.fn();
    const environment = createApiEnvironment(expired, transport);
    const dispose = vi.fn();
    environment.registerDisposer(dispose);
    environment.queryClient.setQueryData(['clients', 'list'], {
      search: 'PRIVATE',
      items: [client],
    });
    const late = environment.api.getClient(client.id);
    const refused =
      method === 'read'
        ? environment.api.listClients()
        : environment.api.createClient({ lastName: 'Synthétique' });
    await expect(refused).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(dispose).toHaveBeenCalledOnce();
    expect(expired).toHaveBeenCalledWith('session');
    expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(environment.queryClient.getMutationCache().getAll()).toHaveLength(0);
    finish(
      Response.json({
        ...client,
        missingDepartFields: [],
        documents: [],
        rentalHistory: [],
      }),
    );
    await expect(late).rejects.toMatchObject({ kind: 'cancelled' });
    expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
  },
);
test('sign-out cleanup aborts client mutations even when transport ignores abort', async () => {
  let finish!: (response: Response) => void;
  const environment = createApiEnvironment(
    vi.fn(),
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = environment.api.editClient(client.id, { phone: null });
  environment.clearMemory();
  finish(Response.json(client));
  await expect(pending).rejects.toMatchObject({ kind: 'cancelled' });
});
