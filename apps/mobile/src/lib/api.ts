import { API_URL } from './config';
import { refreshAccess, useAuth } from './auth';

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

/** Authenticated fetch with one transparent token refresh. Throws TypeError when offline. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const go = (token: string) =>
    fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(isForm ? {} : { 'Content-Type': 'application/json' }),
        ...(init.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
    });
  let token = useAuth.getState().session?.accessToken ?? '';
  if (!token) token = (await refreshAccess()) ?? '';
  let r = await go(token);
  if (r.status === 401) {
    const t = await refreshAccess();
    if (t) r = await go(t);
  }
  return r;
}

export async function apiGet<T>(path: string): Promise<T> {
  const r = await apiFetch(path);
  const j = await r.json();
  if (!j.ok) throw new ApiError(j.error?.code ?? 'ERROR', j.error?.message ?? 'Request failed', r.status, j.error?.details);
  return j.result as T;
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const r = await apiFetch(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!j.ok) throw new ApiError(j.error?.code ?? 'ERROR', j.error?.message ?? 'Request failed', r.status, j.error?.details);
  return j.result as T;
}

export async function apiDelete<T>(path: string): Promise<T> {
  const r = await apiFetch(path, { method: 'DELETE' });
  const j = await r.json();
  if (!j.ok) throw new ApiError(j.error?.code ?? 'ERROR', j.error?.message ?? 'Request failed', r.status, j.error?.details);
  return j.result as T;
}

export async function apiUpload<T>(path: string, form: FormData): Promise<T> {
  const r = await apiFetch(path, { method: 'POST', body: form });
  const j = await r.json();
  if (!j.ok) throw new ApiError(j.error?.code ?? 'ERROR', j.error?.message ?? 'Upload failed', r.status, j.error?.details);
  return j.result as T;
}

export async function apiText(path: string): Promise<string> {
  const r = await apiFetch(path);
  if (!r.ok) throw new ApiError('ERROR', `HTTP ${r.status}`, r.status);
  return r.text();
}
