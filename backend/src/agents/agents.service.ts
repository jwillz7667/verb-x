import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  Guardrail,
  Handoff,
  type Agent,
  type AgentOptions,
  type RunOptions,
  type RunResult
} from '@openai/agents';
import type { Prisma } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import type { AgentId, UserId, IAgentConfig } from '@project/shared/types';
import { toolSchema, guardrailSchema, handoffSchema } from '@project/shared/zod';
import type { GuardrailSchema, ToolSchema, HandoffSchema } from '@project/shared/zod';
import { sandboxEval } from '@project/shared/utils';
import { PrismaService } from '../prisma/prisma.service.js';
import { ToolService } from '../tools/tool.service.js';
import { OpenAIAgentAdapter } from './adapters/openai-agent.adapter.js';
import { CreateAgentCommand } from './commands/create-agent.command.js';
import { GetAgentsQuery } from './queries/get-agents.query.js';
import { AgentRunError } from './errors/agent-run.error.js';
import { GuardrailViolationError } from './errors/guardrail-violation.error.js';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import type { Tool as AgentTool } from '@openai/agents';

const guardrailSandbox = {
  fetch,
  console,
  Buffer
};

interface GuardrailExecutionContext {
  readonly agentId: AgentId;
  readonly userId: UserId;
  readonly sessionId?: string;
}

interface GuardrailInvocationContext extends GuardrailExecutionContext {
  readonly payload: unknown;
}

interface GuardrailResult {
  success: boolean;
  message?: string;
  outputInfo?: unknown;
}

type GuardrailExecutor = (
  context: GuardrailInvocationContext
) => GuardrailResult | Promise<GuardrailResult>;

type GuardrailValidateArgs = {
  input?: unknown;
  agentOutput?: unknown;
  output?: unknown;
  value?: unknown;
  [key: string]: unknown;
};

interface GuardrailRuntime {
  definition: GuardrailSchema;
  executor: GuardrailExecutor;
  guardrail: Guardrail;
}

type HandoffExecutor = (
  context: GuardrailInvocationContext
) => boolean | Promise<boolean>;

type ParsedOptions = AgentOptions;

const AGENT_CACHE_TTL_SECONDS = 60 * 60;

export interface HydratedAgentConfig {
  readonly id: AgentId;
  readonly userId: UserId;
  readonly name: string;
  readonly instructions: string;
  readonly model?: string | null;
  readonly tools: AgentTool[];
  readonly guardrails: GuardrailSchema[];
  readonly handoffs: HandoffSchema[];
  readonly outputType?: Prisma.JsonValue | null;
}

