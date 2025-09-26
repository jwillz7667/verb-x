import { Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { UseGuards } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';

@Controller('dashboard')
@UseGuards(ThrottlerGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('stats')
  async getStats(@Headers('x-user-id') userId?: string) {
    return this.dashboardService.getStats(userId);
  }

  @Get('runs')
  async getRuns(@Headers('x-user-id') userId?: string) {
    return this.dashboardService.getRuns(userId);
  }

  @Post('runs/:id/acknowledge')
  async acknowledgeRun(@Param('id') id: string, @Headers('x-user-id') userId?: string) {
    return this.dashboardService.acknowledgeRun(userId, id);
  }
}
