# Architecture Decision Records

## ADR-0001: Repository foundation

- **Status:** Accepted
- **Date:** 2026-09-06
- **Decision:** Start `ai.2027` as an independent repository with separate directories for implementation, tests, configuration, prompts, and documentation.
- **Rationale:** The project is expected to evolve toward AI/agent work. Keeping prompts and skills separate from executable code supports review, reuse, and safer changes.
- **Consequences:** The concrete runtime stack remains intentionally undecided until the first implementation is added. New stack choices should be recorded here as additional ADRs.

## ADR-0002: TypeScript, Zod, and Vitest for core contracts and validation

- **Status:** Accepted
- **Date:** 2026-12-03
- **Decision:** Implement `ai.2027` in strict ES2022 TypeScript on Node.js 20+, using `zod` for runtime boundary validation (`Decision`, `Tool` inputs, and non-secret `RuntimeConfig`) and `vitest` for fast unit and integration testing.
- **Rationale:** AI agent outputs and tool inputs cross untrusted runtime boundaries where compile-time types alone are insufficient. Pairing `tsc --noEmit --strict` with Zod schemas guarantees both static safety and runtime rejection of malformed decisions or tool arguments.
- **Consequences:** All public boundary contracts (`Decision`, `Tool.inputSchema`, `RuntimeConfig`) validate untrusted data via Zod before execution. CI runs structural lint, strict type-checking, and Vitest suites on every push and pull request.

## ADR-0003: Layered separation between pure core, adapters, and runtime runner

- **Status:** Accepted
- **Date:** 2026-12-03
- **Decision:** Keep `src/core/` free of I/O and vendor SDKs, isolate model/prompt/filesystem integrations in `src/adapters/`, coordinate multi-step lifecycle execution in `src/runtime/TaskRunner`, and enforce these import boundaries automatically via `scripts/lint.mjs`.
- **Rationale:** Allowing agents to invoke tools directly or allowing provider-specific code inside core types erodes auditability, approval checkpoints, and deterministic testing. Routing every agent output through `Orchestrator.handleDecision` and every status change through `transition()` preserves a verifiable execution trail (`Execution`, `Verification`, `Evidence`, and `TaskStatusChangedEvent`).
- **Consequences:** External model transports implement the narrow `ModelClient` interface in `src/adapters/model-agent.ts`. Prompt changes require a versioned `prompts/v<N>/` directory with an accompanying `.eval.json` fixture, verified in CI by `npm run lint` and `npm test`.

## ADR-0004: Zero-cost GitHub-native inference, supply-chain security, and cloud devcontainers

- **Status:** Accepted
- **Date:** 2026-12-03
- **Decision:** Leverage free public-repository capabilities on GitHub as the default operational backbone: `HttpChatModelClient` / `createGitHubModelsClient` for zero-cost `GITHUB_TOKEN` inference via GitHub Models, `.devcontainer/devcontainer.json` for free GitHub Codespaces, grouped Dependabot updates targeting `dev`, structured YAML Issue Forms, `SECURITY.md`, and automated CI/security workflows.
- **Rationale:** Keeping `src/core/` vendor-neutral while providing a zero-dependency native `fetch` adapter in `src/adapters/http-model-client.ts` lets contributors run real agent evaluations and security checks on GitHub infrastructure at zero recurring cost.
- **Consequences:** Live model execution remains opt-in (`RUN_LIVE_GITHUB_MODELS=1`) so standard `npm test` runs offline and deterministically on every pull request.
