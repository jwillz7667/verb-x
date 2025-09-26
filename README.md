# AI Agents Dashboard Monorepo

Welcome, fellow architect. This TurboRepo workspace scaffolds the AI Agents Dashboard platform, aligning frontend, backend, and shared libraries for rapid iteration.

## Workspace Structure

- `frontend` — Next.js application (App Router) UI/UX.
- `backend` — NestJS services for agent orchestration.
- `packages/shared` — Cross-cutting TypeScript utilities, schemas, and types.

## Build Pipelines

```mermaid:disable-run
flowchart TD
  subgraph Monorepo
    Root[turbo.json]
    Frontend[frontend]
    Backend[backend]
    Shared[packages/shared]
  end

  Root --> Frontend
  Root --> Backend
  Shared --> Frontend
  Shared --> Backend
```

## Getting Started

1. Install pnpm 9: `corepack enable && corepack prepare pnpm@9.0.0 --activate`
2. Install dependencies: `pnpm install --strict-peer-dependencies`
3. Run development mode: `pnpm dev`

Turbo remote caching is enabled with signature verification for reproducible, hermetic builds.

## Deployment

- **Frontend (Vercel)**: configure `VERCEL_TOKEN`, `ORG_ID`, and `PROJECT_ID` secrets. The CI workflow deploys `frontend/` on pushes to `main` with custom domain rewrites defined in `apps/frontend/vercel.json`.
- **Backend (Cloud Run)**: authenticate via an IAM service account with the minimal `Cloud Run Admin` + `Artifact Registry Writer` roles. Deploy using `gcloud run deploy backend --image gcr.io/<project>/backend` layered with `/readyz` health checks and autoscaling bounds (0–100 instances, 1 vCPU, 512 MiB).
- **Config**: set `BACKEND_API_URL` for the frontend and the backend secrets (`DATABASE_URL`, `JWT_SECRET`, OpenAI/Supabase keys) via Secret Manager.

## Local Mocks

When `NODE_ENV=test`, you can mock external SDKs by importing helpers under `src/mocks`:

```ts
jest.mock('@openai/agents', () => require('../../src/mocks/openai'));
jest.mock('twilio', () => require('../../src/mocks/twilio').default);
```

These stubs keep deterministic outputs for OpenAI agents and Twilio voice streams.

## Troubleshooting

- **Invalid OpenAI API key**: ensure the encrypted key passes the Prisma extension—most failures stem from mismatched passphrases during decrypt.
- **Realtime voice socket stalls**: confirm the `/api/v1/dashboard/voice/twilio` endpoint returns stored credentials and that Twilio webhooks hit `/twilio/inbound` with a valid signature.
- **Workflow schema errors**: the backend enforces acyclic graphs; review the returned component IDs when a `Workflow contains cyclic handoffs` error surfaces.

## API Contract & Observability

- Backend HTTP routes are versioned under the `/api/v1` prefix. Update `BACKEND_API_URL` to the backend origin (the prefix is appended automatically by the frontend API routes).
- Interactive OpenAPI/Swagger documentation is exposed at `http://localhost:3001/docs` (or your deployed backend host) and reflects the live `v1` contract.
- Voice/Twilio, agent, workflow, and tracing endpoints surface structured JSON responses suitable for telemetry dashboards; pino logging and OpenTelemetry tracing remain enabled by default.
