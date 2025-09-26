import { Injectable } from '@nestjs/common';
import { Tool, type Tool as AgentTool } from '@openai/agents';
import { sandboxEval } from '@project/shared/utils';
import type { ToolSchema } from '@project/shared/zod';

export interface ToolDefinition extends ToolSchema {}

type ExecuteFunction = (
  input: unknown,
  context?: unknown,
  details?: Record<string, unknown>
) => Promise<unknown> | unknown;

const SANDBOX_BUILTINS = {
  fetch,
  console,
  Buffer
};

@Injectable()
export class ToolService {
  defineTool(definition: ToolDefinition): AgentTool {
    const execute = sandboxEval<ExecuteFunction>(definition.executeCode, SANDBOX_BUILTINS);

    return new Tool({
      name: definition.name,
      description: definition.description,
      parameters: definition.parameters,
      execute,
      requireApproval: definition.requireApproval ?? 'never'
    });
  }

  defineHostedMcpTool(config: {
    serverLabel: string;
    serverUrl?: string;
    requireApproval?: 'never' | 'always';
  }) {
    return Tool.hostedMcp({
      serverLabel: config.serverLabel,
      serverUrl: config.serverUrl,
      requireApproval: config.requireApproval ?? 'never'
    });
  }

  hydrateToolset(definitions: ToolDefinition[] = []): AgentTool[] {
    return definitions.map((definition) => this.defineTool(definition));
  }
}
