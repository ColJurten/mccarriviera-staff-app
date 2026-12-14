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
test('resume checks a pending flow without activity requests, and unregisters on unmount', () => {
  const { controller, transport } = setup();
  const check = vi.fn();
  const unregister = controller.registerResume(check);
  controller.resume();
  expect(check).toHaveBeenCalledOnce();
  expect(transport).not.toHaveBeenCalled();
  unregister();
  controller.resume();
  expect(check).toHaveBeenCalledOnce();
  controller.dispose();
});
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
    signingOut: false,
  });
  controller.dispose();
});

test.each(['signIn', 'enroll', 'verify'] as const)(
  '%s refusal preserves the sign-in flow after startup has cleared protected memory',
  async (method) => {
    const { environment, controller } = setup(
      vi.fn(async () => new Response('PRIVATE', { status: 401 })),
    );
    environment.queryClient.setQueryData(['draft'], 'synthetic-sensitive');
    await environment.queryClient
      .getMutationCache()
      .build(environment.queryClient, {
        mutationFn: async () => 'synthetic-sensitive',
      })
      .execute(undefined);
    const dispose = vi.fn();
    environment.registerDisposer(dispose);
    await controller.start();
    const epoch = controller.getSnapshot().epoch;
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
      epoch,
    });
    expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(environment.queryClient.getMutationCache().getAll()).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
    controller.dispose();
  },
);

test.each(['query', 'mutation'] as const)(
  '%s authentication errors do not reset a pending sign-in flow',
  async (kind) => {
    const { environment, controller } = setup();
    controller.reset();
    const epoch = controller.getSnapshot().epoch;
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
      epoch,
    });
    controller.dispose();
  },
);

test('a session-route 401 without an accepted session has no session-ended notice', async () => {
  const { environment, controller } = setup(
    vi.fn(async () => new Response(null, { status: 401 })),
  );
  controller.reset();
  await expect(environment.api.getSession()).rejects.toMatchObject({
    kind: 'unauthorized',
  });
  expect(controller.getSnapshot()).toMatchObject({
    ended: false,
  });
  controller.dispose();
});

test('a first startup 401 is plain signed-out and clears protected memory', async () => {
  const { environment, controller } = setup(
    vi.fn(async () => new Response(null, { status: 401 })),
  );
  environment.queryClient.setQueryData(['draft'], 'synthetic');
  await controller.start();
  expect(controller.getSnapshot()).toMatchObject({
    status: 'signed-out',
    ended: false,
    session: null,
  });
  expect(environment.queryClient.getQueryCache().getAll()).toHaveLength(0);
  controller.dispose();
});

test('a retry of failed sign-out retains accepted-session context for a 401', async () => {
  const { controller, transport } = setup(
    vi.fn().mockRejectedValue(new Error('PRIVATE')),
  );
  controller.accept(session());
  await controller.signOut();
  transport.mockResolvedValue(new Response(null, { status: 401 }));
  await controller.signOut();
  expect(controller.getSnapshot()).toMatchObject({
    status: 'signed-out',
    ended: true,
    signingOut: false,
  });
  controller.dispose();
});

test.each(['query', 'mutation'] as const)(
  'a %s calling the direct client keeps the session-ended notice through both error handlers',
  async (kind) => {
    const { controller, environment } = setup(
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    controller.accept(session());
    const fail = () => environment.api.getSession();
    const work =
      kind === 'query'
        ? environment.queryClient.fetchQuery({
            queryKey: ['protected'],
            queryFn: fail,
          })
        : environment.queryClient
            .getMutationCache()
            .build(environment.queryClient, { mutationFn: fail })
            .execute(undefined);
    await expect(work).rejects.toBeDefined();
    expect(controller.getSnapshot()).toMatchObject({
      status: 'signed-out',
      ended: true,
      session: null,
    });
    controller.dispose();
  },
);
