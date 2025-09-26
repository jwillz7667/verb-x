import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { AgentsController } from './agents.controller.js';
import { AgentsPublicController } from './agents.public.controller.js';
import { AgentsService } from './agents.service.js';
import { AgentCommandHandler } from './handlers/agent-command.handler.js';
import { AgentQueryHandler } from './handlers/agent-query.handler.js';
import { OpenAIAgentAdapter } from './adapters/openai-agent.adapter.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ToolsModule } from '../tools/tools.module.js';

const handlers = [AgentCommandHandler, AgentQueryHandler];

@Module({
  imports: [CqrsModule, PrismaModule, ToolsModule],
  controllers: [AgentsController, AgentsPublicController],
  providers: [AgentsService, OpenAIAgentAdapter, ...handlers],
  exports: [AgentsService]
})
export class AgentsModule {}
