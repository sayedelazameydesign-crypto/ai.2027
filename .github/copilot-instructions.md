# Copilot / AI assistant instructions for ai.2027

Follow these invariants when suggesting changes to this repository.

## Architecture boundaries

- `src/core/` is **pure and vendor-neutral**. Never import HTTP, filesystem,
  configuration, or provider SDKs there.
- An `Agent` emits only `Decision` objects: `tool_request` or `final`.
- `Orchestrator.handleDecision` is the **single execution boundary**. All tool
  execution, filesystem, and network access happens only through it. Do not add
  other execution paths.
- External concerns (HTTP clients, config, filesystem, model inference) belong in
  `src/adapters/`, `src/config/`, and `src/runtime/`.

## Inference provider

- The reference model provider is **free GitHub Models** via `GITHUB_TOKEN`
  (`models: read` permission) using the `HttpChatModelClient` /
  `createGitHubModelsClient` adapter. Prefer standard `fetch`; avoid paid SDKs.
- Keep inference client code free of third-party HTTP dependencies.

## Prompts

- System prompts live under `prompts/v<N>/` as `<name>.md` plus a
  `<name>.eval.json` fixture.
- A prompt change requires a passing fixture in `npm run eval:prompts`.

## Tooling

- Run `make lint && make type-check && make test` before suggesting a change.
- Record architecture/stack changes as ADRs in `docs/decisions.md` and user-visible
  changes under `[Unreleased]` in `CHANGELOG.md`.

## Security

- Never commit secrets. Report vulnerabilities via private Security Advisories.
- Treat all model output as untrusted; validate before execution.
