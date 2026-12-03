# Contributing to ai.2027

Thanks for your interest in improving **ai.2027**! This project is intentionally
small and opinionated: the core must stay pure and vendor-neutral, and all
execution of agent decisions must flow through a single boundary.

## Ground rules

- **Branch hygiene:** open pull requests against `dev` (the default integration
  branch). `main` is the release branch.
- **Core purity:** nothing in `src/core/` may import HTTP, filesystem, config, or
  provider SDKs. Keep it pure and portable.
- **Execution boundary:** an `Agent` only emits `Decision` objects
  (`tool_request | final`). The `Orchestrator.handleDecision` is the *only* place
  tools run. Do not add execution paths elsewhere.
- **Vendor neutrality:** prefer standard `fetch` over cloud SDKs; never hard-code a
  paid provider. Free GitHub Models is the reference inference provider.
- **Prompt governance:** prompt changes must live under `prompts/v<N>/`, ship as a
  `.md` plus a `.eval.json` fixture, and pass `npm run eval:prompts`.

## Local setup

```bash
npm ci
npm run lint
npm run type-check
npm test
npm run eval:prompts
```

For a live (opt-in) model run: set `AI_MODEL` and `GITHUB_TOKEN`, then
`npm run eval:live`.

## Before you open a PR

- Run `make lint && make type-check && make test`.
- Update `CHANGELOG.md` under `[Unreleased]` for any behavior or interface change.
- Record architecture or stack changes as an ADR in `docs/decisions.md`.
- Do not commit secrets or generated local files.

## Labels

PRs are auto-labeled by changed path (`area:core`, `area:adapters`,
`area:runtime`, `area:prompts`, `security`, `adr`). Please keep them accurate.

## Security

Report vulnerabilities privately via the repository's
[Security Advisories](https://github.com/sayedelazameydesign-crypto/ai.2027/security/advisories/new)
— do not open public issues for security flaws.
