import { Body, Controller, Get, Headers, Param, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { WorkflowService } from './workflow.service.js';

@Controller('dashboard/workflows')
@UseGuards(ThrottlerGuard)
export class WorkflowPublicController {
  constructor(private readonly workflowService: WorkflowService) {}

  @Get()
  async list(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    return this.workflowService.list(userId);
  }

  @Post()
  async create(@Headers('x-user-id') userId: string | undefined, @Body() body: { graph: unknown }) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    await this.workflowService.create(userId, body.graph);
    return { status: 'created' };
  }

  @Post('run')
  async execute(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: { workflowId: string; input: unknown; sessionId?: string }
  ) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    return this.workflowService.execute(userId, body.workflowId, body.input, body.sessionId);
  }
}
