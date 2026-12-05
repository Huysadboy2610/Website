import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@pickleslot/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { AuthUser } from '../auth/types/auth-user.type';
import { BookingEngineService } from './booking-engine.service';

interface CreateBookingRequestBody {
  courtId?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  voucherCode?: unknown;
}

interface CancelBookingRequestBody {
  reason?: unknown;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class BookingsController {
  constructor(private readonly bookingEngine: BookingEngineService) {}

  @Post('bookings')
  async createBooking(
    @CurrentUser() user: AuthUser,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Invalid request body');
    }

    const payload = body as CreateBookingRequestBody;
    return this.bookingEngine.holdSlot({
      customerId: user.id,
      courtId: payload.courtId as string,
      startTime: payload.startTime as string,
      endTime: payload.endTime as string,
      voucherCode: payload.voucherCode as string | undefined,
      idempotencyKey,
    });
  }

  @Get('bookings/me')
  async listMyBookings(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
  ) {
    return this.bookingEngine.listMyBookings(user, status);
  }

  @Get('bookings/:id')
  async getBookingById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.bookingEngine.getBookingById(id, user);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelBooking(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthUser,
    @Body() body?: unknown,
  ) {
    let reason: string | undefined;
    if (body !== undefined && body !== null) {
      if (typeof body !== 'object' || Array.isArray(body)) {
        throw new BadRequestException('Invalid request body');
      }
      const rawReason = (body as CancelBookingRequestBody).reason;
      if (rawReason !== undefined && rawReason !== null) {
        if (typeof rawReason !== 'string') {
          throw new BadRequestException('reason must be a string');
        }
        reason = rawReason;
      }
    }

    return this.bookingEngine.cancelBooking(id, user, reason);
  }

  @Get('owner/bookings')
  @UseGuards(RolesGuard)
  @Roles(UserRole.OWNER, UserRole.ADMIN)
  async listOwnerBookings(
    @CurrentUser() user: AuthUser,
    @Query('venueId') venueId?: string,
    @Query('status') status?: string,
  ) {
    return this.bookingEngine.listOwnerBookings(user, { venueId, status });
  }

  @Get('admin/bookings')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ADMIN)
  async listAdminBookings(
    @Query('venueId') venueId?: string,
    @Query('status') status?: string,
    @Query('customerId') customerId?: string,
    @Query('search') search?: string,
  ) {
    return this.bookingEngine.listAdminBookings({
      venueId,
      status,
      customerId,
      search,
    });
  }
}
