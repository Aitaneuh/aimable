// Calls to the Aimable server (same origin). A 401 carrying X-Aimable-Auth means the session is
// gone: the app listens for the event and shows the login page.
export const AUTH_EVENT = 'aimable:auth-required';

export class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export function checkAuth(res: Response) {
  if (res.status === 401 && res.headers.get('x-aimable-auth')) {
    window.dispatchEvent(new Event(AUTH_EVENT));
    throw new HttpError('Login required', 401);
  }
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...rest,
    headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...rest.headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  checkAuth(res);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new HttpError(body?.error ?? res.statusText, res.status);
  return body as T;
}

export async function loggedIn(): Promise<boolean> {
  const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
  return res.ok;
}

export async function login(password: string): Promise<void> {
  await api('/api/auth/login', { method: 'POST', json: { password } });
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
}

export const kvGet = <T>(key: string) => api<T | null>(`/api/data/kv/${key}`);
export const kvPut = (key: string, value: unknown) => api(`/api/data/kv/${key}`, { method: 'PUT', json: value });
