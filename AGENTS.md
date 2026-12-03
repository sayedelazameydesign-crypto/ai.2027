# AGENTS.md — Agent Integration & Governance Guide (`ai.2027`)

This file defines the architectural invariants, operational boundaries, and verification gates for AI coding agents working in `ai.2027`.

## 1. Repository Architecture

`ai.2027` separates pure domain contracts from I/O adapters, prompts, configuration, and application orchestration:

- `src/core/` — **Pure, vendor-neutral domain core** (`Task`, `Plan`, `Execution`, `Approval`, `Verification`, `Result`, `Evidence`, `Agent`, `Decision`, `Tool`, `Orchestrator`, and `lifecycle.ts`).
- `src/adapters/` — **Boundary adapters** (`ModelDecisionAgent`, `loadVersionedPrompt`, and sandboxed workspace `Tool` implementations) that connect external models or filesystems to `src/core` contracts.
- `src/runtime/` — **Application coordination** (`TaskRunner`) connecting `lifecycle.ts`, human `Approval` gates, `Agent.decide`, `Orchestrator.handleDecision`, `Verification`, `Evidence`, and `TaskStatusChangedEvent` records.
- `src/config/` & `config/` — **Non-secret runtime configuration** schemas and defaults (`config/runtime.default.json`).
- `prompts/v*/` — **Immutable versioned prompts** paired with `.eval.json` fixtures.
- `tests/` — **Automated Vitest suites** verifying core contracts, adapters, prompt fixtures, config schemas, and end-to-end runtime flows.
- `docs/decisions.md` — **Architecture Decision Records (ADRs)**.

## 2. Non-Negotiable Invariants

1. **Vendor-Neutral & Pure `src/core/`**
   - Files in `src/core/` must never import from `src/adapters/`, `src/runtime/`, `src/config/`, Node I/O modules (`node:fs`, `node:child_process`, `node:http`), or provider SDKs.
   - `src/core/` may only import sibling `./*` modules and `zod`.
2. **Strict Decision vs. Execution Separation**
   - An `Agent` (`src/core/agent.ts`, `DeterministicAgent`, `ModelDecisionAgent`) **only produces a `Decision`** (`tool_request` or `final`). It must never execute tools, mutate task state, or import `Orchestrator` / `Tool` execution helpers.
   - `Orchestrator.handleDecision` (`src/core/orchestrator.ts`) is the **sole public execution boundary**. Never import `src/core/orchestrator.internal.ts` from production code outside `src/core/orchestrator.ts`.
3. **Immutable Task Lifecycle & Optimistic Concurrency**
   - All task state changes must go through `transition(task, to, { expectedVersion })` in `src/core/lifecycle.ts`.
   - Terminal states (`completed`, `failed`, `rejected`) are never mutated backward; create a follow-up `Task` with `parentTaskId` instead.
4. **Prompt Versioning & Evaluation Fixtures**
   - Store prompts under `prompts/v1/`, `prompts/v2/`, etc.
   - Never silently overwrite a prompt version already referenced by tests or workflows; create a new `v<N+1>/` directory instead.
   - Every prompt version directory must include at least one `.eval.json` fixture exercised by Vitest.
5. **Secret & Workspace Hygiene**
   - Never commit `.env`, `.env.*` (except `.env.example`), API keys, tokens, `.pem`/`.key` files, or generated build/dependency artifacts (`node_modules/`, `dist/`, `coverage/`).
   - Keep `RuntimeConfig` free of secret values so configuration objects can be inspected safely without leaking credentials.

## 3. Required Verification Gates

Run all three checks before committing or opening/updating a pull request:

```bash
npm run lint        # or: make lint
npm run type-check  # or: make type-check
npm test            # or: make test
```

All checks must exit with code `0`.

## 4. Workflow & Documentation Conventions

- **Branching:** `main` is the release branch; `dev` is the default integration branch for pull requests unless explicitly directed otherwise.
- **ADRs:** Record stack or architectural boundary changes in `docs/decisions.md`.
- **Changelog:** Record user-visible or contract-level changes under `[Unreleased]` in `CHANGELOG.md`.
- **Free GitHub stack:** Public-repo free capabilities are first-class — GitHub Models (`models: read` + `GITHUB_TOKEN`), CodeQL, Dependency Review, Dependabot (grouped, targeting `dev`), Codespaces (`.devcontainer/`), SPDX SBOM + provenance on `v*` tags, OpenSSF Scorecard, path-based PR auto-labeling, a Nightly regression + live model eval, a Stale bot, a published GitHub Pages site (`docs/site`), community-health files, Copilot instructions, and `scripts/setup-github-free.sh` for owner-only Pages, topics, milestone, branch rulesets, and secret push protection. Report vulnerabilities via `SECURITY.md` (private advisories only).
