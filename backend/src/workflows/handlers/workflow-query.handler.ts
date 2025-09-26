import { Injectable } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { Workflow } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import { GetWorkflowsQuery } from '../queries/get-workflows.query.js';

@QueryHandler(GetWorkflowsQuery)
@Injectable()
export class WorkflowQueryHandler implements IQueryHandler<GetWorkflowsQuery, Workflow[]> {
  constructor(private readonly prisma: PrismaService) {}

  async execute(query: GetWorkflowsQuery): Promise<Workflow[]> {
    return this.prisma.workflow.findMany({
      where: { userId: query.userId },
      orderBy: { createdAt: 'desc' }
    });
  }
}
