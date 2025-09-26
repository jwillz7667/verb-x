import type { AgentOptions, RunResult as SdkRunResult } from '@openai/agents';
import type { z } from 'zod';
import type { GuardrailSchema, HandoffSchema, ToolSchema } from './zod.js';

export type AgentId = string & { __brand: 'AgentId' };
export type UserId = string & { __brand: 'UserId' };
export type TraceId = string & { __brand: 'TraceId' };

export interface IAgentConfig<TContext = unknown, TOutput = unknown>
  extends Pick<AgentOptions, 'name' | 'instructions' | 'model' | 'outputType'> {
  readonly tools?: ToolSchema[];
  readonly handoffs?: HandoffSchema[];
  readonly guardrails?: GuardrailSchema[];
  readonly dynamicInstructions?: (context: TContext) => Promise<string> | string;
  readonly contextSchema?: z.ZodType<TContext>;
  readonly outputSchema?: z.ZodType<TOutput>;
}

export interface AgentTraceLog<TData = unknown> {
  readonly timestamp: string;
  readonly step: string;
  readonly data: TData;
}

export type RunResult<TOutput = unknown> = SdkRunResult<TOutput> & {
  readonly trace?: AgentTraceLog[];
  readonly traceId: TraceId;
};

export interface EncryptionEnvelope {
  readonly iv: string;
  readonly ciphertext: string;
  readonly tag: string;
  readonly salt: string;
  readonly iterations: number;
}

export interface DecryptionResult {
  readonly plaintext: string;
}

export interface WorkflowNodeData {
  readonly name: string;
  readonly agentId?: AgentId;
  readonly conditionCode?: string;
  readonly compensateCode?: string;
  readonly description?: string;
}

export interface WorkflowNode {
  readonly id: string;
  readonly type: 'start' | 'agent' | 'decision' | 'end';
  readonly position?: { x: number; y: number };
  readonly data: WorkflowNodeData;
}

export interface WorkflowEdgeData {
  readonly label?: string;
  readonly condition?: string;
}

export interface WorkflowEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly data?: WorkflowEdgeData;
}

export interface IWorkflowGraph {
  readonly nodes: WorkflowNode[];
  readonly edges: WorkflowEdge[];
  readonly metadata?: Record<string, unknown>;
}
