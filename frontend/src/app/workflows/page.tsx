'use client';

import { createContext, useCallback, useContext, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  MarkerType,
  MiniMap,
  ReactFlowProvider,
  addEdge,
  getBezierPath,
  useEdgesState,
  useNodesState,
  useReactFlow
} from 'reactflow';
import type {
  Connection,
  EdgeChange,
  EdgeProps,
  Node,
  NodeProps,
  NodeTypes,
  EdgeTypes
} from 'reactflow';
import 'reactflow/dist/style.css';

import { useMutation, useQuery } from '@tanstack/react-query';
import { javascript } from '@codemirror/lang-javascript';
import JSONTree from 'react-json-tree';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { CodeEditor } from '@/components/code-editor';

interface AgentRecord {
  id: string;
  name: string;
  model?: string | null;
  instructions: string;
  tools?: Array<{ name: string }>;
}

type WorkflowNodeData = {
  agentId: string;
  name: string;
  model?: string | null;
  instructions: string;
  toolCount: number;
};

type WorkflowNode = Node<WorkflowNodeData>;

type ConditionEdgeData = {
  label?: string;
};

type WorkflowEdge = Edge<ConditionEdgeData>;

type WorkflowGraphPayload = {
  nodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: WorkflowNodeData;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    data?: { condition?: string };
  }>;
};

const EdgeEditContext = createContext<(edgeId: string) => void>(() => undefined);

const tsExtensions = [javascript({ jsx: false, typescript: true })];

function AgentNode({ data }: NodeProps<WorkflowNodeData>) {
  return (
    <Card
      style={{
        minWidth: '200px',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.5rem'
      }}
    >
      <div>
        <h3 style={{ fontSize: '1rem', fontWeight: 600 }}>{data.name}</h3>
        <p style={{ color: '#64748b', fontSize: '0.85rem' }}>{data.model ?? 'default-model'}</p>
      </div>
      <p style={{ fontSize: '0.85rem', color: '#475569', lineHeight: 1.35 }}>
        {data.instructions.slice(0, 120)}{data.instructions.length > 120 ? '…' : ''}
      </p>
      <span style={{ fontSize: '0.75rem', fontWeight: 500, color: '#2563eb' }}>
        {data.toolCount} tool{data.toolCount === 1 ? '' : 's'}
      </span>
    </Card>
  );
}

