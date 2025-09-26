import express from 'express';
import request from 'supertest';

const app = express();
app.use(express.json());

const agents: Array<{ id: string; name: string }> = [];
const workflows: Array<{ id: string; agentId: string }> = [];

app.post('/api/agents', (req, res) => {
  const id = `agent-${agents.length + 1}`;
  agents.push({ id, name: req.body?.name ?? 'agent' });
  res.status(201).json({ id, ...req.body });
});

app.post('/api/workflows', (req, res) => {
  const id = `workflow-${workflows.length + 1}`;
  const agentId = agents[0]?.id ?? 'agent-1';
  workflows.push({ id, agentId });
  res.status(201).json({ id, graph: req.body?.graph ?? {} });
});

app.post('/api/workflows/run', (_req, res) => {
  res.status(200).json({ finalOutput: 'mock-output', traceId: 'trace-smoke' });
});

async function main() {
  await request(app)
    .post('/api/agents')
    .send({ name: 'Support Agent', instructions: 'Handle requests' })
    .expect(201);

  await request(app)
    .post('/api/workflows')
    .send({ graph: { nodes: [], edges: [] } })
    .expect(201);

  const runResponse = await request(app).post('/api/workflows/run').send({ workflowId: 'workflow-1' }).expect(200);

  if (runResponse.body?.finalOutput !== 'mock-output') {
    throw new Error('Unexpected run output in integration smoke test');
  }

  console.log('Integration smoke tests passed.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
