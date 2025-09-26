import type { Agent, AgentOptions, RunOptions, RunResult } from '@openai/agents';

export interface IAgentPort {
  create<TContext = unknown, TOutput = unknown>(config: AgentOptions<TContext, TOutput>): Agent;
  run<TOutput = unknown>(
    agent: Agent,
    input: string,
    options?: RunOptions
  ): Promise<RunResult<TOutput>>;
}

export type AgentOptionsWithCode = Omit<AgentOptions, 'tools' | 'handoffs' | 'guardrails'> & {
  tools?: Array<Record<string, unknown> & { executeCode?: string }>;
  handoffs?: Array<Record<string, unknown> & { conditionCode?: string }>;
  guardrails?: Array<Record<string, unknown> & { validateCode?: string }>;
};
