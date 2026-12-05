import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { UserRole } from '@pickleslot/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthUser } from '../auth/types/auth-user.type';
import { AnalyticsService } from './analytics.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('owner/analytics')
  @Roles(UserRole.OWNER, UserRole.ADMIN)
  async getOwnerAnalytics(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('venueId') venueId?: string,
  ) {
    return this.analyticsService.getOwnerAnalytics(user, {
      from,
      to,
      venueId,
    });
  }

  @Get('admin/analytics')
  @Roles(UserRole.ADMIN)
  async getAdminAnalytics(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analyticsService.getAdminAnalytics({ from, to });
  }
}
