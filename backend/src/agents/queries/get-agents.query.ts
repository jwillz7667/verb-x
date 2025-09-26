import type { Agent } from '@prisma/client';
import type { UserId } from '@project/shared/types';

export class GetAgentsQuery {
  constructor(public readonly userId: UserId) {}
}

export interface AgentProjection extends Agent {}
