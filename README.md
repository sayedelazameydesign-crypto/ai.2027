# ai.2027

A vendor-neutral TypeScript workspace for AI agents, decision orchestration, versioned prompts, and auditable tool execution.

## Architecture Overview

`ai.2027` enforces a strict boundary between **deciding** what to do and **executing** side effects:

- **Pure Core (`src/core/`):** Vendor-neutral domain contracts (`Task`, `Plan`, `Approval`, `Execution`, `Verification`, `Result`, `Evidence`), immutable task lifecycle state machine with optimistic concurrency (`transition`), `Agent` and `Decision` schemas, `Tool` input validation, and `Orchestrator.handleDecision` as the sole public execution boundary.
- **Adapters (`src/adapters/`):** Pluggable `ModelDecisionAgent` (backed by a narrow `ModelClient` port), zero-dependency `HttpChatModelClient` / `createGitHubModelsClient` supporting free **GitHub Models** inference via `GITHUB_TOKEN`, SHA-256 verified prompt loader (`loadVersionedPrompt`), and workspace-confined repository tools (`repo.list_files`, `repo.read_file`, `repo.check_structure`) with path-traversal and secret-access guards.
- **Runtime Coordinator (`src/runtime/`):** `TaskRunner` connecting lifecycle transitions, human `Approval` checkpoints, bounded execution loops, `Verification`, `Evidence` assembly, and `TaskStatusChangedEvent` emission.
- **Configuration (`src/config/` & `config/`):** Zod-validated non-secret runtime defaults (`config/runtime.default.json`) isolated from environment credentials.
- **Versioned Prompts (`prompts/v1/`):** Immutable system prompts paired with `.eval.json` evaluation fixtures.
- **Agent Governance (`AGENTS.md` & `scripts/lint.mjs`):** Explicit agent operating rules backed by automated architectural boundary checks.

## Repository Layout

- `src/core/` — pure, vendor-neutral domain contracts and execution boundary
- `src/adapters/` — model agent adapter, versioned prompt loader, and safe workspace tools
- `src/runtime/` — lifecycle-aware `TaskRunner`, approval gate, verification, and evidence builder
- `src/config/` — runtime config schema and environment loader
- `tests/` — Vitest unit, prompt-fixture, boundary, and end-to-end integration tests
- `config/` — non-secret configuration templates (`config/runtime.default.json`)
- `prompts/` — versioned prompts and evaluation fixtures (`prompts/v1/`)
- `docs/` — Architecture Decision Records (`docs/decisions.md`)
- `AGENTS.md` — governance and architectural rules for AI coding agents

## Requirements

- Node.js `20+` and `npm`

Do not commit real credentials or local `.env` files.

## Development

Create a local environment from the example file and install dependencies:

```bash
cp .env.example .env
npm ci
make setup
```

`make setup` configures the repository's local hooks (`scripts/hooks/pre-push`). Run all verification checks locally before pushing or opening a pull request:

```bash
make lint        # architectural boundary, prompt versioning, and secret hygiene checks
make type-check  # strict TypeScript check (tsc --noEmit --strict)
make test        # Vitest test suite
npm run eval:prompts  # offline prompt fixture runner (writes $GITHUB_STEP_SUMMARY in CI)
npm run eval:live     # opt-in live GitHub Models run (requires AI_MODEL + GITHUB_TOKEN)
```

## Free GitHub Capabilities Integrated

Because `ai.2027` is hosted as a public GitHub repository, the workspace is pre-configured to maximize zero-cost GitHub infrastructure:

- **GitHub Models ($0 Inference):** `createGitHubModelsClient` (`src/adapters/http-model-client.ts`) connects `ModelDecisionAgent` to `https://models.github.ai/inference/chat/completions` using `GITHUB_TOKEN` (`models: read`) or `AI_API_KEY`.
- **GitHub Codespaces (Free Monthly Quota):** `.devcontainer/devcontainer.json` provisions a ready-to-code Node.js 20 environment automatically.
- **Supply-Chain & Security Hygiene:** `SECURITY.md`, grouped `.github/dependabot.yml` targeting `dev`, structured Issue Forms (`.github/ISSUE_TEMPLATE/`), and `scripts/setup-github-free.sh` to activate branch rulesets, Dependabot alerts, and secret push protection.
- **Free CI & Release Gates:** Node 20/22 matrix CI with step summaries, CodeQL, Dependency Review, SPDX SBOM + provenance on `v*` tags, manual GitHub Models evaluation workflow, and offline prompt fixture runner (`scripts/eval-prompts.mjs` via `npm run eval:prompts`).
- **More free GitHub value:** auto-labeling PRs by changed path (`.github/labeler.yml`), OpenSSF **Scorecard** supply-chain scoring published to code scanning, a **Nightly** offline regression plus best-effort live GitHub Models evaluation, a **Stale** bot for issue/PR hygiene, a published **GitHub Pages** docs site (`docs/site` → `pages.yml`), and community-health files (`CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `.github/copilot-instructions.md`).

## Branching

- `main` is the protected release branch by convention.
- `dev` is the default integration branch for daily work.
- Pull requests are validated automatically by GitHub Actions (`.github/workflows/ci.yml`).

## License

This project is distributed under the MIT License. See [LICENSE](LICENSE).
