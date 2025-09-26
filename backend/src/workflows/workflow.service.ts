import { Inject, Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Queue } from 'bullmq';
import { v4 as uuidv4 } from 'uuid';
import { workflowSchema } from '@project/shared/zod';
import type { IWorkflowGraph, UserId } from '@project/shared/types';
import { CreateWorkflowCommand } from './commands/create-workflow.command.js';
import { GetWorkflowsQuery } from './queries/get-workflows.query.js';
import { WORKFLOW_QUEUE, WORKFLOW_QUEUE_NAME } from './workflow.constants.js';
import type { WorkflowJobData } from './workflow.types.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class WorkflowService {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly prisma: PrismaService,
    @Inject(WORKFLOW_QUEUE) private readonly queue: Queue<WorkflowJobData>
  ) {}

  async create(userId: UserId, graph: IWorkflowGraph): Promise<void> {
    const validated = workflowSchema.parse(graph);
    this.assertWorkflowAcyclic(validated);
    await this.commandBus.execute(new CreateWorkflowCommand(userId, validated));
  }

  async list(userId: UserId) {
    return this.queryBus.execute(new GetWorkflowsQuery(userId));
  }

  async execute(userId: UserId, workflowId: string, input: string, sessionId?: string) {
    const workflow = await this.prisma.workflow.findFirst({
      where: { id: workflowId, userId },
      select: { id: true }
    });

    if (!workflow) {
      throw new NotFoundException('Workflow not found');
    }

    const job = await this.queue.add(
      WORKFLOW_QUEUE_NAME,
      { workflowId, userId, input, sessionId },
      {
        jobId: uuidv4(),
        priority: 1,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000
        }
      }
    );

    return { jobId: job.id };
  }

  private assertWorkflowAcyclic(graph: IWorkflowGraph): void {
    const adjacency = this.buildAdjacencyList(graph);
    const stronglyConnected = this.tarjan(adjacency);

    const cyclicComponents = stronglyConnected.filter((component) =>
      component.length > 1 || this.hasSelfLoop(component[0], adjacency)
    );

    if (cyclicComponents.length > 0) {
      throw new BadRequestException({
        message: 'Workflow contains cyclic handoffs',
        components: cyclicComponents
      });
    }
  }

  private buildAdjacencyList(graph: IWorkflowGraph): Record<string, string[]> {
    const adjacency = graph.edges.reduce<Record<string, string[]>>((acc, edge) => {
      const existing = acc[edge.source] ?? [];
      acc[edge.source] = [...existing, edge.target];
      if (!acc[edge.target]) {
        acc[edge.target] = [];
      }
      return acc;
    }, {});

    for (const node of graph.nodes) {
      if (!adjacency[node.id]) {
        adjacency[node.id] = [];
      }
    }

    return adjacency;
  }

  private hasSelfLoop(nodeId: string, adjacency: Record<string, string[]>): boolean {
    return (adjacency[nodeId] ?? []).includes(nodeId);
  }

  private tarjan(adjacency: Record<string, string[]>): string[][] {
    let index = 0;
    const stack: string[] = [];
    const indices = new Map<string, number>();
    const lowlink = new Map<string, number>();
    const onStack = new Set<string>();
    const result: string[][] = [];

    const strongConnect = (node: string) => {
      indices.set(node, index);
      lowlink.set(node, index);
      index += 1;
      stack.push(node);
      onStack.add(node);

      for (const neighbor of adjacency[node] ?? []) {
        if (!indices.has(neighbor)) {
          strongConnect(neighbor);
          lowlink.set(node, Math.min(lowlink.get(node) ?? 0, lowlink.get(neighbor) ?? 0));
        } else if (onStack.has(neighbor)) {
          lowlink.set(node, Math.min(lowlink.get(node) ?? 0, indices.get(neighbor) ?? 0));
        }
      }

      if ((lowlink.get(node) ?? 0) === (indices.get(node) ?? -1)) {
        const component: string[] = [];
        let candidate: string | undefined;
        do {
          candidate = stack.pop();
          if (candidate) {
            onStack.delete(candidate);
            component.push(candidate);
          }
        } while (candidate && candidate !== node);

        result.push(component);
      }
    };

    Object.keys(adjacency).forEach((node) => {
      if (!indices.has(node)) {
        strongConnect(node);
      }
    });

    return result;
  }
}
