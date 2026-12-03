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
- Agent integration guide (`AGENTS.md`) and Architecture Decision Records (`ADR-0002`, `ADR-0003`, `ADR-0004` in `docs/decisions.md`).
- Zero-dependency `HttpChatModelClient` and `createGitHubModelsClient` (`src/adapters/http-model-client.ts`) enabling free GitHub Models inference via `GITHUB_TOKEN`, plus opt-in live runner (`tests/live/github-models.live.test.ts`).
- Free GitHub ecosystem configuration: `SECURITY.md`, Codespaces `.devcontainer/devcontainer.json`, grouped `.github/dependabot.yml` targeting `dev`, structured YAML Issue Forms (`.github/ISSUE_TEMPLATE/`), and `scripts/setup-github-free.sh` for branch rulesets and secret push protection.
- Free CI/release automation: Node 20/22 matrix CI with step summaries, CodeQL, Dependency Review, SPDX SBOM + provenance on `v*` tags, manual GitHub Models evaluation workflow, and offline prompt fixture runner (`scripts/eval-prompts.mjs` via `npm run eval:prompts`).
- More free GitHub value: path-based PR auto-labeling (`.github/labeler.yml`), OpenSSF Scorecard supply-chain scoring to code scanning (`scorecard.yml`), a Nightly offline regression plus best-effort live GitHub Models evaluation (`nightly.yml`), a Stale bot (`stale.yml`), a published GitHub Pages docs site from `docs/site` (`pages.yml`), and community-health files (`CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/copilot-instructions.md`). `scripts/setup-github-free.sh` now also enables Pages (Actions source), repository topics, and a roadmap milestone.
- Initialized repository structure and development workflow.
