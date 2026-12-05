import {
  ApiError,
  apiFetch,
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from './api-client';

describe('apiFetch', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    clearAccessToken();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('attaches Authorization Bearer token and optional Idempotency-Key header', async () => {
    setAccessToken('token-abc');
    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await apiFetch<{ ok: boolean }>('/api/bookings', {
      method: 'POST',
      body: { courtId: 'court-1' },
      idempotencyKey: 'idem-123',
    });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:4000/api/bookings');
    expect(init.credentials).toBe('include');

    const headers = new Headers(init.headers);
    expect(headers.get('Authorization')).toBe('Bearer token-abc');
    expect(headers.get('Idempotency-Key')).toBe('idem-123');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('refreshes token once on 401 with credentials include and retries original request', async () => {
    setAccessToken('expired-token');

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: 'fresh-token',
            user: { id: 'u1', email: 'player1@pickleslot.vn', role: 'CUSTOMER' },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'u1', fullName: 'Player One' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    global.fetch = fetchMock as unknown as typeof fetch;

    const data = await apiFetch<{ id: string; fullName: string }>('/api/auth/me');

    expect(data).toEqual({ id: 'u1', fullName: 'Player One' });
    expect(getAccessToken()).toBe('fresh-token');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const [refreshUrl, refreshInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(refreshUrl).toBe('http://localhost:4000/api/auth/refresh');
    expect(refreshInit.method).toBe('POST');
    expect(refreshInit.credentials).toBe('include');

    const [, retryInit] = fetchMock.mock.calls[2] as [string, RequestInit];
    const retryHeaders = new Headers(retryInit.headers);
    expect(retryHeaders.get('Authorization')).toBe('Bearer fresh-token');
  });

  it('deduplicates concurrent 401 refresh calls into a single-flight refresh', async () => {
    setAccessToken('expired-token');

    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/refresh')) {
        return new Response(JSON.stringify({ accessToken: 'single-flight-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const authHeader = new Headers(init?.headers).get('Authorization');
      if (authHeader === 'Bearer expired-token') {
        return new Response(JSON.stringify({ statusCode: 401, message: 'Expired' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ ok: url }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    global.fetch = fetchMock as unknown as typeof fetch;

    const [first, second] = await Promise.all([
      apiFetch<{ ok: string }>('/api/bookings/me'),
      apiFetch<{ ok: string }>('/api/auth/me'),
    ]);

    expect(first.ok).toContain('/api/bookings/me');
    expect(second.ok).toContain('/api/auth/me');

    const refreshCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).endsWith('/api/auth/refresh'),
    );
    expect(refreshCalls).toHaveLength(1);
    expect(getAccessToken()).toBe('single-flight-token');
  });

  it('does not loop infinitely if retried request also returns 401, clears token, and throws ApiError', async () => {
    setAccessToken('stale-token');

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ statusCode: 401, message: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ accessToken: 'still-rejected-token' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ statusCode: 401, message: 'Still unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(apiFetch('/api/protected')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Still unauthorized',
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getAccessToken()).toBeNull();
  });

  it('preserves structured error code such as SLOT_ALREADY_TAKEN or PROMOTION_EXHAUSTED on 409', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            statusCode: 409,
            error: 'Conflict',
            code: 'SLOT_ALREADY_TAKEN',
            message: 'Khung giờ đã được người khác giữ',
            details: { courtId: 'c1' },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            statusCode: 409,
            error: 'Conflict',
            code: 'PROMOTION_EXHAUSTED',
            message: 'Mã khuyến mãi đã hết lượt sử dụng',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    global.fetch = fetchMock as unknown as typeof fetch;

    let firstError: unknown;
    try {
      await apiFetch('/api/bookings', { method: 'POST', body: {} });
    } catch (error) {
      firstError = error;
    }

    expect(firstError).toBeInstanceOf(ApiError);
    expect(firstError).toMatchObject({
      status: 409,
      code: 'SLOT_ALREADY_TAKEN',
      message: 'Khung giờ đã được người khác giữ',
      details: { courtId: 'c1' },
    });

    let secondError: unknown;
    try {
      await apiFetch('/api/bookings', { method: 'POST', body: {} });
    } catch (error) {
      secondError = error;
    }

    expect(secondError).toBeInstanceOf(ApiError);
    expect(secondError).toMatchObject({
      status: 409,
      code: 'PROMOTION_EXHAUSTED',
      message: 'Mã khuyến mãi đã hết lượt sử dụng',
    });
  });
});
