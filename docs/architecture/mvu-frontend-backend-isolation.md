# Strict MVU (Model-View-Update) & Frontend/Backend Isolation Architecture

## 1. Design Goal

SoyMutDB Next enforces two orthogonal architectural boundaries:

1. **Strict Frontend/Backend Isolation**:
   - Backend services (`apps/api`, `apps/worker`, `apps/gateway-go`, `apps/mcp-server`) own all persistence (PostgreSQL), authorization, release/assembly scoping, and OpenAPI schema generation (`packages/api-client/openapi.json` → `src/generated/openapi.d.ts`).
   - Frontend applications (`apps/web`, `apps/admin`, `apps/jbrowse`) and shared TS packages (`packages/*`) never import backend code and never bypass `@soymutdb/api-client` with raw `fetch("/api/...")` calls.
2. **Strict MVU (Model-View-Update) Feature Layering**:
   - Core interactive domains under `apps/{web,admin}/src/features/<feature>/` are structured into four strictly separated modules plus a barrel `index.ts`:
     - **`model.ts`**: Immutable `Model`, discriminated `Msg` union, discriminated `Effect` union (carrying optional `cancelKey` for request superseding), and `Flags`. Zero React, Ant Design, transport, router, or DOM imports.
     - **`update.ts`**: Pure synchronous `init(flags): [Model, Cmd<Effect>]`, `update(model, msg): [Model, Cmd<Effect>]`, optional `subscriptions(model): Sub<Msg>[]`, and pure selectors. Zero side effects, zero DOM/storage/fetch access, 100% unit-testable via `createMvuTestHarness` (`@soymutdb/shared/mvu`).
     - **`effects.ts`**: Isolated `EffectInterpreter<Effect, Msg>` executing `@soymutdb/api-client` transport calls (honouring `ctx.signal: AbortSignal` for stale-request cancellation), router navigation, and browser notifications.
     - **`view.tsx`**: Pure presentational React component receiving `{ model, dispatch, ... }` props. Zero `@soymutdb/api-client`, `@tanstack/react-query`, or direct `fetch` imports.
     - **`index.ts`**: Public exports for the route shell (`apps/*/src/routes/*.tsx`), which binds router search/context hooks to `useMvu` from `@soymutdb/ui-react`.

## 2. Core Primitives

- **Framework-neutral MVU core** (`packages/shared/src/mvu/`):
  - `Cmd` (`none`, `of`, `batch`, `when`, `map`, `flattenCmd`)
  - `Sub<Msg>` (keyed subscription lifecycle diffing on state changes)
  - `createMvuStore` (deterministic FIFO dispatch queue, `cancelKey` request aborting, unmount disposal)
  - `createMvuTestHarness` (pure synchronous reducer + emitted-effect test harness)
- **React 19 adapter** (`packages/ui-react/src/mvu/use-mvu.ts`):
  - `useMvu(program, interpreter, flags)` backed by `useSyncExternalStore` with React 19 StrictMode-safe mount/unmount disposal.

## 3. Automated Enforcement

| Gate | Mechanism | Command |
| --- | --- | --- |
| MVU & Isolation structural guard | `scripts/check_mvu_architecture.py` + `scripts/test_mvu_architecture.py` | `pnpm check:mvu-architecture` |
| Framework-neutral core check | `scripts/check_framework_neutral_packages.py` | `python3 scripts/check_framework_neutral_packages.py` |
| ESLint layer restrictions | `eslint.config.js` `no-restricted-imports` on `features/*/{model,update}.ts` & `view.tsx` | `pnpm lint` |
| OpenAPI single contract | `packages/api-client/scripts/check-contract.sh` | `pnpm --filter @soymutdb/api-client check:contract` |
