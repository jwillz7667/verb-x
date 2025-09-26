import type { UserId } from '@project/shared/types';

export class GetWorkflowsQuery {
  constructor(public readonly userId: UserId) {}
}
