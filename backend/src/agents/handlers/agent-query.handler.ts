import { Injectable } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import { PrismaService } from '../../prisma/prisma.service.js';
import { GetAgentsQuery, type AgentProjection } from '../queries/get-agents.query.js';

@QueryHandler(GetAgentsQuery)
@Injectable()
export class AgentQueryHandler implements IQueryHandler<GetAgentsQuery, AgentProjection[]> {
  constructor(private readonly prisma: PrismaService) {}

  async execute(query: GetAgentsQuery): Promise<AgentProjection[]> {
    return this.prisma.agent.findMany({
      where: { userId: query.userId },
      orderBy: { createdAt: 'desc' }
    });
  }
}
