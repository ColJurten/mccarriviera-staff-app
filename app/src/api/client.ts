import { z } from 'zod';
import {
  emptyAuthSchema,
  staffSessionSchema,
  signInSchema,
  enrollmentSchema,
  factorSchema,
  webSignInResponseSchema,
  enrollmentResponseSchema,
  signOutResponseSchema,
} from '@mccarriviera/shared';
import { sessionRequest } from '../platform/session';

export type ApiFailure =
  | 'unauthorized'
  | 'network'
  | 'invalid-response'
  | 'request'
  | 'rate-limited'
  | 'cancelled';
export type UnauthorizedContext = 'authentication' | 'session';
export class ApiError extends Error {
  constructor(
    public readonly kind: ApiFailure,
    public readonly unauthorizedContext: UnauthorizedContext = 'session',
  ) {
    super('API request failed');
    this.name = 'ApiError';
  }
}
export type Transport = (
  path: `/api/${string}`,
  init: RequestInit,
) => Promise<Response>;
export function createApiClient(
  onUnauthorized: (context: UnauthorizedContext) => void,
  transport: Transport = sessionRequest,
) {
  const active = new Set<AbortController>();
  let generation = 0;
  async function request<I, O>(
    path: `/api/${string}`,
    input: I,
    schema: z.ZodType<I>,
    output: z.ZodType<O>,
    method: 'GET' | 'POST',
    signal?: AbortSignal,
  ): Promise<O> {
    if (!schema.safeParse(input).success) throw new ApiError('request');
    const controller = new AbortController();
    const epoch = generation;
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    active.add(controller);
    try {
      let response: Response;
      try {
        if (controller.signal.aborted) throw new ApiError('cancelled');
        response = await transport(path, {
          method,
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            ...(method === 'POST'
              ? { 'Content-Type': 'application/json' }
              : {}),
          },
          ...(method === 'POST' ? { body: JSON.stringify(input) } : {}),
          signal: controller.signal,
        });
      } catch {
        throw new ApiError(controller.signal.aborted ? 'cancelled' : 'network');
      }
      if (epoch !== generation || controller.signal.aborted)
        throw new ApiError('cancelled');
      if (response.status === 401) {
        // Credential/factor refusals share the cleanup path, with one sign-in error.
        const context = path.startsWith('/api/auth/web/')
          ? 'authentication'
          : 'session';
        onUnauthorized(context);
        throw new ApiError('unauthorized', context);
      }
      if (response.status === 429) throw new ApiError('rate-limited');
      if (!response.ok) throw new ApiError('request');
      let value: O;
      try {
        value = output.parse(await response.json());
      } catch {
        throw new ApiError('invalid-response');
      }
      if (epoch !== generation || controller.signal.aborted)
        throw new ApiError('cancelled');
      return value;
    } finally {
      signal?.removeEventListener('abort', abort);
      active.delete(controller);
    }
  }
  return {
    cancelAll() {
      generation++;
      for (const controller of active) controller.abort();
      active.clear();
    },
    getSession: (input: Record<string, never> = {}, signal?: AbortSignal) =>
      request(
        '/api/auth/session',
        input,
        emptyAuthSchema,
        staffSessionSchema,
        'GET',
        signal,
      ),
    signIn: (input: z.infer<typeof signInSchema>, signal?: AbortSignal) =>
      request(
        '/api/auth/web/sign-in',
        input,
        signInSchema,
        webSignInResponseSchema,
        'POST',
        signal,
      ),
    enroll: (input: z.infer<typeof enrollmentSchema>, signal?: AbortSignal) =>
      request(
        '/api/auth/web/enroll',
        input,
        enrollmentSchema,
        enrollmentResponseSchema,
        'POST',
        signal,
      ),
    verify: (input: z.infer<typeof factorSchema>, signal?: AbortSignal) =>
      request(
        '/api/auth/web/verify',
        input,
        factorSchema,
        staffSessionSchema,
        'POST',
        signal,
      ),
    signOut: (signal?: AbortSignal) =>
      request(
        '/api/auth/sign-out',
        {},
        emptyAuthSchema,
        signOutResponseSchema,
        'POST',
        signal,
      ),
  };
}
export type ApiClient = ReturnType<typeof createApiClient>;
