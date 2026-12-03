import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ModelDecisionAgent,
  ModelOutputParseError,
  parseDecisionJson,
} from "../../src/adapters/model-agent";
import {
  PromptLoadError,
  loadVersionedPrompt,
} from "../../src/adapters/prompt-loader";
import { createWorkspaceToolRegistry } from "../../src/adapters/workspace-tools";
import { AgentToolDescription } from "../../src/core/agent";
import {
  DecisionTaskMismatchError,
  Orchestrator,
} from "../../src/core/orchestrator";
import { Task } from "../../src/core/types";

interface EvalCase {
  readonly id: string;
  readonly task: Task;
  readonly availableTools: readonly AgentToolDescription[];
  readonly modelOutput: string;
  readonly expectedOutcomeKind?: "execution" | "result" | "rejected";
  readonly expectedExecutionStatus?: "succeeded" | "failed";
  readonly expectedResultStatus?: "success" | "failure";
  readonly expectedError?: string;
}

interface EvalSuite {
  readonly version: string;
  readonly promptName: string;
  readonly cases: readonly EvalCase[];
}

describe("Versioned prompt loader and v1 evaluation fixtures", () => {
  it("loads prompts/v1/decision-agent.system.md with a deterministic SHA-256 URI", () => {
    const loaded = loadVersionedPrompt("v1", "decision-agent.system.md");
    expect(loaded.version).toBe("v1");
    expect(loaded.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(loaded.relativeUri).toBe(
      `prompts/v1/decision-agent.system.md#sha256:${loaded.sha256}`,
    );
    expect(loaded.content).toContain("tool_request");
  });

  it("blocks invalid prompt versions and path traversal attempts", () => {
    expect(() =>
      loadVersionedPrompt("latest", "decision-agent.system.md"),
    ).toThrow(PromptLoadError);
    expect(() =>
      loadVersionedPrompt("v1", "../README.md"),
    ).toThrow(PromptLoadError);
  });

  it("satisfies all prompts/v1/decision-agent.eval.json fixtures across ModelDecisionAgent and Orchestrator", async () => {
    const suitePath = resolve(
      process.cwd(),
      "prompts/v1/decision-agent.eval.json",
    );
    const suite = JSON.parse(readFileSync(suitePath, "utf8")) as EvalSuite;
    const prompt = loadVersionedPrompt(suite.version, suite.promptName);
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot: resolve(process.cwd()) }),
    );

    expect(suite.cases.length).toBeGreaterThanOrEqual(4);

    for (const testCase of suite.cases) {
      const rawDecision = parseDecisionJson(testCase.modelOutput);

      if (testCase.expectedError === "DecisionTaskMismatchError") {
        await expect(
          orchestrator.handleDecision(testCase.task, rawDecision, {
            planStepId: `step-${testCase.id}`,
            executionId: `exec-${testCase.id}`,
            now: () => "2026-09-06T09:02:00.000Z",
          }),
        ).rejects.toBeInstanceOf(DecisionTaskMismatchError);
        continue;
      }

      if (testCase.expectedOutcomeKind !== "rejected") {
        const agent = new ModelDecisionAgent({
          name: `eval-agent-${testCase.id}`,
          prompt,
          client: {
            complete: ({ systemPrompt, promptUri }) => {
              expect(systemPrompt).toBe(prompt.content);
              expect(promptUri).toBe(prompt.relativeUri);
              return testCase.modelOutput;
            },
          },
        });
        const validated = await agent.decide({
          task: testCase.task,
          availableTools: testCase.availableTools,
        });
        expect(validated).toEqual(rawDecision);
      }

      const outcome = await orchestrator.handleDecision(
        testCase.task,
        rawDecision,
        {
          planStepId: `step-${testCase.id}`,
          executionId: `exec-${testCase.id}`,
          now: () => "2026-09-06T09:02:00.000Z",
        },
      );

      expect(outcome.kind).toBe(testCase.expectedOutcomeKind);
      if (outcome.kind === "execution" && testCase.expectedExecutionStatus) {
        expect(outcome.execution.status).toBe(testCase.expectedExecutionStatus);
      }
      if (outcome.kind === "result" && testCase.expectedResultStatus) {
        expect(outcome.result.status).toBe(testCase.expectedResultStatus);
      }
    }
  });

  it("parses fenced JSON blocks and throws ModelOutputParseError on non-JSON responses", async () => {
    const agent = new ModelDecisionAgent({
      name: "fenced-json-agent",
      prompt: "Return JSON",
      client: {
        complete: () =>
          '```json\n{"kind":"tool_request","toolName":"repo.check_structure","input":{}}\n```',
      },
    });

    const decision = await agent.decide({
      task: {
        id: "task-fence",
        goal: "Check structure",
        createdAt: "2026-09-06T09:00:00.000Z",
        status: "executing",
        requiresApproval: false,
        version: 2,
      },
      availableTools: [],
    });

    expect(decision).toEqual({
      kind: "tool_request",
      toolName: "repo.check_structure",
      input: {},
    });

    expect(() => parseDecisionJson("not json at all")).toThrow(
      ModelOutputParseError,
    );
  });
});
