import { Body, Controller, Get, Headers, Param, Post, UseGuards, UnauthorizedException } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AgentsService } from './agents.service.js';
import { CreateAgentDto } from './dto/create-agent.dto.js';
import { RunAgentDto } from './dto/run-agent.dto.js';

@Controller('dashboard/agents')
@UseGuards(ThrottlerGuard)
export class AgentsPublicController {
  constructor(private readonly agentService: AgentsService) {}

  @Get()
  async list(@Headers('x-user-id') userId?: string) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    return this.agentService.getAgents(userId);
  }

  @Post()
  async create(@Headers('x-user-id') userId: string | undefined, @Body() dto: CreateAgentDto) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    await this.agentService.create(userId, dto);
    return { status: 'created' };
  }

  @Post(':id/run')
  async run(
    @Headers('x-user-id') userId: string | undefined,
    @Param('id') id: string,
    @Body() body: RunAgentDto
  ) {
    if (!userId) {
      throw new UnauthorizedException('User header missing');
    }

    return this.agentService.runAgent(id, userId, body.input, body.options);
  }
}
