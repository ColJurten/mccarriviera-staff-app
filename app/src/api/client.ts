import {
  emptyAuthSchema,
  staffSessionSchema,
  type StaffSession,
} from '@mccarriviera/shared';
import { sessionRequest } from '../platform/session';

export type ApiFailure =
  'unauthorized' | 'network' | 'invalid-response' | 'request';
export class ApiError extends Error {
  constructor(public readonly kind: ApiFailure) {
    super('API request failed');
    this.name = 'ApiError';
  }
}
export type Transport = (
  path: `/api/${string}`,
  init: RequestInit,
) => Promise<Response>;
export function createApiClient(
  onUnauthorized: () => void,
  transport: Transport = sessionRequest,
) {
  return {
    async getSession(
      input: Record<string, never> = {},
      signal?: AbortSignal,
    ): Promise<StaffSession> {
      if (!emptyAuthSchema.safeParse(input).success)
        throw new ApiError('request');
      let response: Response;
      try {
        response = await transport('/api/auth/session', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          ...(signal ? { signal } : {}),
        });
      } catch {
        throw new ApiError('network');
      }
      if (response.status === 401) {
        onUnauthorized();
        throw new ApiError('unauthorized');
      }
      if (!response.ok) throw new ApiError('request');
      try {
        return staffSessionSchema.parse(await response.json());
      } catch {
        throw new ApiError('invalid-response');
      }
    },
  };
}
