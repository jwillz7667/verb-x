'use client';

import { useMemo, useState } from 'react';
import { useForm, FormProvider, Controller, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@/components/data-table';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectOption } from '@/components/ui/select';
import { Dialog } from '@/components/ui/dialog';
import { CodeEditor } from '@/components/code-editor';
import { json } from '@codemirror/lang-json';
import { javascript } from '@codemirror/lang-javascript';
import JSONTree from 'react-json-tree';
import { z } from 'zod';

interface AgentRecord {
  id: string;
  name: string;
  model?: string | null;
  instructions: string;
  tools?: Array<{ name: string; description: string }>;
}

const toolFormSchema = z.object({
  name: z.string().min(1, 'Tool name is required'),
  description: z.string().min(1, 'Description is required'),
  parameters: z.string().optional().default('{}'),
  requireApproval: z.enum(['never', 'always', 'manual']).default('never'),
  executeCode: z.string().min(1, 'Execution code is required')
});

const guardrailFormSchema = z.object({
  name: z.string().min(1, 'Guardrail name is required'),
  type: z.enum(['input', 'output']),
  validateCode: z.string().min(1, 'Validation code is required')
});

const handoffFormSchema = z.object({
  to: z.string().min(1, 'Target agent id is required'),
  conditionCode: z.string().optional().default('')
});

const agentFormSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  instructions: z.string().min(1, 'Instructions are required'),
  model: z.string().optional(),
  tools: z.array(toolFormSchema).optional().default([]),
  guardrails: z.array(guardrailFormSchema).optional().default([]),
  handoffs: z.array(handoffFormSchema).optional().default([]),
  outputType: z.string().optional().default('')
});

type AgentFormValues = z.infer<typeof agentFormSchema>;

type RunPreviewResult = {
  finalOutput?: unknown;
  interruptions?: unknown;
  traceId?: string;
};

const jsonExtensions = [json()];
const tsExtensions = [javascript({ jsx: false, typescript: true })];

