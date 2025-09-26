import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AgentId, UserId } from '@project/shared/types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { AgentService } from './agents.service.js';
import { CreateAgentDto } from './dto/create-agent.dto.js';
import { RunAgentDto } from './dto/run-agent.dto.js';

interface AuthenticatedRequest extends Request {
  user: {
    id: UserId;
  };
}

@Controller('agents')
@UseGuards(JwtAuthGuard, ThrottlerGuard)
export class AgentsController {
  constructor(private readonly agentService: AgentService) {}

  @Get()
  async getAgents(@Req() req: AuthenticatedRequest) {
    return this.agentService.getAgents(req.user.id);
  }

  @Post()
  async createAgent(@Body() dto: CreateAgentDto, @Req() req: AuthenticatedRequest) {
    await this.agentService.create(req.user.id, dto);
    return { status: 'created' };
  }

  @Post(':id/run')
  async runAgent(
    @Param('id') id: string,
    @Body() body: RunAgentDto,
    @Req() req: AuthenticatedRequest
  ) {
    return this.agentService.runAgent(id as AgentId, req.user.id, body.input, body.options);
  }
}
