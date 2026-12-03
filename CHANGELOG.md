# Changelog

All notable changes to this project will be documented in this file.

The project follows [Semantic Versioning](https://semver.org/) where releases are published.

## [Unreleased]

### Added

- Core domain contracts (`Task`, `Plan`, `Execution`, `Approval`, `Verification`, `Result`, `Evidence`), immutable lifecycle state machine with optimistic concurrency (`transition`), `Tool` validation, `Agent` / `Decision` contracts, `DeterministicAgent`, and hardened `Orchestrator.handleDecision` execution boundary (`src/core/`).
- Public module barrels (`src/core/index.ts`, `src/index.ts`) that keep `orchestrator.internal.ts` encapsulated.
- Provider-neutral adapter layer (`src/adapters/`): `loadVersionedPrompt` with SHA-256 prompt URI digests, `ModelDecisionAgent` backed by a narrow `ModelClient` interface, and sandboxed repository workspace tools (`repo.list_files`, `repo.read_file`, `repo.check_structure`) with symlink/path-traversal and secret-file guards.
- End-to-end `TaskRunner` (`src/runtime/task-runner.ts`) coordinating lifecycle transitions, human `Approval` gates, bounded tool loops, `Verification`, `Evidence` artifacts, and `TaskStatusChangedEvent` audit records.
- Non-secret runtime configuration schema and loader (`config/runtime.default.json`, `src/config/runtime-config.ts`).
- Initial versioned decision prompt and evaluation fixture (`prompts/v1/decision-agent.system.md`, `prompts/v1/decision-agent.eval.json`).
- Automated architectural boundary, prompt governance, and secret hygiene linter (`scripts/lint.mjs` via `npm run lint`).
- Agent integration guide (`AGENTS.md`) and Architecture Decision Records (`ADR-0002`, `ADR-0003` in `docs/decisions.md`).
- Initialized repository structure and development workflow.