export default function AgentsPage() {
  const queryClient = useQueryClient();
  const [isDialogOpen, setDialogOpen] = useState(false);
  const [previewAgent, setPreviewAgent] = useState<AgentRecord | null>(null);
  const [previewInput, setPreviewInput] = useState('');

  const methods = useForm<AgentFormValues>({
    resolver: zodResolver(agentFormSchema),
    defaultValues: {
      name: '',
      instructions: '',
      model: 'gpt-4o-mini',
      tools: [],
      guardrails: [],
      handoffs: [],
      outputType: ''
    }
  });

  const toolsFieldArray = useFieldArray({ control: methods.control, name: 'tools' });
  const guardrailsFieldArray = useFieldArray({ control: methods.control, name: 'guardrails' });
  const handoffsFieldArray = useFieldArray({ control: methods.control, name: 'handoffs' });

  const { data: agents = [], isLoading } = useQuery<AgentRecord[]>({
    queryKey: ['agents'],
    queryFn: async () => {
      const response = await fetch('/api/agents');
      if (!response.ok) {
        throw new Error('Failed to load agents');
      }
      return response.json();
    }
  });

  const createAgentMutation = useMutation({
    mutationFn: async (payload: unknown) => {
      const response = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Failed to create agent' }));
        throw new Error(error.error ?? 'Failed to create agent');
      }

      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      setDialogOpen(false);
      methods.reset({
        name: '',
        instructions: '',
        model: 'gpt-4o-mini',
        tools: [],
        guardrails: [],
        handoffs: [],
        outputType: ''
      });
    }
  });

  const runPreviewMutation = useMutation<RunPreviewResult, Error, { agentId: string; input: string }>(
    async ({ agentId, input }) => {
      const response = await fetch(`/api/agents/${agentId}/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input })
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Failed to execute agent' }));
        throw new Error(error.error ?? 'Failed to execute agent');
      }

      return response.json();
    }
  );

  const columns = useMemo<ColumnDef<AgentRecord>[]>(
    () => [
      {
        accessorKey: 'name',
        header: 'Name'
      },
      {
        accessorKey: 'model',
        header: 'Model',
        cell: ({ getValue }) => getValue<string | null>() ?? 'default'
      },
      {
        id: 'actions',
        header: 'Preview',
        cell: ({ row }) => (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setPreviewAgent(row.original);
              setPreviewInput('');
            }}
          >
            Preview Run
          </Button>
        )
      }
    ],
    []
  );

  const handleCreateAgent = methods.handleSubmit(async (values) => {
    try {
      const payload = {
        name: values.name,
        instructions: values.instructions,
        model: values.model,
        tools:
          values.tools?.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parameters: safeParseJson(tool.parameters, {}),
            requireApproval: tool.requireApproval,
            executeCode: tool.executeCode
          })) ?? [],
        guardrails:
          values.guardrails?.map((guard) => ({
            name: guard.name,
            type: guard.type,
            validateCode: guard.validateCode
          })) ?? [],
        handoffs:
          values.handoffs?.map((handoff) => ({
            to: handoff.to,
            conditionCode: handoff.conditionCode || undefined
          })) ?? [],
        outputType: values.outputType ? safeParseJson(values.outputType, undefined) : undefined
      };

      await createAgentMutation.mutateAsync(payload);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create agent';
      methods.setError('root', { type: 'manual', message });
    }
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', padding: '2rem' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700 }}>Agents</h1>
          <p style={{ color: '#64748b' }}>Manage agents, tools, guardrails, and test executions.</p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>New Agent</Button>
      </header>

      <section>
        <DataTable
          columns={columns}
          data={agents}
          emptyState={isLoading ? 'Loading agents…' : 'No agents yet.'}
        />
      </section>

      <Dialog open={isDialogOpen} onOpenChange={setDialogOpen} title="Create Agent">
        <FormProvider {...methods}>
          <form onSubmit={handleCreateAgent} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <FormField label="Name">
              <Input placeholder="Conversational Support" {...methods.register('name')} />
              <FieldError message={methods.formState.errors.name?.message} />
            </FormField>

            <FormField label="Instructions">
              <Textarea rows={5} placeholder="Provide detailed instructions." {...methods.register('instructions')} />
              <FieldError message={methods.formState.errors.instructions?.message} />
            </FormField>

            <FormField label="Model">
              <Select {...methods.register('model')}>
                <SelectOption value="gpt-4o-mini">gpt-4o-mini</SelectOption>
                <SelectOption value="gpt-4o">gpt-4o</SelectOption>
                <SelectOption value="gpt-4.1">gpt-4.1</SelectOption>
              </Select>
            </FormField>

            <Fieldset
              title="Tools"
              description="Define callable tools with JSON parameters and execution scripts."
              actions={<Button type="button" onClick={() => toolsFieldArray.append({ name: '', description: '', parameters: '{}', requireApproval: 'never', executeCode: '' })}>Add Tool</Button>}
            >
              {toolsFieldArray.fields.length === 0 ? (
                <EmptyHint>Add at least one tool to extend the agent.</EmptyHint>
              ) : (
                toolsFieldArray.fields.map((field, index) => (
                  <div key={field.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1rem' }}>
                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <FormField label="Name" style={{ flex: 1 }}>
                        <Input placeholder="search" {...methods.register(`tools.${index}.name` as const)} />
                        <FieldError message={methods.formState.errors.tools?.[index]?.name?.message} />
                      </FormField>
                      <FormField label="Require Approval" style={{ width: '220px' }}>
                        <Select {...methods.register(`tools.${index}.requireApproval` as const)}>
                          <SelectOption value="never">never</SelectOption>
                          <SelectOption value="always">always</SelectOption>
                          <SelectOption value="manual">manual</SelectOption>
                        </Select>
                      </FormField>
                    </div>
                    <FormField label="Description">
                      <Textarea rows={3} placeholder="Describe when this tool should be invoked." {...methods.register(`tools.${index}.description` as const)} />
                      <FieldError message={methods.formState.errors.tools?.[index]?.description?.message} />
                    </FormField>
                    <Controller
                      control={methods.control}
                      name={`tools.${index}.parameters` as const}
                      render={({ field }) => (
                        <FormField label="Parameters (JSON)">
                          <CodeEditor
                            value={field.value}
                            height="180px"
                            extensions={jsonExtensions}
                            onChange={(value) => field.onChange(value)}
                          />
                        </FormField>
                      )}
                    />
                    <Controller
                      control={methods.control}
                      name={`tools.${index}.executeCode` as const}
                      render={({ field }) => (
                        <FormField label="Execute Function">
                          <CodeEditor
                            value={field.value}
                            height="220px"
                            extensions={tsExtensions}
                            onChange={(value) => field.onChange(value)}
                          />
                          <FieldError message={methods.formState.errors.tools?.[index]?.executeCode?.message} />
                        </FormField>
                      )}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <Button variant="outline" type="button" onClick={() => toolsFieldArray.remove(index)}>
                        Remove Tool
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Fieldset>

            <Fieldset
              title="Guardrails"
              description="Input/output guardrails executed in parallel before or after runs."
              actions={<Button type="button" onClick={() => guardrailsFieldArray.append({ name: '', type: 'input', validateCode: '' })}>Add Guardrail</Button>}
            >
              {guardrailsFieldArray.fields.length === 0 ? (
                <EmptyHint>Specify guardrails to enforce domain constraints.</EmptyHint>
              ) : (
                guardrailsFieldArray.fields.map((field, index) => (
                  <div key={field.id} style={{ border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <FormField label="Name" style={{ flex: 1 }}>
                        <Input {...methods.register(`guardrails.${index}.name` as const)} placeholder="PII Blocker" />
                        <FieldError message={methods.formState.errors.guardrails?.[index]?.name?.message} />
                      </FormField>
                      <FormField label="Type" style={{ width: '220px' }}>
                        <Select {...methods.register(`guardrails.${index}.type` as const)}>
                          <SelectOption value="input">input</SelectOption>
                          <SelectOption value="output">output</SelectOption>
                        </Select>
                      </FormField>
                    </div>
                    <Controller
                      control={methods.control}
                      name={`guardrails.${index}.validateCode` as const}
                      render={({ field }) => (
                        <FormField label="Validate Function">
                          <CodeEditor
                            value={field.value}
                            height="200px"
                            extensions={tsExtensions}
                            onChange={(value) => field.onChange(value)}
                          />
                          <FieldError message={methods.formState.errors.guardrails?.[index]?.validateCode?.message} />
                        </FormField>
                      )}
                    />
                    <div style={{ textAlign: 'right' }}>
                      <Button variant="outline" type="button" onClick={() => guardrailsFieldArray.remove(index)}>
                        Remove Guardrail
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Fieldset>

            <Fieldset
              title="Handoffs"
              description="Define conditional delegation between agents."
              actions={<Button type="button" onClick={() => handoffsFieldArray.append({ to: '', conditionCode: '' })}>Add Handoff</Button>}
            >
              {handoffsFieldArray.fields.length === 0 ? (
                <EmptyHint>Handoffs let you transition across agents conditionally.</EmptyHint>
              ) : (
                handoffsFieldArray.fields.map((field, index) => (
                  <div key={field.id} style={{ border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <FormField label="Agent ID">
                      <Input {...methods.register(`handoffs.${index}.to` as const)} placeholder="target-agent-id" />
                      <FieldError message={methods.formState.errors.handoffs?.[index]?.to?.message} />
                    </FormField>
                    <Controller
                      control={methods.control}
                      name={`handoffs.${index}.conditionCode` as const}
                      render={({ field }) => (
                        <FormField label="Condition (TypeScript)">
                          <CodeEditor
                            value={field.value}
                            height="160px"
                            extensions={tsExtensions}
                            onChange={(value) => field.onChange(value)}
                          />
                        </FormField>
                      )}
                    />
                    <div style={{ textAlign: 'right' }}>
                      <Button variant="outline" type="button" onClick={() => handoffsFieldArray.remove(index)}>
                        Remove Handoff
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Fieldset>

            <Controller
              control={methods.control}
              name="outputType"
              render={({ field }) => (
                <FormField
                  label="Output Type (Zod schema JSON)"
                  description="Optional JSON schema describing the agent output."
                >
                  <CodeEditor
                    value={field.value}
                    height="200px"
                    extensions={jsonExtensions}
                    onChange={(value) => field.onChange(value)}
                  />
                </FormField>
              )}
            />

            {methods.formState.errors.root?.message ? (
              <div style={{ color: '#b91c1c', fontSize: '0.95rem' }}>{methods.formState.errors.root.message}</div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createAgentMutation.isPending}>
                {createAgentMutation.isPending ? 'Creating…' : 'Create Agent'}
              </Button>
            </div>
          </form>
        </FormProvider>
      </Dialog>

      <Dialog
        open={Boolean(previewAgent)}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewAgent(null);
            setPreviewInput('');
            runPreviewMutation.reset();
          }
        }}
        title={previewAgent ? `Preview: ${previewAgent.name}` : undefined}
      >
        {previewAgent ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <Textarea
              rows={4}
              placeholder="Enter JSON input payload"
              value={previewInput}
              onChange={(event) => setPreviewInput(event.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <Button
                type="button"
                onClick={() =>
                  runPreviewMutation.mutate({ agentId: previewAgent.id, input: previewInput || '' })
                }
                disabled={runPreviewMutation.isPending}
              >
                {runPreviewMutation.isPending ? 'Running…' : 'Run Agent'}
              </Button>
            </div>
            <div style={{ maxHeight: '320px', overflow: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1rem' }}>
              {runPreviewMutation.isLoading ? (
                <span>Executing preview…</span>
              ) : runPreviewMutation.isError ? (
                <span style={{ color: '#b91c1c' }}>{runPreviewMutation.error.message}</span>
              ) : runPreviewMutation.data ? (
                <JSONTree data={runPreviewMutation.data} hideRoot theme="threezerotwofour" shouldExpandNode={() => true} />
              ) : (
                <span style={{ color: '#64748b' }}>Execution output will appear here.</span>
              )}
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

function safeParseJson<T>(value: string | undefined, fallback: T): T {
  if (!value || value.trim().length === 0) {
    return fallback;
  }

  try {
    return JSON.parse(value) as T;
  } catch (error) {
    throw new Error('JSON parsing failed. Please verify the JSON format.');
  }
}

interface FormFieldProps {
  label: string;
  children: React.ReactNode;
  description?: string;
  style?: React.CSSProperties;
}

function FormField({ label, description, children, style }: FormFieldProps) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', ...style }}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      {description ? <span style={{ color: '#64748b', fontSize: '0.9rem' }}>{description}</span> : null}
      {children}
    </label>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return <span style={{ color: '#b91c1c', fontSize: '0.85rem' }}>{message}</span>;
}

interface FieldsetProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

function Fieldset({ title, description, actions, children }: FieldsetProps) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderTop: '1px solid #e2e8f0', paddingTop: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ fontSize: '1.05rem', fontWeight: 600 }}>{title}</h3>
          {description ? <p style={{ color: '#64748b', marginTop: '0.25rem' }}>{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function EmptyHint({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: '0.75rem', color: '#94a3b8' }}>{children}</div>;
}
