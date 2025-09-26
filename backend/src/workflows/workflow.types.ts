import type { AgentId, IWorkflowGraph, UserId } from '@project/shared/types';

export interface WorkflowJobData {
  readonly workflowId: string;
  readonly userId: UserId;
  readonly input: string;
  readonly sessionId?: string;
}

export interface WorkflowExecutionContext {
  readonly graph: IWorkflowGraph;
  readonly userId: UserId;
  readonly startAgentId?: AgentId;
}
