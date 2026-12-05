import { UserRole } from '@pickleslot/shared';
import { clearAccessToken, setAccessToken } from './api-client';
import { fetchCurrentUser } from './auth-api';

describe('fetchCurrentUser', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    clearAccessToken();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('unwraps the { user } envelope from GET /api/auth/me', async () => {
    setAccessToken('valid-token');
    const expectedUser = {
      id: 'user-1',
      email: 'player1@pickleslot.vn',
      fullName: 'Lê Thảo Player',
      phone: '0901000004',
      role: UserRole.CUSTOMER,
      isActive: true,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    };

    const fetchMock = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: expectedUser }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await fetchCurrentUser();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:4000/api/auth/me');
    expect(result).toEqual(expectedUser);
  });
});
