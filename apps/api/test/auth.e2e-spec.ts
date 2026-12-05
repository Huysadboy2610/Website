import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole } from '@prisma/client';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadRootEnvIfNeeded } from '../src/common/env.config';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';

loadRootEnvIfNeeded();

function extractRefreshCookie(setCookieHeader: string[] | string | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const refreshCookie = cookies.find((cookie) => cookie.startsWith('refresh_token='));
  if (!refreshCookie) {
    throw new Error(`Expected refresh_token Set-Cookie header, got: ${JSON.stringify(cookies)}`);
  }
  return refreshCookie;
}

function toCookiePair(setCookieValue: string): string {
  return setCookieValue.split(';')[0];
}

describe('AuthModule & AdminUsers (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const createdEmails: string[] = [];
  const runId = Date.now();
  const testStartedAt = new Date();
  const password = 'Password123!';

  const trackEmail = (email: string): string => {
    createdEmails.push(email);
    return email;
  };

  beforeAll(async () => {
    await prisma.$connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(helmet());
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await prisma.refreshToken.deleteMany({
      where: {
        user: {
          email: {
            in: ['player1@pickleslot.vn', 'owner1@pickleslot.vn', 'admin@pickleslot.vn'],
          },
        },
        createdAt: { gte: testStartedAt },
      },
    });
    await prisma.$disconnect();
    await app.close();
  });

  describe('POST /api/auth/register', () => {
    it('registers a CUSTOMER, returns accessToken + user without passwordHash, and sets HttpOnly refresh_token cookie', async () => {
      const email = trackEmail(`auth-e2e-cust-${runId}@example.com`);

      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email,
          password,
          fullName: 'Test Customer',
          phone: '0909111222',
          role: 'CUSTOMER',
        })
        .expect(201);

      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.accessToken.length).toBeGreaterThan(20);
      expect(res.body.user).toMatchObject({
        email,
        fullName: 'Test Customer',
        phone: '0909111222',
        role: UserRole.CUSTOMER,
        isActive: true,
      });
      expect(res.body.user.passwordHash).toBeUndefined();

      const setCookie = extractRefreshCookie(res.headers['set-cookie']);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Path=/api/auth');
      expect(setCookie.toLowerCase()).toContain('samesite=lax');
    });

    it('registers an OWNER and returns 409 on duplicate email', async () => {
      const email = trackEmail(`auth-e2e-owner-${runId}@example.com`);

      const res = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email,
          password,
          fullName: 'Test Owner',
          role: 'OWNER',
        })
        .expect(201);

      expect(res.body.user.role).toBe(UserRole.OWNER);
      expect(res.body.user.passwordHash).toBeUndefined();
      extractRefreshCookie(res.headers['set-cookie']);

      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email,
          password,
          fullName: 'Duplicate Owner',
          role: 'OWNER',
        })
        .expect(409);
    });

    it('[Review Focus #5] rejects public registration with role=ADMIN with 400 and creates zero admin rows', async () => {
      const adminAttemptEmail = trackEmail(`auth-e2e-admin-attempt-${runId}@example.com`);
      const adminCountBefore = await prisma.user.count({
        where: { role: UserRole.ADMIN },
      });

      await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email: adminAttemptEmail,
          password,
          fullName: 'Malicious Admin',
          role: 'ADMIN',
        })
        .expect(400);

      const created = await prisma.user.findUnique({
        where: { email: adminAttemptEmail },
      });
      const adminCountAfter = await prisma.user.count({
        where: { role: UserRole.ADMIN },
      });

      expect(created).toBeNull();
      expect(adminCountAfter).toBe(adminCountBefore);
    });
  });

  describe('POST /api/auth/login & GET /api/auth/me', () => {
    it('logs in a valid user, rejects wrong password with 401, and returns profile on /api/auth/me', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: 'player1@pickleslot.vn',
          password,
        })
        .expect(200);

      expect(typeof loginRes.body.accessToken).toBe('string');
      expect(loginRes.body.user).toMatchObject({
        email: 'player1@pickleslot.vn',
        role: UserRole.CUSTOMER,
        isActive: true,
      });
      expect(loginRes.body.user.passwordHash).toBeUndefined();
      const refreshCookie = extractRefreshCookie(loginRes.headers['set-cookie']);

      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({
          email: 'player1@pickleslot.vn',
          password: 'WrongPassword999!',
        })
        .expect(401);

      const meRes = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(200);

      expect(meRes.body.user).toMatchObject({
        email: 'player1@pickleslot.vn',
        role: UserRole.CUSTOMER,
      });
      expect(meRes.body.user.passwordHash).toBeUndefined();

      await request(app.getHttpServer()).get('/api/auth/me').expect(401);

      // Clean up the refresh session we just created on player1
      await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', toCookiePair(refreshCookie))
        .expect(200);
    });
  });

  describe('POST /api/auth/refresh & POST /api/auth/logout', () => {
    it('rotates refresh token cookie + access token and rejects reuse of old refresh cookie with 401', async () => {
      const email = trackEmail(`auth-e2e-rotate-${runId}@example.com`);

      const registerRes = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email,
          password,
          fullName: 'Rotate User',
          role: 'CUSTOMER',
        })
        .expect(201);

      const cookie1 = toCookiePair(extractRefreshCookie(registerRes.headers['set-cookie']));

      const refresh1 = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookie1)
        .expect(200);

      expect(typeof refresh1.body.accessToken).toBe('string');
      expect(refresh1.body.user.email).toBe(email);
      const cookie2 = toCookiePair(extractRefreshCookie(refresh1.headers['set-cookie']));
      expect(cookie2).not.toBe(cookie1);

      // New rotated cookie works
      const refresh2 = await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookie2)
        .expect(200);
      const cookie3 = toCookiePair(extractRefreshCookie(refresh2.headers['set-cookie']));
      expect(cookie3).not.toBe(cookie2);

      // Reusing previously rotated cookie1 returns 401 and revokes active session
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookie1)
        .expect(401);

      // Defense-in-depth: cookie3 is also revoked after replay detection
      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookie3)
        .expect(401);
    });

    it('logs out, revokes refresh token, clears cookie, and blocks subsequent refresh', async () => {
      const email = trackEmail(`auth-e2e-logout-${runId}@example.com`);

      const registerRes = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email,
          password,
          fullName: 'Logout User',
          role: 'CUSTOMER',
        })
        .expect(201);

      const cookie = toCookiePair(extractRefreshCookie(registerRes.headers['set-cookie']));

      const logoutRes = await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', cookie)
        .expect(200);

      expect(logoutRes.body).toEqual({ success: true });
      const clearedCookie = extractRefreshCookie(logoutRes.headers['set-cookie']);
      expect(clearedCookie).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);

      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', cookie)
        .expect(401);
    });
  });

  describe('RBAC & /api/admin/users', () => {
    it('enforces ADMIN role on GET /api/admin/users (403 for CUSTOMER/OWNER, 200 for ADMIN)', async () => {
      const customerLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'player1@pickleslot.vn', password })
        .expect(200);
      const ownerLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'owner1@pickleslot.vn', password })
        .expect(200);
      const adminLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'admin@pickleslot.vn', password })
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${customerLogin.body.accessToken}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`)
        .expect(403);

      const adminRes = await request(app.getHttpServer())
        .get('/api/admin/users?role=OWNER&search=owner1')
        .set('Authorization', `Bearer ${adminLogin.body.accessToken}`)
        .expect(200);

      expect(Array.isArray(adminRes.body)).toBe(true);
      expect(adminRes.body.length).toBeGreaterThanOrEqual(1);
      expect(adminRes.body[0].email).toBe('owner1@pickleslot.vn');
      expect(adminRes.body[0].passwordHash).toBeUndefined();

      for (const res of [customerLogin, ownerLogin, adminLogin]) {
        const cookie = toCookiePair(extractRefreshCookie(res.headers['set-cookie']));
        await request(app.getHttpServer())
          .post('/api/auth/logout')
          .set('Cookie', cookie)
          .expect(200);
      }
    });

    it('promotes CUSTOMER -> OWNER, rejects ADMIN promotion/demotion with 400, and deactivation blocks me/login/refresh', async () => {
      const targetEmail = trackEmail(`auth-e2e-managed-${runId}@example.com`);
      const targetReg = await request(app.getHttpServer())
        .post('/api/auth/register')
        .send({
          email: targetEmail,
          password,
          fullName: 'Managed Customer',
          role: 'CUSTOMER',
        })
        .expect(201);

      const targetId = targetReg.body.user.id as string;
      const targetAccessToken = targetReg.body.accessToken as string;
      const targetCookie = toCookiePair(extractRefreshCookie(targetReg.headers['set-cookie']));

      const adminLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'admin@pickleslot.vn', password })
        .expect(200);
      const adminToken = adminLogin.body.accessToken as string;
      const adminId = adminLogin.body.user.id as string;
      const adminCookie = toCookiePair(extractRefreshCookie(adminLogin.headers['set-cookie']));

      // Reject setting role=ADMIN
      await request(app.getHttpServer())
        .patch(`/api/admin/users/${targetId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'ADMIN' })
        .expect(400);

      // Reject demoting an ADMIN
      await request(app.getHttpServer())
        .patch(`/api/admin/users/${adminId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'OWNER' })
        .expect(400);

      // Promote CUSTOMER -> OWNER
      const promoteRes = await request(app.getHttpServer())
        .patch(`/api/admin/users/${targetId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'OWNER' })
        .expect(200);

      expect(promoteRes.body.role).toBe(UserRole.OWNER);
      expect(promoteRes.body.passwordHash).toBeUndefined();

      // Deactivate user -> immediately blocks /me, /login, /refresh
      const deactivateRes = await request(app.getHttpServer())
        .patch(`/api/admin/users/${targetId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);

      expect(deactivateRes.body.isActive).toBe(false);

      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${targetAccessToken}`)
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: targetEmail, password })
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/auth/refresh')
        .set('Cookie', targetCookie)
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/auth/logout')
        .set('Cookie', adminCookie)
        .expect(200);
    });
  });
});
