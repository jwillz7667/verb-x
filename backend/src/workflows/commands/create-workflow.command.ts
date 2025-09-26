import type { IWorkflowGraph, UserId } from '@project/shared/types';

export class CreateWorkflowCommand {
  constructor(
    public readonly userId: UserId,
    public readonly graph: IWorkflowGraph
  ) {}
}
