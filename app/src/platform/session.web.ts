// HttpOnly cookie remains entirely browser-managed. No token is read or stored.
export function sessionRequest(
  path: `/api/${string}`,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(path, { ...init, credentials: 'include', cache: 'no-store' });
}
