import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@pickleslot/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthUser } from '../auth/types/auth-user.type';
import { VenuesService } from './venues.service';

@Controller('owner')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.OWNER, UserRole.ADMIN)
export class OwnerVenuesController {
  constructor(private readonly venuesService: VenuesService) {}

  @Get('venues')
  async listOwnerVenues(@CurrentUser() user: AuthUser) {
    return this.venuesService.listOwnerVenues(user);
  }

  @Post('venues')
  async createVenue(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.venuesService.createVenue(user, body);
  }

  @Patch('venues/:id')
  async updateVenue(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.venuesService.updateVenue(id, user, body);
  }

  @Post('venues/:id/courts')
  async createCourt(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.venuesService.createCourt(id, user, body);
  }

  @Patch('venues/:id/courts/:courtId')
  async updateCourt(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('courtId', new ParseUUIDPipe()) courtId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.venuesService.updateCourt(id, courtId, user, body);
  }

  @Put('venues/:id/pricing-rules')
  async upsertPricingRules(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.venuesService.upsertPricingRules(id, user, body);
  }

  @Get('venues/:id/blocks')
  async listVenueBlocks(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.venuesService.listVenueBlocks(id, user);
  }

  @Post('courts/:courtId/blocks')
  async createCourtBlock(
    @Param('courtId', new ParseUUIDPipe()) courtId: string,
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
  ) {
    return this.venuesService.createCourtBlock(courtId, user, body);
  }

  @Delete('courts/:courtId/blocks/:blockId')
  async deleteCourtBlock(
    @Param('courtId', new ParseUUIDPipe()) courtId: string,
    @Param('blockId', new ParseUUIDPipe()) blockId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.venuesService.deleteCourtBlock(courtId, blockId, user);
  }
}
