import { Controller, Get } from '@nestjs/common';

@Controller()
export class HealthController {
  @Get('readyz')
  readiness() {
    return { status: 'ok' };
  }

  @Get('livez')
  liveness() {
    return { status: 'ok' };
  }
}
