import fc from 'fast-check';
import { NotFoundException } from '@nestjs/common';
import type { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Redis } from 'ioredis';
import type { PrismaService } from '../../src/prisma/prisma.service.js';
import type { OpenAIAgentAdapter } from '../../src/agents/adapters/openai-agent.adapter.js';
import { AgentService } from '../../src/agents/agents.service.js';
import type { ToolService } from '../../src/tools/tool.service.js';
import type { AgentId, IAgentConfig, UserId } from '@project/shared/types';

const createService = () => {
  const commandBus = { execute: jest.fn() } as unknown as CommandBus;
  const queryBus = { execute: jest.fn() } as unknown as QueryBus;
  const prisma = {
    agent: {
      findFirst: jest.fn()
    },
    trace: {
      create: jest.fn()
    },
    user: {
      findUnique: jest.fn()
    }
  } as unknown as PrismaService;
  const toolService = {
    hydrateToolset: jest.fn().mockReturnValue([])
  } as unknown as ToolService;
  const adapter = {
    create: jest.fn().mockReturnValue({} as unknown),
    run: jest.fn(),
    configureTracing: jest.fn()
  } as unknown as OpenAIAgentAdapter;
  const redis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK')
  } as unknown as Redis;

  const service = new AgentService(commandBus, queryBus, prisma, toolService, adapter, redis);

  return { service, commandBus, queryBus, prisma, toolService, adapter, redis };
};

describe('AgentService', () => {
  afterEach(() => {
    jest.resetAllMocks();
  });

  it('delegates agent creation through the command bus', async () => {
    const { service, commandBus } = createService();
    const commandMock = commandBus.execute as jest.Mock;

    const configArb = fc.record({
      name: fc.string({ minLength: 1, maxLength: 20 }),
      instructions: fc.string({ minLength: 1, maxLength: 50 }),
      model: fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: undefined }),
      tools: fc.constant(undefined),
      guardrails: fc.constant(undefined)
    }) as fc.Arbitrary<IAgentConfig>;

    await fc.assert(
      fc.asyncProperty(fc.uuid(), configArb, async (userId, config) => {
        const beforeCalls = commandMock.mock.calls.length;
        await service.create(userId as UserId, config);
        expect(commandMock.mock.calls.length).toBe(beforeCalls + 1);
      })
    );
  });

  it('throws when agent is missing', async () => {
    const { service, prisma } = createService();
    (prisma.agent.findFirst as jest.Mock).mockResolvedValue(null);

    await expect(
      service.runAgent('missing-agent' as AgentId, 'user-id' as UserId, 'hello')
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('persists trace data after successful run', async () => {
    const { service, prisma, adapter, redis } = createService();

    (prisma.agent.findFirst as jest.Mock).mockResolvedValue({
      id: 'agent-id',
      userId: 'user-id',
      name: 'Support Agent',
      instructions: 'Be helpful',
      model: 'gpt-4o',
      tools: [],
      guardrails: [],
      outputType: null
    });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ apiKey: 'test-key' });

    (adapter.run as jest.Mock).mockResolvedValue({
      finalOutput: 'done',
      interruptions: [],
      trace: [
        {
          timestamp: new Date().toISOString(),
          step: 'agent.message',
          data: {
            agentName: 'Support Agent',
            content: 'Hello!'
          }
        }
      ],
      lastResponseId: 'resp-1'
    });

    const result = await service.runAgent('agent-id' as AgentId, 'user-id' as UserId, 'hello world');

    expect(result.finalOutput).toBe('done');
    expect(prisma.trace.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-id',
          runId: expect.any(String),
          logs: expect.arrayContaining([
            expect.objectContaining({
              step: 'agent.message',
              payload: expect.objectContaining({ agentName: 'Support Agent' })
            })
          ])
        })
      })
    );
    expect(redis.set).toHaveBeenCalled();
    expect(adapter.configureTracing).toHaveBeenCalledWith('test-key');
  });
});