@Injectable()
export class AgentService {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly prisma: PrismaService,
    private readonly toolService: ToolService,
    private readonly adapter: OpenAIAgentAdapter,
    @Inject(REDIS_CLIENT) private readonly redis: Redis
  ) {}

  async create(userId: UserId, config: IAgentConfig): Promise<void> {
    await this.commandBus.execute(new CreateAgentCommand(userId, config));
  }

  async getAgents(userId: UserId) {
    return this.queryBus.execute(new GetAgentsQuery(userId));
  }

  async getAgentConfig(agentId: AgentId, userId: UserId): Promise<HydratedAgentConfig> {
    const record = await this.getAgentRecord(agentId, userId);

    if (!record) {
      throw new NotFoundException('Agent not found');
    }

    const tools = this.toolService.hydrateToolset(this.parseJsonArray<ToolSchema>(record.tools, toolSchema));
    const guardrails = this.parseJsonArray<GuardrailSchema>(record.guardrails, guardrailSchema);
    const handoffs = this.parseJsonArray<HandoffSchema>(record.handoffs, handoffSchema);

    return {
      id: agentId,
      userId,
      name: record.name,
      instructions: record.instructions,
      model: record.model,
      tools,
      guardrails,
      handoffs,
      outputType: record.outputType ?? null
    };
  }

  async runAgent(
    agentId: AgentId,
    userId: UserId,
    input: string,
    options?: RunOptions
  ): Promise<{ finalOutput: unknown; interruptions?: unknown; traceId: string }> {
    const record = await this.getAgentRecord(agentId, userId);

    if (!record) {
      throw new NotFoundException('Agent not found');
    }

    const sessionId = this.extractSessionId(options);

    const guardrailContext: GuardrailExecutionContext = {
      agentId,
      userId,
      sessionId
    };

    const guardrails = this.parseJsonArray<GuardrailSchema>(record.guardrails, guardrailSchema);
    const guardrailRuntimes = this.createGuardrailRuntimes(guardrails, guardrailContext);
    const inputRuntime = guardrailRuntimes.filter((runtime) => runtime.definition.type === 'input');
    const outputRuntime = guardrailRuntimes.filter((runtime) => runtime.definition.type === 'output');

    await this.evaluateGuardrails('input', inputRuntime, input, guardrailContext);

    const tools = this.toolService.hydrateToolset(this.parseJsonArray<ToolSchema>(record.tools, toolSchema));
    const handoffs = this.parseJsonArray<HandoffSchema>(record.handoffs, handoffSchema);
    const handoffInstances = this.createHandoffs(handoffs, guardrailContext);

    const agentOptions: ParsedOptions = {
      name: record.name,
      instructions: record.instructions,
      model: record.model ?? undefined,
      tools,
      guardrails: guardrailRuntimes.map((runtime) => runtime.guardrail),
      handoffs: handoffInstances.length ? handoffInstances : undefined,
      outputType: (record.outputType ?? undefined) as ParsedOptions['outputType']
    };

    const agentInstance = this.adapter.create(agentOptions);

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { apiKey: true }
    });

    await this.adapter.configureTracing(this.resolveUserApiKey(user?.apiKey ?? null));

    const runOptions = await this.hydrateRunOptions(agentId, userId, options, sessionId);

    try {
      const runResult = await this.adapter.run(agentInstance as Agent, input, runOptions);
      const traceId = uuidv4();

      await this.evaluateGuardrails('output', outputRuntime, runResult.finalOutput, guardrailContext);

      await this.persistTrace(userId, traceId, runResult);
      if (sessionId) {
        await this.persistSessionState(sessionId, userId, agentId, runResult);
      }

      return {
        finalOutput: runResult.finalOutput,
        interruptions: runResult.interruptions,
        traceId
      };
    } catch (error) {
      const traceId = uuidv4();
      throw new AgentRunError('Agent execution failed', traceId, error);
    }
  }

  private resolveUserApiKey(value: Prisma.JsonValue | string | null): string | null {
    if (!value) {
      return null;
    }

    if (typeof value === 'string') {
      return value;
    }

    return null;
  }

  private createGuardrailRuntimes(
    definitions: GuardrailSchema[],
    context: GuardrailExecutionContext
  ): GuardrailRuntime[] {
    return definitions.map((definition) => {
      const executor = sandboxEval<typeof guardrailSandbox, GuardrailExecutor>(
        definition.validateCode,
        guardrailSandbox
      );

      const guardrail = new Guardrail({
        name: definition.name,
        type: definition.type,
        validate: async (args: GuardrailValidateArgs) => {
          const payload = this.resolveGuardrailPayload(definition.type, args);
          const result = await executor({ ...context, payload });

          return {
            success: result.success,
            message: result.message,
            outputInfo: result.outputInfo
          };
        }
      });

      return {
        definition,
        executor,
        guardrail
      };
    });
  }

  private createHandoffs(
    definitions: HandoffSchema[],
    context: GuardrailExecutionContext
  ): Handoff[] {
    if (!definitions.length) {
      return [];
    }

    return definitions.map((definition) => {
      if (!definition.conditionCode) {
        return new Handoff({ to: definition.to });
      }

      const executor = sandboxEval<typeof guardrailSandbox, HandoffExecutor>(
        definition.conditionCode,
        guardrailSandbox
      );

      return new Handoff({
        to: definition.to,
        condition: async (handoffArgs: Record<string, unknown>) => {
          const payload = this.resolveHandoffPayload(handoffArgs);
          const outcome = await executor({ ...context, payload });
          return Boolean(outcome);
        }
      });
    });
  }

  private async evaluateGuardrails(
    phase: 'input' | 'output',
    runtimes: GuardrailRuntime[],
    payload: unknown,
    context: GuardrailExecutionContext
  ): Promise<void> {
    if (!runtimes.length) {
      return;
    }

    await Promise.all(
      runtimes.map(async ({ definition, executor }) => {
        const result = await executor({ ...context, payload });
        if (!result?.success) {
          throw new GuardrailViolationError(
            result?.message ?? `${definition.name} ${phase} guardrail rejected payload`,
            definition.name
          );
        }
      })
    );
  }

  private resolveGuardrailPayload(
    type: 'input' | 'output',
    args: GuardrailValidateArgs
  ): unknown {
    if (type === 'input' && args.input !== undefined) {
      return args.input;
    }

    if (type === 'output') {
      if (args.agentOutput !== undefined) {
        return args.agentOutput;
      }

      if (args.output !== undefined) {
        return args.output;
      }
    }

    if (args.value !== undefined) {
      return args.value;
    }

    return args;
  }

  private resolveHandoffPayload(args: Record<string, unknown>): unknown {
    if (args.input !== undefined) {
      return args.input;
    }

    if (args.output !== undefined) {
      return args.output;
    }

    if (args.payload !== undefined) {
      return args.payload;
    }

    if (args.value !== undefined) {
      return args.value;
    }

    return args;
  }

  private async getAgentRecord(agentId: AgentId, userId: UserId) {
    const cacheKey = this.buildAgentCacheKey(agentId, userId);
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as Prisma.Agent;
    }

    const record = await this.prisma.agent.findFirst({ where: { id: agentId, userId } });
    if (record) {
      await this.redis.set(cacheKey, JSON.stringify(record), 'EX', AGENT_CACHE_TTL_SECONDS);
    }

    return record;
  }

  private buildAgentCacheKey(agentId: AgentId, userId: UserId): string {
    return `agent:${userId}:${agentId}`;
  }

  private buildSessionKey(sessionId: string, userId: UserId, agentId: AgentId): string {
    return `agent-session:${userId}:${agentId}:${sessionId}`;
  }

  private extractSessionId(options?: RunOptions): string | undefined {
    if (!options) {
      return undefined;
    }

    const candidate = (options as Record<string, unknown>).sessionId;
    return typeof candidate === 'string' ? candidate : undefined;
  }

  private async hydrateRunOptions(
    agentId: AgentId,
    userId: UserId,
    options: RunOptions | undefined,
    sessionId?: string
  ): Promise<RunOptions> {
    const hydrated = { ...(options ?? {}) } as RunOptions & Record<string, unknown>;

    if (!sessionId) {
      return hydrated;
    }

    hydrated.conversationId = hydrated.conversationId ?? sessionId;
    (hydrated as Record<string, unknown>).sessionId = sessionId;

    const state = await this.restoreSessionState(sessionId, userId, agentId);
    if (state?.previousResponseId && !hydrated.previousResponseId) {
      hydrated.previousResponseId = state.previousResponseId;
    }

    return hydrated;
  }

  private async restoreSessionState(sessionId: string, userId: UserId, agentId: AgentId) {
    const key = this.buildSessionKey(sessionId, userId, agentId);
    const snapshot = await this.redis.get(key);

    if (!snapshot) {
      return null;
    }

    try {
      return JSON.parse(snapshot) as { previousResponseId?: string };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('Failed to parse agent session snapshot', error);
      return null;
    }
  }

  private async persistSessionState(
    sessionId: string,
    userId: UserId,
    agentId: AgentId,
    runResult: RunResult<unknown>
  ): Promise<void> {
    const key = this.buildSessionKey(sessionId, userId, agentId);
    const previousResponseId =
      'lastResponseId' in runResult
        ? (runResult as { lastResponseId?: string | null }).lastResponseId ?? null
        : 'responseId' in runResult
          ? (runResult as { responseId?: string | null }).responseId ?? null
          : null;
    const payload = {
      previousResponseId,
      updatedAt: new Date().toISOString()
    };

    await this.redis.set(key, JSON.stringify(payload), 'EX', AGENT_CACHE_TTL_SECONDS);
  }

  private parseJsonArray<T>(value: Prisma.JsonValue | null, schema: z.ZodType<T>): T[] {
    if (!value || !Array.isArray(value)) {
      return [];
    }

    return value.reduce<T[]>((acc, item) => {
      const parsed = schema.safeParse(item);
      if (parsed.success) {
        acc.push(parsed.data);
      }
      return acc;
    }, []);
  }

  private async persistTrace(
    userId: string,
    traceId: string,
    runResult: RunResult<unknown>
  ): Promise<void> {
    const traceEntries = (runResult.trace ?? []).map((entry) => ({
      timestamp: entry.timestamp ?? new Date().toISOString(),
      step: entry.step ?? 'unknown',
      payload: this.sanitize(entry.data)
    }));

    const legacyEntries =
      'newItems' in runResult
        ? ((runResult as { newItems?: unknown[] }).newItems ?? []).map((item) => ({
            timestamp: new Date().toISOString(),
            step: 'legacy',
            payload: this.sanitize(item)
          }))
        : [];

    const logs = traceEntries.length > 0 ? traceEntries : legacyEntries;

    await this.prisma.trace.create({
      data: {
        userId,
        runId: traceId,
        logs: logs ?? []
      }
    });
  }

  private sanitize<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
  }
}
