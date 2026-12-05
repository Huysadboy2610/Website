import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, UserRole as PrismaUserRole } from '@prisma/client';
import { loginSchema, registerSchema, UserRole } from '@pickleslot/shared';
import * as argon2 from 'argon2';
import type { ZodIssue } from 'zod';
import { getEnvConfig } from '../../common/env.config';
import { PrismaService } from '../../common/prisma.service';

export const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL = '7d';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REFRESH_COOKIE_NAME = 'refresh_token';

const PUBLIC_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{
  select: typeof PUBLIC_USER_SELECT;
}>;

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
}

interface RefreshTokenPayload {
  sub?: string;
  type?: string;
  jti?: string;
}

function formatZodIssues(issues: ZodIssue[]): string[] {
  return issues.map((issue) => {
    const field = issue.path.length > 0 ? issue.path.join('.') : 'body';
    return `${field}: ${issue.message}`;
  });
}

function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002'
  );
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(payload: unknown): Promise<AuthSessionResult> {
    const parsed = registerSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const { password, fullName, phone, role } = parsed.data;
    // Defense-in-depth at the service layer: never allow ADMIN self-registration.
    if (role !== UserRole.CUSTOMER && role !== UserRole.OWNER) {
      throw new BadRequestException('Public registration is only allowed for CUSTOMER or OWNER');
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await argon2.hash(password);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const createdUser = await tx.user.create({
          data: {
            email,
            passwordHash,
            fullName: fullName.trim(),
            phone: phone?.trim() || null,
            role: role as unknown as PrismaUserRole,
            isActive: true,
          },
          select: PUBLIC_USER_SELECT,
        });

        const { accessToken, refreshToken } = await this.issueTokenPair(createdUser);
        await tx.refreshToken.create({
          data: {
            userId: createdUser.id,
            tokenHash: hashRefreshToken(refreshToken),
            expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
          },
        });

        return {
          accessToken,
          refreshToken,
          user: createdUser,
        };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
  }

  async login(payload: unknown): Promise<AuthSessionResult> {
    const parsed = loginSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException(formatZodIssues(parsed.error.issues));
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        ...PUBLIC_USER_SELECT,
        passwordHash: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await argon2.verify(user.passwordHash, parsed.data.password);
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const publicUser: PublicUser = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };

    const { accessToken, refreshToken } = await this.issueTokenPair(publicUser);
    await this.prisma.refreshToken.create({
      data: {
        userId: publicUser.id,
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      },
    });

    return {
      accessToken,
      refreshToken,
      user: publicUser,
    };
  }

  async refresh(rawRefreshToken?: string): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Missing refresh token');
    }

    const { jwtRefreshSecret } = this.requireJwtSecrets();

    let decoded: RefreshTokenPayload;
    try {
      decoded = await this.jwtService.verifyAsync<RefreshTokenPayload>(rawRefreshToken, {
        secret: jwtRefreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (!decoded.sub || decoded.type !== 'refresh') {
      throw new UnauthorizedException('Invalid refresh token payload');
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const now = new Date();

    const rotationResult = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.refreshToken.findUnique({
        where: { tokenHash },
        include: {
          user: {
            select: PUBLIC_USER_SELECT,
          },
        },
      });

      if (!existing) {
        return { status: 'invalid' as const };
      }

      if (existing.revokedAt !== null) {
        // Reuse of a rotated/revoked token: revoke all active sessions for defense-in-depth.
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return { status: 'revoked' as const };
      }

      if (existing.expiresAt <= now || !existing.user.isActive) {
        await tx.refreshToken.updateMany({
          where: { id: existing.id, revokedAt: null },
          data: { revokedAt: now },
        });
        return { status: 'inactive_or_expired' as const };
      }

      const revokedCurrent = await tx.refreshToken.updateMany({
        where: {
          id: existing.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { revokedAt: now },
      });

      if (revokedCurrent.count === 0) {
        await tx.refreshToken.updateMany({
          where: { userId: existing.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        return { status: 'revoked' as const };
      }

      const { accessToken, refreshToken } = await this.issueTokenPair(existing.user);
      await tx.refreshToken.create({
        data: {
          userId: existing.userId,
          tokenHash: hashRefreshToken(refreshToken),
          expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        },
      });

      return {
        status: 'ok' as const,
        accessToken,
        refreshToken,
        user: existing.user,
      };
    });

    if (rotationResult.status !== 'ok') {
      throw new UnauthorizedException('Refresh token is invalid, expired, or revoked');
    }

    return {
      accessToken: rotationResult.accessToken,
      refreshToken: rotationResult.refreshToken,
      user: rotationResult.user,
    };
  }

  async logout(rawRefreshToken?: string): Promise<{ success: true }> {
    if (rawRefreshToken) {
      await this.prisma.refreshToken.updateMany({
        where: {
          tokenHash: hashRefreshToken(rawRefreshToken),
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });
    }

    return { success: true };
  }

  async getMe(userId: string): Promise<{ user: PublicUser }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PUBLIC_USER_SELECT,
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('User account is inactive or does not exist');
    }

    return { user };
  }

  async listUsers(filters: { role?: string; search?: string }): Promise<PublicUser[]> {
    const where: Prisma.UserWhereInput = {};

    if (filters.role && filters.role.trim().length > 0) {
      const normalizedRole = filters.role.trim().toUpperCase();
      if (
        normalizedRole !== UserRole.CUSTOMER &&
        normalizedRole !== UserRole.OWNER &&
        normalizedRole !== UserRole.ADMIN
      ) {
        throw new BadRequestException('Invalid role filter');
      }
      where.role = normalizedRole as PrismaUserRole;
    }

    if (filters.search && filters.search.trim().length > 0) {
      const search = filters.search.trim();
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { fullName: { contains: search, mode: 'insensitive' } },
      ];
    }

    return this.prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: PUBLIC_USER_SELECT,
    });
  }

  async updateUserByAdmin(userId: string, body: unknown): Promise<PublicUser> {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Invalid request body');
    }

    const input = body as Record<string, unknown>;
    const hasIsActive = input.isActive !== undefined;
    const hasRole = input.role !== undefined;

    if (!hasIsActive && !hasRole) {
      throw new BadRequestException('At least one of isActive or role must be provided');
    }

    if (hasIsActive && typeof input.isActive !== 'boolean') {
      throw new BadRequestException('isActive must be a boolean');
    }

    if (hasRole && input.role !== UserRole.OWNER) {
      throw new BadRequestException('role can only be set to OWNER');
    }

    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PUBLIC_USER_SELECT,
    });

    if (!target) {
      throw new NotFoundException('User not found');
    }

    if (hasRole && target.role === PrismaUserRole.ADMIN) {
      throw new BadRequestException('Cannot change role of an ADMIN user');
    }

    const nextIsActive = hasIsActive ? (input.isActive as boolean) : undefined;
    const nextRole = hasRole ? (PrismaUserRole.OWNER as PrismaUserRole) : undefined;

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          ...(nextIsActive !== undefined ? { isActive: nextIsActive } : {}),
          ...(nextRole !== undefined ? { role: nextRole } : {}),
        },
        select: PUBLIC_USER_SELECT,
      });

      if (nextIsActive === false) {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return updated;
    });
  }

  private async issueTokenPair(
    user: Pick<PublicUser, 'id' | 'email' | 'role'>,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const { jwtAccessSecret, jwtRefreshSecret } = this.requireJwtSecrets();

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        {
          sub: user.id,
          email: user.email,
          role: user.role,
          type: 'access',
          jti: randomUUID(),
        },
        {
          secret: jwtAccessSecret,
          expiresIn: ACCESS_TOKEN_TTL,
        },
      ),
      this.jwtService.signAsync(
        {
          sub: user.id,
          type: 'refresh',
          jti: randomUUID(),
        },
        {
          secret: jwtRefreshSecret,
          expiresIn: REFRESH_TOKEN_TTL,
        },
      ),
    ]);

    return { accessToken, refreshToken };
  }

  private requireJwtSecrets(): { jwtAccessSecret: string; jwtRefreshSecret: string } {
    const { jwtAccessSecret, jwtRefreshSecret } = getEnvConfig();
    if (!jwtAccessSecret || !jwtRefreshSecret) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be configured');
    }
    return { jwtAccessSecret, jwtRefreshSecret };
  }
}
