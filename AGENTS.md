# Repository Guidelines

## Project Structure & Module Organization
- `backend/`: NestJS services under `src/`, Prisma schema in `prisma/`, and integration specs in `test/`.
- `frontend/`: Next.js App Router pages live in `app/`; colocate components with their stories and tests.
- `packages/shared/`: Cross-cutting types, Zod schemas, and crypto utilities shipped via the `@project/shared` alias.
- `pnpm-workspace.yaml`, `turbo.json`, and `tsconfig.base.json` coordinate the monorepo.

## Build, Test, and Development Commands
- `pnpm install --strict-peer-dependencies`: One-time dependency install (use `corepack enable` first).
- `pnpm dev`: Launches the full workspace watch mode for backend and frontend.
- `pnpm --filter backend start:dev`: Runs only the NestJS API in watch mode.
- `pnpm build` / `pnpm --filter backend build`: Produce production bundles for the entire repo or just the API.
- `pnpm lint`, `pnpm test`, `pnpm --filter backend test:cov`: Lint, run Jest suites, and enforce the 80% coverage gate (reports in `backend/coverage`).

## Coding Style & Naming Conventions
- TypeScript-first with two-space indentation, 100-character lines, single quotes, semicolons, and trailing commas (see `packages/shared/prettier.config.js`).
- ESLint (`packages/shared/eslint.config.js`) enforces consistent type-only imports, unused-value bans, and security checks; keep the tree clean before pushing.
- NestJS filenames follow `*.module.ts`, `*.service.ts`, and `*.controller.ts`; export helpers explicitly from shared packages.

## Testing Guidelines
- Jest drives backend testing (config in `backend/jest.config.ts`), with unit specs placed beside source modules and integration specs under `backend/test/`.
- Maintain ≥80% coverage via `pnpm --filter backend test:cov`; address gaps before merging.
- Include edge cases such as network failures, authorization guards, and Prisma errors in new suites.

## Commit & Pull Request Guidelines
- Use conventional commits (e.g., `feat: add redis rate limits`) with short, imperative subjects.
- Each PR should link the driving issue, summarize behavioral changes, list validation commands, and call out schema or environment updates.
- Attach representative screenshots, traces, or API payloads when UI or response formats change.

## Security & Configuration Tips
- Configure env vars to satisfy `backend/src/config/validation.ts` before running `pnpm dev`.
- Store secrets in `.env.local` files; never commit credentials.
- Telemetry (OTEL, Sentry) is opt-in—only set related env vars when deploying to secured environments.
