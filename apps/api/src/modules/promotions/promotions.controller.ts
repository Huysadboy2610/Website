import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@pickleslot/shared';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthUser } from '../auth/types/auth-user.type';
import { PromotionsService } from './promotions.service';

@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(private readonly jwtAuthGuard: JwtAuthGuard) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.headers.authorization?.trim()) {
      return true;
    }
    return this.jwtAuthGuard.canActivate(context);
  }
}

@Controller('promotions')
export class PublicPromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get('active')
  async listActive(@Query('venueId') venueId?: string) {
    return this.promotionsService.listActiveAutoCampaigns(venueId);
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalJwtAuthGuard)
  async preview(@Body() body: unknown, @CurrentUser() user?: AuthUser) {
    return this.promotionsService.previewPromotion(body, user);
  }
}

@Controller('admin/promotions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminPromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get()
  async listAdminPromotions(
    @Query('venueId') venueId?: string,
    @Query('type') type?: string,
  ) {
    return this.promotionsService.listAdminPromotions({ venueId, type });
  }

  @Post()
  async createAdminPromotion(
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.promotionsService.createAdminPromotion(user, body);
  }

  @Patch(':id')
  async updateAdminPromotion(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    return this.promotionsService.updateAdminPromotion(id, body);
  }
}

@Controller('owner/promotions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
export class OwnerPromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get()
  async listOwnerPromotions(
    @CurrentUser() user: AuthUser,
    @Query('venueId') venueId?: string,
  ) {
    return this.promotionsService.listOwnerPromotions(user, venueId);
  }

  @Post()
  async createOwnerPromotion(
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.promotionsService.createOwnerPromotion(user, body);
  }

  @Patch(':id')
  async updateOwnerPromotion(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.promotionsService.updateOwnerPromotion(id, user, body);
  }
}
