# Security Policy

## Architectural Security Model

`ai.2027` enforces defense-in-depth across agent decision-making and execution:

- **Decision Isolation:** `Agent` implementations (`DeterministicAgent`, `ModelDecisionAgent`) cannot invoke tools or mutate task state; every untrusted output must pass `Orchestrator.handleDecision` and Zod validation.
- **Workspace & Secret Confinement:** Repository tools (`src/adapters/workspace-tools.ts`) resolve canonical paths (`realpathSync`) to block symlink/path-traversal escapes and explicitly deny `.env*` (except `.env.example`), `*.pem`, `*.key`, and credential files.
- **Credential Hygiene:** `RuntimeConfig` (`src/config/runtime-config.ts`) and `HttpChatModelClient` (`src/adapters/http-model-client.ts`) exclude API keys and tokens from serialized config, errors, and `Evidence` records.
- **Automated Supply-Chain & Boundary Checks:** Every pull request runs `scripts/lint.mjs`, strict TypeScript checks, and Vitest suites.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `0.1.x` (`main` / `dev`) | Yes |

## Reporting a Vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Please report vulnerabilities privately through GitHub's **Private Vulnerability Reporting** under the repository's **Security -> Advisories -> Report a vulnerability** tab:

- `https://github.com/sayedelazameydesign-crypto/ai.2027/security/advisories/new`

Include:
1. Affected module (`src/core`, `src/adapters`, `src/runtime`, `prompts`, or CI workflow).
2. Minimal reproduction steps or proof-of-concept input.
3. Expected vs. actual boundary behavior.
