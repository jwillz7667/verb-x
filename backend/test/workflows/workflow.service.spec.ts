import { randomUUID } from 'node:crypto';
import fc from 'fast-check';
import { BadRequestException } from '@nestjs/common';
import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Queue } from 'bullmq';
import type { PrismaService } from '../../src/prisma/prisma.service.js';
import { WorkflowService } from '../../src/workflows/workflow.service.js';
import type { IWorkflowGraph, UserId } from '@project/shared/types';
import type { WorkflowJobData } from '../../src/workflows/workflow.types.js';

const createService = () => {
  const commandBus = {
    execute: jest.fn().mockResolvedValue(undefined)
  } as unknown as CommandBus;
  const queryBus = { execute: jest.fn() } as unknown as QueryBus;
  const prisma = {
    workflow: {
      findFirst: jest.fn()
    }
  } as unknown as PrismaService;
  const queue = {
    add: jest.fn()
  } as unknown as Queue<WorkflowJobData>;

  const service = new WorkflowService(commandBus, queryBus, prisma, queue);

  return { service, commandBus, queryBus, prisma, queue };
};

const linearGraph = (agentIds: string[]): IWorkflowGraph => {
  const nodes = [
    {
      id: 'start',
      type: 'start' as const,
      data: { name: 'start' }
    },
    ...agentIds.map((agentId, index) => ({
      id: `node-${index}`,
      type: 'agent' as const,
      data: {
        name: `Agent ${index}`,
        agentId
      }
    })),
    {
      id: 'end',
      type: 'end' as const,
      data: { name: 'end' }
    }
  ];

  const edges = agentIds.reduce<{ id: string; source: string; target: string; data?: Record<string, never> }[]>(
    (acc, _agentId, index) => {
      const source = index === 0 ? 'start' : `node-${index - 1}`;
      const target = `node-${index}`;
      acc.push({ id: `edge-${source}-${target}`, source, target });
      return acc;
    },
    []
  );

  const lastSource = agentIds.length ? `node-${agentIds.length - 1}` : 'start';
  edges.push({ id: `edge-${lastSource}-end`, source: lastSource, target: 'end' });

  return { nodes, edges };
};

describe('WorkflowService', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it('rejects workflows containing cycles', async () => {
    const { service } = createService();
    const cyclicGraph: IWorkflowGraph = {
      nodes: [
        { id: 'start', type: 'start', data: { name: 'start' } },
        { id: 'node-a', type: 'agent', data: { name: 'A', agentId: randomUUID() } },
        { id: 'node-b', type: 'agent', data: { name: 'B', agentId: randomUUID() } }
      ],
      edges: [
        { id: 'e1', source: 'start', target: 'node-a' },
        { id: 'e2', source: 'node-a', target: 'node-b' },
        { id: 'e3', source: 'node-b', target: 'node-a' }
      ]
    };

    await expect(service.create('user-1' as UserId, cyclicGraph)).rejects.toBeInstanceOf(
      BadRequestException
    );
  });

  it('dispatches command for acyclic workflows (property)', async () => {
    const { service, commandBus } = createService();
    const commandMock = commandBus.execute as jest.Mock;

    await fc.assert(
      fc.asyncProperty(fc.array(fc.uuid(), { minLength: 1, maxLength: 3 }), async (ids) => {
        commandMock.mockClear();
        await service.create('user-2' as UserId, linearGraph(ids));
        expect(commandMock).toHaveBeenCalledTimes(1);
      })
    );
  });

  it('queues workflow execution jobs with retry semantics', async () => {
    const { service, prisma, queue } = createService();
    (prisma.workflow.findFirst as jest.Mock).mockResolvedValue({ id: 'wf-1', userId: 'user-3' });
    (queue.add as jest.Mock).mockResolvedValue({ id: 'job-42' });

    const result = await service.execute('user-3' as UserId, 'wf-1', 'hello world', 'session-1');

    expect(queue.add).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ workflowId: 'wf-1', sessionId: 'session-1' }),
      expect.objectContaining({ attempts: 3, backoff: expect.any(Object) })
    );
    expect(result).toEqual({ jobId: 'job-42' });
  });
});
