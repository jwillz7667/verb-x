import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import type { UserId } from '@project/shared/types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { WorkflowService } from './workflow.service.js';
import { CreateWorkflowDto } from './dto/create-workflow.dto.js';
import { RunWorkflowDto } from './dto/run-workflow.dto.js';

interface AuthenticatedRequest extends Request {
  user: {
    id: UserId;
  };
}

@Controller('workflows')
@UseGuards(JwtAuthGuard, ThrottlerGuard)
export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  @Get()
  async list(@Req() req: AuthenticatedRequest) {
    return this.workflowService.list(req.user.id);
  }

  @Post()
  async create(@Req() req: AuthenticatedRequest, @Body() dto: CreateWorkflowDto) {
    await this.workflowService.create(req.user.id, dto.graph);
    return { status: 'created' };
  }

  @Post('run')
  async execute(@Req() req: AuthenticatedRequest, @Body() dto: RunWorkflowDto) {
    return this.workflowService.execute(req.user.id, dto.workflowId, dto.input, dto.sessionId);
  }
}
