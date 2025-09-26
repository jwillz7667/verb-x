import { Injectable, Logger } from '@nestjs/common';
import { Agent, run, type RunOptions, type RunResult, type AgentOptions } from '@openai/agents';
import type { IAgentPort } from '../interfaces/agent-port.interface.js';

@Injectable()
export class OpenAIAgentAdapter implements IAgentPort {
  private readonly logger = new Logger(OpenAIAgentAdapter.name);

  create<TContext = unknown, TOutput = unknown>(
    config: AgentOptions<TContext, TOutput>
  ): Agent<TContext, TOutput> {
    return new Agent<TContext, TOutput>(config);
  }

  async run<TOutput = unknown>(
    agent: Agent,
    input: string,
    options?: RunOptions
  ): Promise<RunResult<TOutput>> {
    return run<TOutput>(agent, input, options);
  }

  async configureTracing(apiKey?: string | null): Promise<void> {
    if (!apiKey) {
      return;
    }

    try {
      const sdk = await import('@openai/agents');
      const tracingFn = (sdk as { setTracingExportApiKey?: (key: string) => void }).setTracingExportApiKey;
      tracingFn?.(apiKey);
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        this.logger.debug('Tracing export configuration skipped', error as Error);
      }
    }
  }
}
