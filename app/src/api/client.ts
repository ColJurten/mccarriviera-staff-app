import { z } from 'zod';
import {
  clientIdSchema,
  clientListQuerySchema,
  clientListSchema,
  clientDetailSchema,
  clientSchema,
  clientDuplicateWarningSchema,
  createClientSchema,
  editClientSchema,
  emptyAuthSchema,
  staffSessionSchema,
  signInSchema,
  enrollmentSchema,
  factorSchema,
  webSignInResponseSchema,
  enrollmentResponseSchema,
  signOutResponseSchema,
  createVehicleSchema,
  editVehicleSchema,
  vehicleIdSchema,
  vehicleListQuerySchema,
  vehicleSchema,
  vehicleListSchema,
  vehicleDetailSchema,
  errorResponseSchema,
  type ErrorCode,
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
    public readonly status?: number,
    public readonly code?: ErrorCode,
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
    schema: z.ZodType<unknown, I>,
    output: z.ZodType<O>,
    method: 'GET' | 'POST' | 'PATCH',
    signal?: AbortSignal,
    bodyless = false,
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
            ...(method !== 'GET' && !bodyless
              ? { 'Content-Type': 'application/json' }
              : {}),
          },
          ...(method !== 'GET' && !bodyless
            ? { body: JSON.stringify(input) }
            : {}),
          signal: controller.signal,
        });
      } catch {
        throw new ApiError(controller.signal.aborted ? 'cancelled' : 'network');
      }
      if (epoch !== generation || controller.signal.aborted)
        throw new ApiError('cancelled');
      if (response.status === 401) {
        // A refused credential is retryable; it does not mean a session ended.
        const context = path.startsWith('/api/auth/web/')
          ? 'authentication'
          : 'session';
        onUnauthorized(context);
        throw new ApiError('unauthorized', context);
      }
      if (response.status === 429) throw new ApiError('rate-limited');
      if (!response.ok) {
        let code: ErrorCode | undefined;
        try {
          code = errorResponseSchema.parse(await response.json()).error;
        } catch {
          /* Never retain untrusted bodies. */
        }
        if (epoch !== generation || controller.signal.aborted)
          throw new ApiError('cancelled');
        throw new ApiError('request', 'session', response.status, code);
      }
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
  function vehiclePath(id: string): `/api/vehicles/${string}` {
    if (!vehicleIdSchema.safeParse({ id }).success)
      throw new ApiError('request');
    return `/api/vehicles/${id}`;
  }
  function clientPath(id: string): `/api/clients/${string}` {
    if (!clientIdSchema.safeParse({ id }).success)
      throw new ApiError('request');
    return `/api/clients/${id}`;
  }
  return {
    listClients: (
      input: z.input<typeof clientListQuerySchema> = {},
      signal?: AbortSignal,
    ) => {
      const query = clientListQuerySchema.safeParse(input);
      if (!query.success) return Promise.reject(new ApiError('request'));
      const params = new URLSearchParams(
        Object.entries(query.data).map(([key, value]) => [key, String(value)]),
      );
      return request(
        `/api/clients?${params}`,
        {},
        emptyAuthSchema,
        clientListSchema,
        'GET',
        signal,
      );
    },
    getClient: (id: string, signal?: AbortSignal) =>
      request(
        clientPath(id),
        {},
        emptyAuthSchema,
        clientDetailSchema,
        'GET',
        signal,
      ),
    createClient: (
      input: z.input<typeof createClientSchema>,
      signal?: AbortSignal,
    ) =>
      request(
        '/api/clients',
        input,
        createClientSchema,
        z.union([clientSchema, clientDuplicateWarningSchema]),
        'POST',
        signal,
      ),
    editClient: (
      id: string,
      input: z.input<typeof editClientSchema>,
      signal?: AbortSignal,
    ) =>
      request(
        clientPath(id),
        input,
        editClientSchema,
        clientSchema,
        'PATCH',
        signal,
      ),
    listVehicles: (
      input: z.input<typeof vehicleListQuerySchema> = {},
      signal?: AbortSignal,
    ) => {
      const query = vehicleListQuerySchema.safeParse(input);
      if (!query.success) return Promise.reject(new ApiError('request'));
      const params = new URLSearchParams(
        Object.entries(query.data).map(([key, value]) => [key, String(value)]),
      );
      return request(
        `/api/vehicles?${params}`,
        {},
        emptyAuthSchema,
        vehicleListSchema,
        'GET',
        signal,
      );
    },
    getVehicle: (id: string, signal?: AbortSignal) =>
      request(
        vehiclePath(id),
        {},
        emptyAuthSchema,
        vehicleDetailSchema,
        'GET',
        signal,
      ),
    createVehicle: (
      input: z.input<typeof createVehicleSchema>,
      signal?: AbortSignal,
    ) =>
      request(
        '/api/vehicles',
        input,
        createVehicleSchema,
        vehicleSchema,
        'POST',
        signal,
      ),
    editVehicle: (
      id: string,
      input: z.input<typeof editVehicleSchema>,
      signal?: AbortSignal,
    ) =>
      request(
        vehiclePath(id),
        input,
        editVehicleSchema,
        vehicleSchema,
        'PATCH',
        signal,
      ),
    archiveVehicle: (id: string, signal?: AbortSignal) =>
      request(
        `${vehiclePath(id)}/archive`,
        {},
        emptyAuthSchema,
        vehicleSchema,
        'POST',
        signal,
        true,
      ),
    restoreVehicle: (id: string, signal?: AbortSignal) =>
      request(
        `${vehiclePath(id)}/restore`,
        {},
        emptyAuthSchema,
        vehicleSchema,
        'POST',
        signal,
        true,
      ),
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
