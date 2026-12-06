import { afterEach, expect, test, vi } from 'vitest';
import { createApiEnvironment } from '../src/api/query-client';
import { createSessionController } from '../src/auth/session-controller';
import { ApiError } from '../src/api/client';
const session = () => ({
  staffId: '123e4567-e89b-42d3-a456-426614174000',
  displayName: 'Agent fictif',
  mode: 'web' as const,
  expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
});
function setup(transport = vi.fn(async () => Response.json(session()))) {
  const environment = createApiEnvironment(
    (context) => controller.unauthorized(context),
    transport,
  );
  const controller = createSessionController(environment);
  return { environment, controller, transport };
}
afterEach(() => vi.useRealTimers());
test('startup gates content; initial enrollment keeps business routes gated until saved confirmation', async () => {
  const { controller } = setup();
  expect(controller.getSnapshot().status).toBe('loading');
  await controller.start();
  expect(controller.getSnapshot().status).toBe('authenticated');
  controller.reset();
  controller.accept(session(), true);
  expect(controller.getSnapshot().status).toBe('backup-confirmation');
  controller.confirmBackup();
  expect(controller.getSnapshot().status).toBe('authenticated');
  controller.dispose();
});
test.each(['direct', 'query', 'mutation'] as const)(
  'any %s 401 clears both caches, disposes resources and drops the session',
  async (kind) => {
    const { environment, controller } = setup(
      vi.fn(async () => new Response('PRIVATE', { status: 401 })),
    );
    controller.accept(session());
    environment.queryClient.setQueryData(['client'], { privateName: 'Fictif' });
    await environment.queryClient
      .getMutationCache()
      .build(environment.queryClient, {
        mutationFn: async (value: string) => value,
      })
      .execute('synthetic-sensitive');
    const dispose = vi.fn();
    environment.registerDisposer(dispose);
    const work =
      kind === 'direct'
        ? environment.api.getSession()
        : kind === 'query'
          ? environment.queryClient.fetchQuery({
              queryKey: ['401'],
              queryFn: () => {
                throw new ApiError('unauthorized');
              },
            })
          : environment.queryClient
              .getMutationCache()
              .build(environment.queryClient, {
                mutationFn: async () => {
                  throw new ApiError('unauthorized');
                },
              })
              .execute(undefined);
    await expect(work).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(controller.getSnapshot()).toMatchObject({
      status: 'signed-out',
      session: null,
      ended: true,
    });
    expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(environment.queryClient.getMutationCache().getAll()).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
    controller.dispose();
  },
);
test('sign-out removes memory immediately; failed revocation is reported and retry succeeds', async () => {
  const { environment, controller, transport } = setup(
    vi.fn().mockRejectedValue(new Error('PRIVATE')),
  );
  controller.accept(session());
  environment.queryClient.setQueryData(['form'], 'synthetic draft');
  const first = controller.signOut();
  expect(controller.getSnapshot()).toMatchObject({
    status: 'signed-out',
    session: null,
    signingOut: true,
  });
  expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
  await first;
  expect(controller.getSnapshot().signOutFailed).toBe(true);
  transport.mockResolvedValue(Response.json({ success: true }));
  await controller.signOut();
  expect(controller.getSnapshot()).toMatchObject({
    signOutFailed: false,
    signingOut: false,
  });
  controller.dispose();
});
test('a stale startup response cannot restore a reset session', async () => {
  let finish!: (value: Response) => void;
  const { controller } = setup(
    vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
  );
  const pending = controller.start();
  controller.reset(true);
  finish(Response.json(session()));
  await pending;
  expect(controller.getSnapshot()).toMatchObject({
    status: 'signed-out',
    ended: true,
    session: null,
  });
  controller.dispose();
});

test('an already-ended session during sign-out shows only the ended-session notice', async () => {
  const { controller } = setup(
    vi.fn(async () => new Response(null, { status: 401 })),
  );
  controller.accept(session());
  await controller.signOut();
  expect(controller.getSnapshot()).toMatchObject({
    status: 'signed-out',
    ended: true,
    invalid: false,
    signingOut: false,
  });
  controller.dispose();
});

test.each(['signIn', 'enroll', 'verify'] as const)(
  '%s refusal clears both caches and resources with only a generic sign-in error',
  async (method) => {
    const { environment, controller } = setup(
      vi.fn(async () => new Response('PRIVATE', { status: 401 })),
    );
    controller.reset();
    environment.queryClient.setQueryData(['draft'], 'synthetic-sensitive');
    await environment.queryClient
      .getMutationCache()
      .build(environment.queryClient, {
        mutationFn: async () => 'synthetic-sensitive',
      })
      .execute(undefined);
    const dispose = vi.fn();
    environment.registerDisposer(dispose);
    const work =
      method === 'signIn'
        ? environment.api.signIn({
            email: 'fictif@example.invalid',
            password: 'synthetic-password',
          })
        : method === 'enroll'
          ? environment.api.enroll({ password: 'synthetic-password' })
          : environment.api.verify({ kind: 'totp', code: '000000' });
    await expect(work).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(controller.getSnapshot()).toMatchObject({
      status: 'signed-out',
      session: null,
      ended: false,
      invalid: true,
    });
    expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(environment.queryClient.getMutationCache().getAll()).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
    controller.dispose();
  },
);

test.each(['query', 'mutation'] as const)(
  '%s errors preserve the authentication refusal context during cache cleanup',
  async (kind) => {
    const { environment, controller } = setup();
    const fail = async () => {
      throw new ApiError('unauthorized', 'authentication');
    };
    const work =
      kind === 'query'
        ? environment.queryClient.fetchQuery({
            queryKey: ['401'],
            queryFn: fail,
          })
        : environment.queryClient
            .getMutationCache()
            .build(environment.queryClient, { mutationFn: fail })
            .execute(undefined);
    await expect(work).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(controller.getSnapshot()).toMatchObject({
      status: 'signed-out',
      ended: false,
      invalid: true,
    });
    controller.dispose();
  },
);

test('a session-route 401 on an open Sign-in card uses the session-ended notice', async () => {
  const { environment, controller } = setup(
    vi.fn(async () => new Response(null, { status: 401 })),
  );
  controller.reset();
  await expect(environment.api.getSession()).rejects.toMatchObject({
    kind: 'unauthorized',
  });
  expect(controller.getSnapshot()).toMatchObject({
    ended: true,
    invalid: false,
  });
  controller.dispose();
});
