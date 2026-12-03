import { Agent, AgentToolDescription } from "../core/agent";
import { TaskStatusChangedEvent } from "../core/events";
import { transition } from "../core/lifecycle";
import { Orchestrator } from "../core/orchestrator";
import { ToolExecutionContext } from "../core/tool";
import {
  Approval,
  ApprovalDecision,
  Evidence,
  EvidenceArtifact,
  Execution,
  Plan,
  Result,
  Task,
  TaskStatus,
  Verification,
} from "../core/types";

export interface ApprovalGateInput {
  readonly task: Readonly<Task>;
  readonly plan: Readonly<Plan>;
}

export interface ApprovalGateOutcome {
  readonly decision: ApprovalDecision;
  readonly decidedBy: string;
  readonly reason?: string;
}

export type ApprovalGate = (
  input: ApprovalGateInput,
) => Promise<ApprovalGateOutcome> | ApprovalGateOutcome;

export interface VerificationContext {
  readonly task: Readonly<Task>;
  readonly executions: readonly Execution[];
  readonly candidateResult: Readonly<Result>;
  readonly now: () => string;
}

export type TaskVerifier = (
  context: VerificationContext,
) => Promise<Verification> | Verification;

export interface TaskRunnerDependencies {
  readonly agent: Agent;
  readonly orchestrator: Orchestrator;
  readonly availableTools: readonly AgentToolDescription[];
  readonly now?: () => string;
  readonly createId?: (prefix: string, index: number) => string;
  readonly verifier?: TaskVerifier;
}

export interface RunTaskOptions {
  readonly plan?: Plan;
  readonly maxSteps?: number;
  readonly failOnExecutionError?: boolean;
  readonly approvalGate?: ApprovalGate;
  readonly toolContext?: ToolExecutionContext;
  readonly artifacts?: readonly EvidenceArtifact[];
  readonly onExecution?: (execution: Execution, stepIndex: number) => void;
}

export interface TaskRunReport {
  readonly task: Task;
  readonly plan: Plan;
  readonly approval?: Approval;
  readonly executions: readonly Execution[];
  readonly verification?: Verification;
  readonly result?: Result;
  readonly evidence?: Evidence;
  readonly events: readonly TaskStatusChangedEvent[];
}

function defaultVerifier(context: VerificationContext): Verification {
  const allSucceeded = context.executions.every(
    (execution) => execution.status === "succeeded",
  );
  const taskMatched = context.candidateResult.taskId === context.task.id;
  const passed = allSucceeded && taskMatched;

  return {
    taskId: context.task.id,
    executionIds: context.executions.map((execution) => execution.id),
    method: "execution-status-check",
    passed,
    details: passed
      ? `Verified ${context.executions.length} execution(s) for task "${context.task.id}".`
      : "One or more executions failed or result taskId did not match.",
    verifiedAt: context.now(),
  };
}

/**
 * Application-layer coordinator that connects the pure Task lifecycle state
 * machine, human Approval checkpoints, Agent decision-making, Orchestrator
 * execution boundary, Verification, and Evidence assembly without adding side
 * effects to src/core/.
 */
export class TaskRunner {
  private readonly agent: Agent;
  private readonly orchestrator: Orchestrator;
  private readonly availableTools: readonly AgentToolDescription[];
  private readonly now: () => string;
  private readonly createId: (prefix: string, index: number) => string;
  private readonly verifier: TaskVerifier;

  constructor(dependencies: TaskRunnerDependencies) {
    this.agent = dependencies.agent;
    this.orchestrator = dependencies.orchestrator;
    this.availableTools = dependencies.availableTools;
    this.now = dependencies.now ?? (() => new Date().toISOString());
    this.createId =
      dependencies.createId ?? ((prefix, index) => `${prefix}-${index}`);
    this.verifier = dependencies.verifier ?? defaultVerifier;
  }