function ConditionEdge(edgeProps: EdgeProps<ConditionEdgeData>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, style, data, selected } = edgeProps;
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition
  });

  const onEditEdge = useContext(EdgeEditContext);
  const label = data?.label?.trim();
  const preview = label ? `${label.slice(0, 32)}${label.length > 32 ? '…' : ''}` : 'Set condition';

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: selected ? '#2563eb' : '#1e293b',
          strokeWidth: 2,
          ...style
        }}
      />
      <EdgeLabelRenderer>
        <button
          type="button"
          onClick={() => onEditEdge(id)}
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%)`,
            left: `${labelX}px`,
            top: `${labelY}px`,
            background: '#0f172a',
            color: '#f8fafc',
            borderRadius: '0.5rem',
            border: 'none',
            padding: '0.35rem 0.85rem',
            boxShadow: '0 10px 20px rgba(15, 23, 42, 0.25)',
            cursor: 'pointer',
            fontSize: '0.75rem',
            fontWeight: 600
          }}
        >
          {preview}
        </button>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes: NodeTypes = {
  agent: AgentNode
};

const edgeTypes: EdgeTypes = {
  condition: ConditionEdge
};

function WorkflowsCanvas() {
  const flowWrapperRef = useRef<HTMLDivElement>(null);
  const reactFlowInstance = useReactFlow<WorkflowNode, WorkflowEdge>();

  const { data: agents = [], isLoading: isLoadingAgents, error: agentsError } = useQuery<AgentRecord[]>({
    queryKey: ['agents'],
    queryFn: async () => {
      const response = await fetch('/api/agents');
      if (!response.ok) {
        throw new Error('Unable to load agents');
      }
      return response.json();
    }
  });

  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowNode>([]);
  const [edges, setEdges, onEdgesChangeBase] = useEdgesState<WorkflowEdge>([]);
  const [edgeDialog, setEdgeDialog] = useState<{ id: string; value: string } | null>(null);
  const [activeWorkflowId, setActiveWorkflowId] = useState<string | null>(null);
  const [runInput, setRunInput] = useState('');
  const [runResult, setRunResult] = useState<unknown>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const saveWorkflowMutation = useMutation<{ id: string }, Error, WorkflowGraphPayload>({
    mutationFn: async (graph) => {
      const response = await fetch('/api/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(graph)
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({ error: 'Failed to save workflow' }));
        throw new Error(errorBody.error ?? 'Failed to save workflow');
      }

      return response.json();
    },
    onSuccess: (payload) => {
      if (payload.id) {
        setActiveWorkflowId(payload.id);
      }
    }
  });

  const executeWorkflowMutation = useMutation<unknown, Error, { workflowId: string; input: string }>(
    async ({ workflowId, input }) => {
      const response = await fetch('/api/workflows/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflowId, input })
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => ({ error: 'Workflow execution failed' }));
        throw new Error(errorBody.error ?? 'Workflow execution failed');
      }

      return response.json();
    },
    {
      onSuccess: (payload) => {
        setRunError(null);
        setRunResult(payload);
      },
      onError: (error) => {
        setRunResult(null);
        setRunError(error.message);
      }
    }
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<WorkflowEdge>[]) => {
      onEdgesChangeBase(changes);
    },
    [onEdgesChangeBase]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) {
        return;
      }

      const edgeId = `edge-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
      const newEdge: WorkflowEdge = {
        id: edgeId,
        type: 'condition',
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
        markerEnd: { type: MarkerType.ArrowClosed },
        data: { label: '' }
      };

      setEdges((current) => addEdge(newEdge, current));
    },
    [setEdges]
  );

  const handleAgentDragStart = useCallback((event: React.DragEvent<HTMLDivElement>, agent: AgentRecord) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(agent));
    event.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const raw = event.dataTransfer.getData('application/reactflow');
      if (!raw) {
        return;
      }

      const agent: AgentRecord = JSON.parse(raw);
      const bounds = flowWrapperRef.current?.getBoundingClientRect();
      if (!bounds) {
        return;
      }

      const position = reactFlowInstance.project({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top
      });

      const nodeId = `node-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
      const newNode: WorkflowNode = {
        id: nodeId,
        type: 'agent',
        position,
        data: {
          agentId: agent.id,
          name: agent.name,
          model: agent.model ?? 'gpt-4o',
          instructions: agent.instructions,
          toolCount: agent.tools?.length ?? 0
        }
      };

      setNodes((current) => [...current, newNode]);
    },
    [reactFlowInstance, setNodes]
  );

  const handleOpenEdgeDialog = useCallback(
    (edgeId: string) => {
      const targetEdge = edges.find((edge) => edge.id === edgeId);
      setEdgeDialog({ id: edgeId, value: targetEdge?.data?.label ?? '' });
    },
    [edges]
  );

  const handleEdgeDialogCommit = useCallback(() => {
    if (!edgeDialog) {
      return;
    }

    setEdges((current) =>
      current.map((edge) =>
        edge.id === edgeDialog.id
          ? {
              ...edge,
              data: { ...edge.data, label: edgeDialog.value }
            }
          : edge
      )
    );

    setEdgeDialog(null);
  }, [edgeDialog, setEdges]);

  const handleEdgeDialogClose = useCallback(() => {
    setEdgeDialog(null);
  }, []);

  const handleSaveWorkflow = useCallback(() => {
    const payload: WorkflowGraphPayload = {
      nodes: nodes.map((node) => ({
        id: node.id,
        type: node.type ?? 'agent',
        position: node.position,
        data: node.data
      })),
      edges: edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        data: edge.data?.label ? { condition: edge.data.label } : undefined
      }))
    };

    saveWorkflowMutation.mutate(payload);
  }, [edges, nodes, saveWorkflowMutation]);

  const handleRunWorkflow = useCallback(() => {
    if (!activeWorkflowId) {
      setRunError('Save the workflow before executing it.');
      return;
    }

    setRunError(null);
    executeWorkflowMutation.mutate({ workflowId: activeWorkflowId, input: runInput });
  }, [activeWorkflowId, executeWorkflowMutation, runInput]);

  const handleFitView = useCallback(() => {
    reactFlowInstance.fitView({ padding: 0.2, includeHiddenNodes: true });
  }, [reactFlowInstance]);

  return (
    <main
      style={{
        display: 'grid',
        gridTemplateColumns: '320px 1fr',
        gap: '1.5rem',
        height: 'calc(100vh - 120px)',
        padding: '2rem',
        alignItems: 'flex-start'
      }}
    >
      <aside
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
          border: '1px solid #e2e8f0',
          borderRadius: '1rem',
          padding: '1.25rem',
          backgroundColor: '#ffffff',
          minHeight: '480px',
          overflow: 'auto'
        }}
      >
        <header style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <h1 style={{ fontSize: '1.35rem', fontWeight: 700 }}>Agents Library</h1>
          <p style={{ color: '#64748b', fontSize: '0.9rem' }}>
            Drag agents onto the canvas to compose delegation workflows.
          </p>
        </header>
        {isLoadingAgents ? (
          <span style={{ color: '#94a3b8', fontSize: '0.9rem' }}>Loading agents…</span>
        ) : agentsError ? (
          <span style={{ color: '#b91c1c', fontSize: '0.9rem' }}>
            {(agentsError as Error).message}
          </span>
        ) : agents.length === 0 ? (
          <span style={{ color: '#94a3b8', fontSize: '0.9rem' }}>No agents configured yet.</span>
        ) : (
          agents.map((agent) => (
            <Card
              key={agent.id}
              draggable
              onDragStart={(event) => handleAgentDragStart(event, agent)}
              style={{ cursor: 'grab', userSelect: 'none' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                <strong style={{ fontSize: '1rem' }}>{agent.name}</strong>
                <span style={{ color: '#64748b', fontSize: '0.85rem' }}>{agent.model ?? 'default-model'}</span>
                <p style={{ color: '#475569', fontSize: '0.85rem', lineHeight: 1.35 }}>
                  {agent.instructions.slice(0, 90)}{agent.instructions.length > 90 ? '…' : ''}
                </p>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#2563eb' }}>
                  {(agent.tools?.length ?? 0)} tool{(agent.tools?.length ?? 0) === 1 ? '' : 's'}
                </span>
              </div>
            </Card>
          ))
        )}
      </aside>
      <section style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', minHeight: '480px' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Workflow Designer</h2>
            <p style={{ color: '#94a3b8', fontSize: '0.9rem' }}>
              Connect agents with conditional handoffs and execute end-to-end chains.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <Button variant="outline" onClick={handleFitView}>
              Fit View
            </Button>
            <Button onClick={handleSaveWorkflow} disabled={saveWorkflowMutation.isPending}>
              {saveWorkflowMutation.isPending ? 'Saving…' : 'Save Workflow'}
            </Button>
          </div>
        </header>
        <div
          ref={flowWrapperRef}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          style={{
            flex: 1,
            minHeight: '520px',
            border: '1px solid #e2e8f0',
            borderRadius: '1rem',
            overflow: 'hidden'
          }}
        >
          <EdgeEditContext.Provider value={handleOpenEdgeDialog}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              panOnScroll
              minZoom={0.2}
              maxZoom={1.5}
            >
              <Background gap={24} color="#e2e8f0" size={1} />
              <MiniMap zoomable pannable />
              <Controls position="bottom-left" showInteractive={false} />
            </ReactFlow>
          </EdgeEditContext.Provider>
        </div>
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) 280px',
            gap: '1rem'
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <span style={{ fontWeight: 600 }}>Execution Input</span>
              <Textarea
                rows={4}
                placeholder="Provide workflow input payload (JSON or natural language)."
                value={runInput}
                onChange={(event) => setRunInput(event.target.value)}
              />
            </label>
            {runError ? <span style={{ color: '#b91c1c', fontSize: '0.9rem' }}>{runError}</span> : null}
            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <Button
                onClick={handleRunWorkflow}
                disabled={executeWorkflowMutation.isPending}
              >
                {executeWorkflowMutation.isPending ? 'Executing…' : 'Execute Workflow'}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setRunResult(null);
                  setRunError(null);
                }}
              >
                Clear Output
              </Button>
            </div>
          </div>
          <Card style={{ maxHeight: '220px', overflow: 'auto' }}>
            <strong style={{ fontSize: '0.95rem' }}>Workflow Metadata</strong>
            <dl style={{ marginTop: '0.75rem', display: 'grid', rowGap: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                <dt style={{ color: '#475569' }}>Nodes</dt>
                <dd>{nodes.length}</dd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                <dt style={{ color: '#475569' }}>Edges</dt>
                <dd>{edges.length}</dd>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem' }}>
                <dt style={{ color: '#475569' }}>Workflow ID</dt>
                <dd>{activeWorkflowId ?? 'unsaved'}</dd>
              </div>
            </dl>
          </Card>
        </section>
        <section>
          <Card style={{ maxHeight: '320px', overflow: 'auto' }}>
            <strong style={{ fontSize: '0.95rem' }}>Execution Result</strong>
            <div style={{ marginTop: '0.75rem' }}>
              {executeWorkflowMutation.isPending ? (
                <span style={{ color: '#94a3b8' }}>Running workflow…</span>
              ) : runResult ? (
                <JSONTree data={runResult} hideRoot theme="threezerotwofour" shouldExpandNode={() => true} />
              ) : (
                <span style={{ color: '#94a3b8' }}>Run output will appear here.</span>
              )}
            </div>
          </Card>
        </section>
      </section>

      <Dialog
        open={Boolean(edgeDialog)}
        onOpenChange={(open) => {
          if (!open) {
            handleEdgeDialogClose();
          }
        }}
        title={edgeDialog ? 'Edit Handoff Condition' : undefined}
      >
        {edgeDialog ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ color: '#475569', fontSize: '0.9rem' }}>
              Provide a TypeScript predicate that determines whether the handoff should occur.
            </p>
            <CodeEditor
              value={edgeDialog.value}
              onChange={(value) => setEdgeDialog((current) => (current ? { ...current, value } : current))}
              height="220px"
              extensions={tsExtensions}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <Button variant="outline" type="button" onClick={handleEdgeDialogClose}>
                Cancel
              </Button>
              <Button type="button" onClick={handleEdgeDialogCommit}>
                Save
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </main>
  );
}

export default function WorkflowsPage() {
  return (
    <ReactFlowProvider>
      <WorkflowsCanvas />
    </ReactFlowProvider>
  );
}
