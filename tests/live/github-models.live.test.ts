import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { createGitHubModelsClient } from "../../src/adapters/http-model-client";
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
import { Orchestrator } from "../../src/core/orchestrator";
import { Task } from "../../src/core/types";
import { TaskRunner } from "../../src/runtime/task-runner";

const runLive = process.env.RUN_LIVE_GITHUB_MODELS === "1";

describe.skipIf(!runLive)("Live GitHub Models free inference workflow", () => {
  it("executes a real repository task end-to-end using GITHUB_TOKEN", async () => {
    const model = process.env.AI_MODEL?.trim();
    if (!model) {
      throw new Error("AI_MODEL must be provided when RUN_LIVE_GITHUB_MODELS=1.");
    }

    const goal =
      process.env.AI_GOAL?.trim() ||
      "Verify the ai.2027 repository structure and summarize its core architectural modules.";
    const workspaceRoot = resolve(process.cwd());
    const prompt = loadVersionedPrompt("v1", "decision-agent.system.md");
    const tools = createWorkspaceTools({ workspaceRoot });
    const orchestrator = new Orchestrator(
      createWorkspaceToolRegistry({ workspaceRoot }),
    );
    const observations: AgentObservation[] = [];

    const client = createGitHubModelsClient({ model });
    const agent = new ModelDecisionAgent({
      name: "github-models-live-agent",
      prompt,
      client,
      getObservations: () => observations,
    });

    const runner = new TaskRunner({
      agent,
      orchestrator,
      availableTools: describeTools(tools),
    });

    const task: Task = {
      id: `gh-live-${Date.now()}`,
      goal,
      createdAt: new Date().toISOString(),
      status: "created",
      requiresApproval: false,
      version: 0,
    };

    const report = await runner.run(task, {
      maxSteps: 6,
      artifacts: [
        {
          kind: "other",
          uri: prompt.relativeUri,
          description: "System prompt used during live GitHub Models run",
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

    if (process.env.REPORT_PATH) {
      const target = resolve(workspaceRoot, process.env.REPORT_PATH);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, JSON.stringify(report, null, 2) + "\n", "utf8");
    }

    if (process.env.GITHUB_STEP_SUMMARY) {
      const summaryLines = [
        "## ai.2027 Live Agent Execution Summary",
        "",
        `- **Task ID:** \`${report.task.id}\``,
        `- **Goal:** ${report.task.goal}`,
        `- **Final Status:** \`${report.task.status}\` (version \`${report.task.version}\`)`,
        `- **Tool Executions:** \`${report.executions.length}\``,
        `- **Verification Passed:** \`${String(report.verification?.passed ?? false)}\``,
        `- **Prompt URI:** \`${prompt.relativeUri}\``,
        "",
        "### Result Summary",
        "",
        report.result?.summary ?? "_No result summary produced._",
        "",
      ];
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        summaryLines.join("\n"),
        "utf8",
      );
    }

    expect(report.task.status).toBe("completed");
    expect(report.verification?.passed).toBe(true);
  }, 60_000);
});