  async run(
    initialTask: Readonly<Task>,
    options: RunTaskOptions = {},
  ): Promise<TaskRunReport> {
    const maxSteps = options.maxSteps ?? 8;
    const failOnExecutionError = options.failOnExecutionError ?? true;
    const events: TaskStatusChangedEvent[] = [];
    const executions: Execution[] = [];

    const advance = (current: Task, to: TaskStatus): Task => {
      const from = current.status;
      const updated = transition(current, to, {
        expectedVersion: current.version,
      });
      events.push({
        taskId: updated.id,
        from,
        to,
        version: updated.version,
        occurredAt: this.now(),
      });
      return updated;
    };

    let currentTask = advance({ ...initialTask }, "planning");

    const plan: Plan = options.plan ?? {
      taskId: currentTask.id,
      createdAt: this.now(),
      steps: [
        {
          id: this.createId("step", 1),
          description: currentTask.goal,
          requiresApproval: currentTask.requiresApproval,
        },
      ],
    };

    const needsApproval =
      currentTask.requiresApproval ||
      plan.steps.some((step) => step.requiresApproval);

    let approval: Approval | undefined;

    if (needsApproval) {
      currentTask = advance(currentTask, "awaiting_approval");
      const requestedAt = this.now();
      const approvalId = this.createId("approval", 1);

      if (!options.approvalGate) {
        approval = {
          id: approvalId,
          taskId: currentTask.id,
          planStepId: plan.steps.find((step) => step.requiresApproval)?.id,
          requestedAt,
        };
        return {
          task: currentTask,
          plan,
          approval,
          executions,
          events,
        };
      }

      const gateDecision = await options.approvalGate({
        task: currentTask,
        plan,
      });

      approval = {
        id: approvalId,
        taskId: currentTask.id,
        planStepId: plan.steps.find((step) => step.requiresApproval)?.id,
        requestedAt,
        decidedAt: this.now(),
        decidedBy: gateDecision.decidedBy,
        decision: gateDecision.decision,
        reason: gateDecision.reason,
      };

      if (gateDecision.decision === "rejected") {
        currentTask = advance(
          {
            ...currentTask,
            rejectionReason:
              gateDecision.reason ?? "Rejected at approval checkpoint.",
          },
          "rejected",
        );
        return {
          task: currentTask,
          plan,
          approval,
          executions,
          events,
        };
      }

      currentTask = advance(currentTask, "executing");
    } else {
      currentTask = advance(currentTask, "executing");
    }

    const buildEvidence = (whatChanged: string, howVerified: string): Evidence => ({
      taskId: currentTask.id,
      executionIds: executions.map((execution) => execution.id),
      whatChanged,
      howVerified,
      artifacts: options.artifacts ? [...options.artifacts] : undefined,
      createdAt: this.now(),
    });

    let candidateResult: Result | undefined;

    for (let stepIndex = 1; stepIndex <= maxSteps; stepIndex += 1) {
      const planStep =
        plan.steps[Math.min(stepIndex - 1, plan.steps.length - 1)];
      const planStepId = planStep
        ? planStep.id
        : this.createId("step", stepIndex);
      const executionId = this.createId("execution", stepIndex);

      const rawDecision: unknown = await this.agent.decide({
        task: currentTask,
        availableTools: this.availableTools,
      });

      const outcome = await this.orchestrator.handleDecision(
        currentTask,
        rawDecision,
        {
          planStepId,
          executionId,
          now: this.now,
          context: options.toolContext,
        },
      );

      if (outcome.kind === "rejected") {
        currentTask = advance(currentTask, "failed");
        const failureResult: Result = {
          taskId: currentTask.id,
          status: "failure",
          summary: outcome.error.message,
          producedAt: this.now(),
        };
        return {
          task: currentTask,
          plan,
          approval,
          executions,
          result: failureResult,
          evidence: buildEvidence(
            "No state changes persisted; Agent decision failed contract validation.",
            "orchestrator-decision-schema",
          ),
          events,
        };
      }

      if (outcome.kind === "execution") {
        executions.push(outcome.execution);
        options.onExecution?.(outcome.execution, stepIndex);

        if (outcome.execution.status === "failed" && failOnExecutionError) {
          currentTask = advance(currentTask, "failed");
          const failureResult: Result = {
            taskId: currentTask.id,
            status: "failure",
            summary:
              outcome.execution.error ??
              `Tool "${outcome.execution.toolName}" execution failed.`,
            producedAt: this.now(),
          };
          return {
            task: currentTask,
            plan,
            approval,
            executions,
            result: failureResult,
            evidence: buildEvidence(
              `Executed ${executions.length} step(s); failed on tool "${outcome.execution.toolName}".`,
              "tool-execution-status",
            ),
            events,
          };
        }

        continue;
      }

      if (outcome.result.status === "failure") {
        currentTask = advance(currentTask, "failed");
        return {
          task: currentTask,
          plan,
          approval,
          executions,
          result: outcome.result,
          evidence: buildEvidence(
            `Executed ${executions.length} step(s) before Agent reported failure.`,
            "agent-reported-failure",
          ),
          events,
        };
      }

      candidateResult = outcome.result;
      break;
    }

    if (!candidateResult) {
      currentTask = advance(currentTask, "failed");
      const budgetResult: Result = {
        taskId: currentTask.id,
        status: "failure",
        summary: `Maximum step budget (${maxSteps}) exhausted before final decision.`,
        producedAt: this.now(),
      };
      return {
        task: currentTask,
        plan,
        approval,
        executions,
        result: budgetResult,
        evidence: buildEvidence(
          `Executed ${executions.length} step(s); terminated at step limit ${maxSteps}.`,
          "step-budget-guard",
        ),
        events,
      };
    }

    currentTask = advance(currentTask, "verifying");
    const verification = await this.verifier({
      task: currentTask,
      executions,
      candidateResult,
      now: this.now,
    });

    const howVerified = verification.details
      ? `${verification.method}: ${verification.details}`
      : verification.method;

    if (!verification.passed) {
      currentTask = advance(currentTask, "failed");
      const failedVerificationResult: Result = {
        taskId: currentTask.id,
        status: "failure",
        summary:
          verification.details ??
          `Verification failed (${verification.method}).`,
        producedAt: this.now(),
      };
      return {
        task: currentTask,
        plan,
        approval,
        executions,
        verification,
        result: failedVerificationResult,
        evidence: buildEvidence(
          `Executed ${executions.length} step(s); verification rejected final result.`,
          howVerified,
        ),
        events,
      };
    }

    currentTask = advance(currentTask, "completed");
    return {
      task: currentTask,
      plan,
      approval,
      executions,
      verification,
      result: candidateResult,
      evidence: buildEvidence(
        executions.length > 0
          ? `Completed ${executions.length} verified tool execution(s): ${executions
              .map((execution) => execution.toolName)
              .join(", ")}.`
          : "Completed without tool side effects.",
        howVerified,
      ),
      events,
    };
  }
}
