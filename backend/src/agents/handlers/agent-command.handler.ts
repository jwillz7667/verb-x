import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import {
  agentSchema,
  type GuardrailSchema,
  type HandoffSchema,
  type ToolSchema
} from '@project/shared/zod';
import type { AgentOptionsWithCode } from '../interfaces/agent-port.interface.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateAgentCommand } from '../commands/create-agent.command.js';

@CommandHandler(CreateAgentCommand)
@Injectable()
export class AgentCommandHandler implements ICommandHandler<CreateAgentCommand, void> {
  constructor(private readonly prisma: PrismaService) {}

  async handle(command: CreateAgentCommand): Promise<void> {
    const { userId, config } = command;
    const validated = agentSchema.parse(config);

    const duplicate = await this.prisma.agent.findFirst({
      where: {
        userId,
        name: validated.name
      },
      select: { id: true }
    });

    if (duplicate) {
      throw new ConflictException('Agent with this name already exists');
    }

    const serialised: AgentOptionsWithCode = {
      ...validated,
      tools: validated.tools?.map((tool: ToolSchema) => ({
        ...tool,
        executeCode: tool.executeCode
      })),
      handoffs: validated.handoffs?.map((handoff: HandoffSchema) => ({
        ...handoff,
        conditionCode: handoff.conditionCode
      })),
      guardrails: validated.guardrails?.map((guardrail: GuardrailSchema) => ({
        ...guardrail,
        validateCode: guardrail.validateCode
      })),
      outputType: validated.outputType
    };

    const data: Prisma.AgentCreateInput = {
      user: {
        connect: { id: userId }
      },
      name: serialised.name,
      instructions: serialised.instructions,
      model: serialised.model ?? null
    };

    if (serialised.tools) {
      data.tools = serialised.tools as unknown as Prisma.InputJsonValue;
    }

    if (serialised.handoffs) {
      data.handoffs = serialised.handoffs as unknown as Prisma.InputJsonValue;
    }

    if (serialised.guardrails) {
      data.guardrails = serialised.guardrails as unknown as Prisma.InputJsonValue;
    }

    if (serialised.outputType) {
      data.outputType = serialised.outputType as unknown as Prisma.InputJsonValue;
    }

    await this.prisma.agent.create({ data });
  }
}
