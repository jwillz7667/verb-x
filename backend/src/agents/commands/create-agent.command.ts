import type { IAgentConfig, UserId } from '@project/shared/types';

export class CreateAgentCommand {
  constructor(
    public readonly userId: UserId,
    public readonly config: IAgentConfig
  ) {}
}
