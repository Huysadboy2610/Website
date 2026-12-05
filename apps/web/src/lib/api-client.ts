const DEFAULT_API_URL = 'http://localhost:4000';

let inMemoryAccessToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export interface ApiErrorOptions {
  status: number;
  message: string;
  code?: string;
  details?: unknown;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor({ status, message, code, details }: ApiErrorOptions) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token && token.length > 0 ? token : null;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}

export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim() || DEFAULT_API_URL;
  return raw.replace(/\/+$/, '').replace(/\/api$/, '');
}

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const baseUrl = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (normalizedPath === '/api' || normalizedPath.startsWith('/api/')) {
    return `${baseUrl}${normalizedPath}`;
  }
  return `${baseUrl}/api${normalizedPath}`;
}

async function parseResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }
  const text = await response.text();
  if (!text) {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function buildApiError(status: number, body: unknown): ApiError {
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>;
    const rawMessage = record.message;
    const message = Array.isArray(rawMessage)
      ? rawMessage.map(String).join(', ')
      : typeof rawMessage === 'string' && rawMessage.length > 0
        ? rawMessage
        : typeof record.error === 'string' && record.error.length > 0
          ? record.error
          : `Request failed with status ${status}`;
    const code = typeof record.code === 'string' ? record.code : undefined;
    const details =
      record.details !== undefined
        ? record.details
        : Array.isArray(rawMessage)
          ? rawMessage
          : undefined;

    return new ApiError({ status, message, code, details });
  }

  return new ApiError({
    status,
    message:
      typeof body === 'string' && body.length > 0
        ? body
        : `Request failed with status ${status}`,
  });
}

function isAuthBypassPath(path: string): boolean {
  const normalized = path.toLowerCase();
  return (
    normalized.includes('/auth/login') ||
    normalized.includes('/auth/register') ||
    normalized.includes('/auth/refresh') ||
    normalized.includes('/auth/logout')
  );
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(resolveApiUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        clearAccessToken();
        return null;
      }

      const data = (await parseResponseBody(response)) as
        | { accessToken?: unknown }
        | undefined;
      if (typeof data?.accessToken === 'string' && data.accessToken.length > 0) {
        setAccessToken(data.accessToken);
        return data.accessToken;
      }

      clearAccessToken();
      return null;
    } catch {
      clearAccessToken();
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  idempotencyKey?: string;
  skipAuthRefresh?: boolean;
}

async function performFetch<T>(
  path: string,
  options: ApiFetchOptions,
  isRetry: boolean,
): Promise<T> {
  const {
    body,
    idempotencyKey,
    skipAuthRefresh = false,
    headers: initHeaders,
    credentials,
    ...restInit
  } = options;

  const headers = new Headers(initHeaders);

  if (inMemoryAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }

  let preparedBody: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    if (
      typeof body === 'string' ||
      body instanceof FormData ||
      body instanceof Blob ||
      body instanceof URLSearchParams ||
      body instanceof ArrayBuffer
    ) {
      preparedBody = body;
    } else {
      preparedBody = JSON.stringify(body);
      if (!headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
    }
  }

  const response = await fetch(resolveApiUrl(path), {
    ...restInit,
    headers,
    body: preparedBody,
    credentials: credentials ?? 'include',
  });

  const parsedBody = await parseResponseBody(response);

  if (response.status === 401) {
    const canAttemptRefresh =
      !isRetry && !skipAuthRefresh && !isAuthBypassPath(path);

    if (canAttemptRefresh) {
      const nextToken = await refreshAccessToken();
      if (nextToken) {
        return performFetch<T>(path, options, true);
      }
    }

    clearAccessToken();
    throw buildApiError(response.status, parsedBody);
  }

  if (!response.ok) {
    throw buildApiError(response.status, parsedBody);
  }

  return parsedBody as T;
}

export function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<T> {
  return performFetch<T>(path, options, false);
}
