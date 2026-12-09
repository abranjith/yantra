# Contributing

## Monorepo Workflow

- Use pnpm only.
- Install dependencies from repository root.
- Do not run `npm install` inside workspace packages.
- Run `pnpm lint`, `pnpm typecheck`, and `pnpm test` before opening a PR.

## Architectural Boundaries

ESLint and boundary suites enforce the hard boundaries in [eslint.config.js](eslint.config.js):

- `packages/core` must not import `@yantra/agent`.
- `@earendil-works/pi-coding-agent` imports are allowed only in `packages/agent/src/adapters/pi/`.
- The deleted task-shaped client scaffold cannot be reintroduced. Its paths and symbols are checked by `packages/agent/tests/boundaries/forbidden.spec.ts` on every test run.

Boundary fixtures live under `src/_lint-fixtures` and the checks run in the core and agent boundary suites. To intentionally amend the forbidden list, update the governing plan and `.spec-lite/memory.md` first, then make the matching change in `packages/agent/tests/boundaries/forbidden.ts` with its verification coverage.

## TypeScript Baseline

- Extend [tsconfig.base.json](tsconfig.base.json) for all new packages.
- Keep strict mode enabled.
- Use ESM-only output.

## Test Tags

- Use `@no-llm` in describe titles for tests that must pass in all provider modes.
- Use `itRequiresLlm` from `@yantra/test-helpers` only for LLM-required tests.
- Keep critical spine tests `@no-llm`.

## App UI Conformance

The app's screens follow the approved design canvas, Interface Study 02. A UI change is not done until
its screenshots have been compared with the matching Study 02 artboard. Unit, axe and parity tests
passing is not visual evidence.

`e2e/app-conformance.spec.ts` renders every screen Study 02 draws from the real app:

1. It seeds a sandboxed `YANTRA_HOME` with the Study 02 example data (`e2e/app-conformance/seed.ts`).
   The seeders in `e2e/fixtures/app-home.ts` validate each run document against its protocol schema
   and register schedules, preferences and credential references through the real CLI. It
   registers two models for the goal bar's model choice: `anthropic/claude-haiku-4-5`, selected
   with `yantra model default`, its key read from `YANTRA_CONFORMANCE_MODEL_KEY`, which the
   harness sets for the host (the host's model list checks the environment and the OS keychain,
   never the in-memory one); and `ollama/llama3.1:8b`, with no key.
2. It starts the app host the way `yantra ui` does, with an in-memory keychain that holds account
   names only, so your own keychain never appears in a screenshot.
3. For each theme and each route in `e2e/app-conformance/routes.ts`, it opens the route at 1440×900,
   runs axe, and writes `e2e/app-conformance/.out/<route>--<theme>.png`. The route table names the
   artboard each route is compared against. An artboard may have more than one route when it
   draws a state that needs an action: `mission-model-open` is Main with the model menu open.

Run it after `pnpm build`:

```bash
cd e2e && npx vitest run app-conformance.spec.ts
```

Then open both theme PNGs for each route you changed and compare them with the artboard: layout,
hierarchy, copy, states and signal colors. Record any intentional difference in the task notes.

Elapsed times and relative dates are marked `data-volatile` in the app, and the harness blanks
them, so screenshots do not change with the clock. Some text changes between runs without the UI
changing: dated run IDs, timestamps, the sandbox path, the host PID and the browser version. The
harness paints it transparent with the patterns in `e2e/app-conformance/volatile.ts`. Where a part's
position follows the calendar (the week strip's entries), the route lists it under `hidden`.
Before adding a new kind of run-varying text to a screen, add its pattern and a test in
`volatile.spec.ts`.

Pixel baselines live in `e2e/app-conformance/baselines/linux/`. Linux CI compares against them, and a
missing or changed baseline fails there. Other platforms capture and run axe but skip the pixel
comparison. When the Linux job fails, CI uploads `e2e/app-conformance/.out/` as the
`app-conformance-<os>-<provider>` artifact. Download it from two ubuntu jobs and check that the
images agree (byte-identical, or well under the 0.1% limit); a difference means some run-varying
text is not masked yet. Review the images against Study 02, then commit the correct `.actual.png`
files to the baseline folder without the `.actual` suffix. To write baselines
for the current platform instead of comparing:

```bash
cd e2e && UPDATE_APP_BASELINES=1 npx vitest run app-conformance.spec.ts
```

## Formatting And Pre-Commit

- Prettier config lives in [.prettierrc](.prettierrc).
- Lefthook runs `lint-staged` on pre-commit via [lefthook.yml](lefthook.yml).
- Emergency bypass is possible with `git commit --no-verify`, but avoid it unless necessary.

## Adding A New Package

1. Create `package.json`, `tsconfig.json`, `tsconfig.build.json`, and `vitest.config.ts`.
2. Add source and smoke test under `src/`.
3. Add workspace reference in [tsconfig.json](tsconfig.json).
4. Ensure package path matches [pnpm-workspace.yaml](pnpm-workspace.yaml).
5. Add or update README entries if user-facing.

## Commits

Conventional Commits are recommended but not enforced for MVP.
