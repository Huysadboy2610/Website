import { Controller, Get, Param, Query } from '@nestjs/common';
import { AvailabilityService } from './availability.service';

@Controller('venues')
export class AvailabilityController {
  constructor(private readonly availabilityService: AvailabilityService) {}

  @Get(':slug/availability')
  async getVenueAvailability(
    @Param('slug') slug: string,
    @Query('date') date?: string,
  ) {
    return this.availabilityService.getVenueAvailability(slug, date);
  }
}
