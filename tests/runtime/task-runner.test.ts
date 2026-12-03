import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  AgentObservation,
  ModelDecisionAgent,
} from "../../src/adapters/model-agent";
import { loadVersionedPrompt } from "../../src/adapters/prompt-loader";
import {
  createWorkspaceToolRegistry,
  createWorkspaceTools,
  describeTools,
} from "../../src/adapters/workspace-tools";
import { Agent } from "../../src/core/agent";
import { Orchestrator } from "../../src/core/orchestrator";
import { Task } from "../../src/core/types";
import { TaskRunner } from "../../src/runtime/task-runner";

function makeClock(startIso = "2026-12-03T08:00:00.000Z"): () => string {
  let tick = Date.parse(startIso);
  return () => {
    const iso = new Date(tick).toISOString();
    tick += 1_000;
    return iso;
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-run-1",
    goal: "Verify repository structure and summarize readiness",
    createdAt: "2026-12-03T07:59:00.000Z",
    status: "created",
    requiresApproval: false,
    version: 0,
    ...overrides,
  };
}

describe("TaskRunner end-to-end integration", () => {
  it("drives Task from created to completed with workspace tool execution, Verification, Evidence, and Events", async () => {
    const workspaceRoot = resolve(process.cwd());
    const tools = createWorkspaceTools({ workspaceRoot });
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot }),
    );
    const prompt = loadVersionedPrompt("v1", "decision-agent.system.md");
    const observations: AgentObservation[] = [];

    const agent = new ModelDecisionAgent({
      name: "repo-verifier-agent",
      prompt,
      getObservations: () => observations,
      client: {
        complete: ({ userPrompt }) => {
          const parsed = JSON.parse(userPrompt) as {
            task: Task;
            observations: AgentObservation[];
          };
          if (parsed.observations.length === 0) {
            return JSON.stringify({
              kind: "tool_request",
              toolName: "repo.check_structure",
              input: {},
            });
          }
          return JSON.stringify({
            kind: "final",
            result: {
              taskId: parsed.task.id,
              status: "success",
              summary: "Repository structure validated cleanly.",
              producedAt: "2026-12-03T08:00:05.000Z",
            },
          });
        },
      },
    });

    const runner = new TaskRunner({
      agent,
      orchestrator,
      availableTools: describeTools(tools),
      now: makeClock(),
    });

    const report = await runner.run(makeTask(), {
      artifacts: [
        {
          kind: "other",
          uri: prompt.relativeUri,
          description: "Versioned system prompt used by ModelDecisionAgent",
        },
      ],
      onExecution: (execution, step) => {
        observations.push({
          step,
          toolName: execution.toolName,
          status: execution.status === "succeeded" ? "succeeded" : "failed",
          output: execution.output,
          error: execution.error,
        });
      },
    });

    expect(report.task.status).toBe("completed");
    expect(report.task.version).toBe(4);
    expect(report.events.map((event) => `${event.from}->${event.to}`)).toEqual([
      "created->planning",
      "planning->executing",
      "executing->verifying",
      "verifying->completed",
    ]);
    expect(report.executions).toHaveLength(1);
    expect(report.executions[0]?.toolName).toBe("repo.check_structure");
    expect(report.executions[0]?.output).toEqual({ valid: true, missing: [] });
    expect(report.verification?.passed).toBe(true);
    expect(report.result?.status).toBe("success");
    expect(report.evidence?.executionIds).toEqual(["execution-1"]);
    expect(report.evidence?.artifacts?.[0]?.uri).toBe(prompt.relativeUri);
  });

  it("pauses at awaiting_approval when approval is required and no gate is supplied", async () => {
    const workspaceRoot = resolve(process.cwd());
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot }),
    );
    const agent: Agent = {
      name: "never-called",
      decide: () => {
        throw new Error("Agent must not run before approval.");
      },
    };

    const runner = new TaskRunner({
      agent,
      orchestrator,
      availableTools: [],
      now: makeClock(),
    });

    const report = await runner.run(makeTask({ requiresApproval: true }));

    expect(report.task.status).toBe("awaiting_approval");
    expect(report.task.version).toBe(2);
    expect(report.approval?.decision).toBeUndefined();
    expect(report.executions).toHaveLength(0);
  });

  it("transitions to rejected when the human approval gate rejects the plan", async () => {
    const workspaceRoot = resolve(process.cwd());
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot }),
    );
    const agent: Agent = {
      name: "never-called",
      decide: () => {
        throw new Error("Agent must not run when rejected.");
      },
    };

    const runner = new TaskRunner({
      agent,
      orchestrator,
      availableTools: [],
      now: makeClock(),
    });

    const report = await runner.run(makeTask({ requiresApproval: true }), {
      approvalGate: () => ({
        decision: "rejected",
        decidedBy: "reviewer-1",
        reason: "Out of scope for current sprint.",
      }),
    });

    expect(report.task.status).toBe("rejected");
    expect(report.task.rejectionReason).toBe(
      "Out of scope for current sprint.",
    );
    expect(report.approval?.decision).toBe("rejected");
    expect(report.executions).toHaveLength(0);
    expect(report.events.map((event) => `${event.from}->${event.to}`)).toEqual([
      "created->planning",
      "planning->awaiting_approval",
      "awaiting_approval->rejected",
    ]);
  });

  it("proceeds through approval, catches verification failure, and marks Task failed", async () => {
    const workspaceRoot = resolve(process.cwd());
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot }),
    );
    const agent: Agent = {
      name: "direct-final-agent",
      decide: ({ task }) => ({
        kind: "final",
        result: {
          taskId: task.id,
          status: "success",
          summary: "Claimed completion without running required check.",
          producedAt: "2026-12-03T08:00:05.000Z",
        },
      }),
    };

    const runner = new TaskRunner({
      agent,
      orchestrator,
      availableTools: [],
      now: makeClock(),
      verifier: ({ task, executions, now }) => ({
        taskId: task.id,
        executionIds: executions.map((e) => e.id),
        method: "require-at-least-one-tool",
        passed: executions.length > 0,
        details: "Expected at least one tool execution as evidence.",
        verifiedAt: now(),
      }),
    });

    const report = await runner.run(makeTask({ requiresApproval: true }), {
      approvalGate: () => ({
        decision: "approved",
        decidedBy: "reviewer-1",
      }),
    });

    expect(report.task.status).toBe("failed");
    expect(report.verification?.passed).toBe(false);
    expect(report.result?.status).toBe("failure");
    expect(report.events.map((event) => `${event.from}->${event.to}`)).toEqual([
      "created->planning",
      "planning->awaiting_approval",
      "awaiting_approval->executing",
      "executing->verifying",
      "verifying->failed",
    ]);
  });

  it("halts safely and fails the Task if maxSteps is exhausted or untrusted decision is malformed", async () => {
    const workspaceRoot = resolve(process.cwd());
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot }),
    );

    const loopingAgent: Agent = {
      name: "looping-agent",
      decide: () => ({
        kind: "tool_request",
        toolName: "repo.check_structure",
        input: {},
      }),
    };

    const loopRunner = new TaskRunner({
      agent: loopingAgent,
      orchestrator,
      availableTools: [],
      now: makeClock(),
    });

    const loopReport = await loopRunner.run(makeTask(), { maxSteps: 2 });
    expect(loopReport.task.status).toBe("failed");
    expect(loopReport.executions).toHaveLength(2);
    expect(loopReport.result?.summary).toContain("Maximum step budget (2)");

    const untrustedAgent: Agent = {
      name: "malformed-agent",
      decide: () => ({ kind: "bypass_orchestrator" }) as unknown as ReturnType<Agent["decide"]>,
    };

    const malformedRunner = new TaskRunner({
      agent: untrustedAgent,
      orchestrator,
      availableTools: [],
      now: makeClock(),
    });

    const malformedReport = await malformedRunner.run(makeTask());
    expect(malformedReport.task.status).toBe("failed");
    expect(malformedReport.executions).toHaveLength(0);
    expect(malformedReport.evidence?.howVerified).toBe(
      "orchestrator-decision-schema",
    );
  });
});
