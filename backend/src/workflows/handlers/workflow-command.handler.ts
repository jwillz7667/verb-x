import { Injectable } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateWorkflowCommand } from '../commands/create-workflow.command.js';

@CommandHandler(CreateWorkflowCommand)
@Injectable()
export class WorkflowCommandHandler implements ICommandHandler<CreateWorkflowCommand, void> {
  constructor(private readonly prisma: PrismaService) {}

  async handle(command: CreateWorkflowCommand): Promise<void> {
    const payload: Prisma.WorkflowCreateInput = {
      user: {
        connect: { id: command.userId }
      },
      graph: command.graph as unknown as Prisma.InputJsonValue
    };

    await this.prisma.workflow.create({ data: payload });
  }
}
