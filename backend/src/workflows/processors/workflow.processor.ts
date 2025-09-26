import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Worker, type Job } from 'bullmq';
import type Redis from 'ioredis';
import { sandboxEval } from '@project/shared/utils';
import type { AgentId, IWorkflowGraph, WorkflowNode } from '@project/shared/types';
import { AgentService } from '../../agents/agents.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { REDIS_CLIENT } from '../../redis/redis.module.js';
import { WORKFLOW_QUEUE_NAME } from '../workflow.constants.js';
import type { WorkflowJobData } from '../workflow.types.js';

const conditionSandbox = {
  fetch,
  console,
  Buffer
};

interface ConditionExecutor {
  (args: {
    input: unknown;
    output: unknown;
    userId: string;
    traceId?: string;
  }): boolean | Promise<boolean>;
}

interface CompensationExecutor {
  (args: { input: unknown; output: unknown; userId: string }): unknown | Promise<unknown>;
}

@Injectable()
export class WorkflowProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowProcessor.name);
  private worker?: Worker<WorkflowJobData, unknown, string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly agentService: AgentService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis
  ) {}

  async onModuleInit(): Promise<void> {
    const connection = this.redis.duplicate();
    this.worker = new Worker<WorkflowJobData>(
      WORKFLOW_QUEUE_NAME,
      (job) => this.handleJob(job),
      {
        connection,
        concurrency: 5,
        lockDuration: 30_000
      }
    );

    this.worker.on('error', (error) => {
      this.logger.error('Workflow worker failure', error as Error);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
  }

  private async handleJob(job: Job<WorkflowJobData>) {
    const workflow = await this.prisma.workflow.findUnique({
      where: { id: job.data.workflowId }
    });

    if (!workflow || workflow.userId !== job.data.userId) {
      throw new Error('Workflow inaccessible');
    }

    const graph = workflow.graph as unknown as IWorkflowGraph;
    const nodesById = new Map<string, WorkflowNode>(graph.nodes.map((node) => [node.id, node]));
    const startNode = graph.nodes.find((node) => node.type === 'start');

    if (!startNode) {
      throw new Error('Workflow missing start node');
    }

    const executionStack: Array<{ nodeId: string; compensateCode?: string; output: unknown }> = [];

    let currentInput: unknown = job.data.input;
    let currentNodeId = this.resolveNextNodeId(graph, startNode.id);
    let lastTraceId: string | undefined;

    try {
      while (currentNodeId) {
        const node = nodesById.get(currentNodeId);
        if (!node) {
          throw new Error(`Node ${currentNodeId} not found`);
        }

        if (node.type === 'end') {
          break;
        }

        const agentId = node.data.agentId as AgentId | undefined;
        if (!agentId) {
          throw new Error(`Node ${node.id} missing agent binding`);
        }

        const runOptions = this.buildRunOptions(job.data.sessionId);

        const stepInput = String(currentInput ?? '');

        const runResult = await this.agentService.runAgent(
          agentId,
          job.data.userId,
          stepInput,
          runOptions
        );

        executionStack.push({
          nodeId: node.id,
          compensateCode: node.data.compensateCode,
          output: runResult.finalOutput
        });

        lastTraceId = runResult.traceId;
        currentInput = runResult.finalOutput;

        const nextEdge = await this.pickNextEdge(graph, node.id, {
          input: stepInput,
          output: runResult.finalOutput,
          userId: job.data.userId,
          traceId: runResult.traceId
        });

        if (!nextEdge) {
          break;
        }

        currentNodeId = nextEdge.target;
      }

      return {
        finalOutput: currentInput,
        traceId: lastTraceId ?? null
      };
    } catch (error) {
      await this.runCompensations(executionStack, job.data.userId, currentInput);
      throw error;
    }
  }

  private async pickNextEdge(
    graph: IWorkflowGraph,
    nodeId: string,
    context: { input: unknown; output: unknown; userId: string; traceId?: string }
  ) {
    const candidates = graph.edges.filter((edge) => edge.source === nodeId);
    for (const edge of candidates) {
      if (!edge.data?.condition) {
        return edge;
      }

      const evaluator = sandboxEval<ConditionExecutor>(edge.data.condition, conditionSandbox);
      const shouldTraverse = await evaluator(context);
      if (shouldTraverse) {
        return edge;
      }
    }

    return undefined;
  }

  private resolveNextNodeId(graph: IWorkflowGraph, nodeId: string): string | undefined {
    const edge = graph.edges.find((candidate) => candidate.source === nodeId);
    return edge?.target;
  }

  private async runCompensations(
    executed: Array<{ nodeId: string; compensateCode?: string; output: unknown }>,
    userId: string,
    lastOutput: unknown
  ): Promise<void> {
    for (let index = executed.length - 1; index >= 0; index -= 1) {
      const item = executed[index];
      if (!item.compensateCode) {
        continue;
      }

      try {
        const executor = sandboxEval<CompensationExecutor>(item.compensateCode, conditionSandbox);
        await executor({ input: lastOutput, output: item.output, userId });
      } catch (error) {
        this.logger.warn(`Compensation for node ${item.nodeId} failed`, error as Error);
      }
    }
  }

  private buildRunOptions(sessionId?: string) {
    if (!sessionId) {
      return undefined;
    }

    return ({ sessionId } as unknown) as Parameters<AgentService['runAgent']>[3];
  }
}
