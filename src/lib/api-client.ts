import type { ApiErrorBody } from '@shared/domain';
import { isAppOffline } from './online';

/**
 * Cliente de la API del mismo origen. Adjunta el token de sesión de Clerk
 * (Authorization: Bearer) y NUNCA envía un userId: el servidor lo deriva
 * de la sesión verificada.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type TokenGetter = () => Promise<string | null>;
let tokenGetter: TokenGetter | null = null;

export function setTokenGetter(fn: TokenGetter | null) {
  tokenGetter = fn;
}

export function isOffline(): boolean {
  return isAppOffline();
}

async function authHeaders(): Promise<Record<string, string>> {
  const token = tokenGetter ? await tokenGetter() : null;
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Tu sesión expiró. Vuelve a iniciar sesión.');
  return { Authorization: `Bearer ${token}` };
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (isOffline()) throw new ApiError(0, 'OFFLINE', 'Sin conexión. Conéctate a internet para continuar.');
  const headers: Record<string, string> = { Accept: 'application/json', ...(await authHeaders()) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'No se pudo conectar con el servidor. Intenta de nuevo.');
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    // La conexión se cortó mientras llegaba la respuesta.
    throw new ApiError(0, 'NETWORK', 'No se pudo conectar con el servidor. Intenta de nuevo.');
  }
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Error ${res.status}`, err?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
};

/** Descarga un archivo autenticado (CSV/JSON) sin exponer el token en la URL. */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  if (isOffline()) throw new ApiError(0, 'OFFLINE', 'Sin conexión.');
  const res = await fetch(`/api${path}`, { headers: await authHeaders(), cache: 'no-store' });
  if (!res.ok) throw new ApiError(res.status, 'HTTP_ERROR', 'No se pudo generar el archivo');
  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return 'Ocurrió un error inesperado.';
}
