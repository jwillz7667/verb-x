import { z } from 'zod';

export const toolSchema = z.object({
  name: z.string().min(1).max(64),
  description: z.string().min(1).max(256),
  parameters: z.any(),
  requireApproval: z.enum(['never', 'always', 'manual']).default('never'),
  executeCode: z.string().min(1, 'Tool execute code is required')
});

export const handoffSchema = z.object({
  to: z.string().min(1).max(64),
  conditionCode: z.string().optional()
});

export const guardrailSchema = z.object({
  name: z.string().min(1).max(64),
  type: z.enum(['input', 'output']),
  validateCode: z.string().min(1)
});

export const agentSchema = z
  .object({
    name: z.string().min(1).max(100),
    instructions: z.string().min(1),
    model: z.string().optional(),
    tools: z.array(toolSchema).optional(),
    handoffs: z.array(handoffSchema).optional(),
    guardrails: z.array(guardrailSchema).optional(),
    outputType: z.any().optional()
  })
  .refine((data) => data.tools?.length !== 0 || !data.tools, {
    message: 'Tools must contain at least one entry when provided.'
  });

export const encryptionSchema = z.object({
  salt: z.string().min(16),
  iterations: z.number().int().min(1000),
  iv: z.string().min(16),
  ciphertext: z.string().min(16),
  tag: z.string().min(16)
});

export const workflowNodeSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['start', 'agent', 'decision', 'end']),
  position: z
    .object({
      x: z.number(),
      y: z.number()
    })
    .optional(),
  data: z
    .object({
      name: z.string().min(1),
      agentId: z.string().uuid().optional(),
      conditionCode: z.string().optional(),
      compensateCode: z.string().optional(),
      description: z.string().optional()
    })
    .passthrough()
});

export const workflowEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  data: z
    .object({
      label: z.string().optional(),
      condition: z.string().optional()
    })
    .optional()
});

export const workflowSchema = z
  .object({
    nodes: z.array(workflowNodeSchema).min(2),
    edges: z.array(workflowEdgeSchema),
    metadata: z.record(z.any()).optional()
  })
  .superRefine((value, ctx) => {
    const startNodes = value.nodes.filter((node) => node.type === 'start');
    if (startNodes.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Workflow must include exactly one start node.'
      });
    }

    const agentNodesMissingAgentId = value.nodes.filter(
      (node) => node.type === 'agent' && !node.data.agentId
    );

    if (agentNodesMissingAgentId.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Agent nodes must reference an agentId.'
      });
    }

    const nodeIds = new Set(value.nodes.map((node) => node.id));
    const hasDanglingEdge = value.edges.some(
      (edge) => !nodeIds.has(edge.source) || !nodeIds.has(edge.target)
    );

    if (hasDanglingEdge) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Edges must connect existing nodes.'
      });
    }
  });

export type ToolSchema = z.infer<typeof toolSchema>;
export type HandoffSchema = z.infer<typeof handoffSchema>;
export type GuardrailSchema = z.infer<typeof guardrailSchema>;
export type WorkflowNodeSchema = z.infer<typeof workflowNodeSchema>;
export type WorkflowEdgeSchema = z.infer<typeof workflowEdgeSchema>;
export type WorkflowSchema = z.infer<typeof workflowSchema>;
