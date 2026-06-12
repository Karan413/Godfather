# GodFather

Real estate sales & marketing automation platform (internal operating system for a
mandate-based real estate sales company). Product plan: `PLAN.md`. Setup: `SETUP.md`.

## Conventions

- Runtime: Bun only (never npm/npx/node). TypeScript everywhere.
- One Hono monolith in `src/`, React/Vite SPA in `client/`, Postgres + Drizzle,
  pg-boss for jobs (no Redis).
- Lead lifecycle rules live in `src/domain/leadStateMachine.ts` — the server is the
  enforcer; UI mirrors it. Never bypass `canTransition`.
- All lead creation goes through `intakeLead()` in `src/domain/leadIntake.ts` —
  never insert into `leads` directly.
- AI features quote ONLY from curated `projects.knowledge` — never invent prices.
- Verify with `bun run typecheck`, `bun test`, and `cd client; bun run build`.
