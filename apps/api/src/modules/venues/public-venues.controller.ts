import { Controller, Get, Param, Query } from '@nestjs/common';
import { VenuesService } from './venues.service';

@Controller('venues')
export class PublicVenuesController {
  constructor(private readonly venuesService: VenuesService) {}

  @Get()
  async listApprovedVenues(
    @Query('search') search?: string,
    @Query('district') district?: string,
    @Query('city') city?: string,
  ) {
    return this.venuesService.listApprovedVenues({ search, district, city });
  }

  @Get(':slug')
  async getApprovedVenueBySlug(@Param('slug') slug: string) {
    return this.venuesService.getApprovedVenueBySlug(slug);
  }
}
