import { Agent, AgentContext } from "../core/agent";
import { Decision, validateDecision } from "../core/decision";
import { TaskId } from "../core/types";
import { LoadedPrompt } from "./prompt-loader";

export interface ModelCompletionRequest {
  readonly taskId: TaskId;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly promptUri?: string;
}

/**
 * Vendor-neutral completion transport. Concrete integrations implement this
 * narrow port without introducing provider SDK dependencies into core modules.
 */
export interface ModelClient {
  complete(request: ModelCompletionRequest): Promise<string> | string;
}

export interface AgentObservation {
  readonly step: number;
  readonly toolName: string;
  readonly status: "succeeded" | "failed";
  readonly output?: unknown;
  readonly error?: string;
}

export interface ModelDecisionAgentOptions {
  readonly name: string;
  readonly prompt: LoadedPrompt | string;
  readonly client: ModelClient;
  readonly getObservations?: (taskId: TaskId) => readonly AgentObservation[];
}

export class ModelOutputParseError extends Error {
  readonly rawOutput: string;

  constructor(rawOutput: string, detail: string) {
    super(`Model output is not valid Decision JSON: ${detail}`);
    this.name = "ModelOutputParseError";
    this.rawOutput = rawOutput;
  }
}

const FENCED_JSON_PATTERN = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/;

/**
 * Extracts untrusted JSON from raw model text without validating its Decision
 * contract yet, allowing callers or Orchestrator to inspect validation errors.
 */
export function parseDecisionJson(rawOutput: string): unknown {
  const trimmed = rawOutput.trim();
  const fencedMatch = FENCED_JSON_PATTERN.exec(trimmed);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as unknown;
  } catch (error) {
    throw new ModelOutputParseError(
      rawOutput,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Adapter that turns a prompt + vendor-neutral ModelClient into an ai.2027
 * Agent. Like DeterministicAgent, it has no access to Tool execution or Task
 * lifecycle mutation.
 */
export class ModelDecisionAgent implements Agent {
  readonly name: string;

  private readonly systemPrompt: string;
  private readonly promptUri?: string;
  private readonly client: ModelClient;
  private readonly getObservations?: ModelDecisionAgentOptions["getObservations"];

  constructor(options: ModelDecisionAgentOptions) {
    this.name = options.name;
    if (typeof options.prompt === "string") {
      this.systemPrompt = options.prompt;
    } else {
      this.systemPrompt = options.prompt.content;
      this.promptUri = options.prompt.relativeUri;
    }
    this.client = options.client;
    this.getObservations = options.getObservations;
  }

  async decide(context: AgentContext): Promise<Decision> {
    const observations = this.getObservations?.(context.task.id) ?? [];
    const userPrompt = JSON.stringify(
      {
        task: context.task,
        availableTools: context.availableTools,
        observations,
      },
      null,
      2,
    );

    const rawOutput = await this.client.complete({
      taskId: context.task.id,
      systemPrompt: this.systemPrompt,
      userPrompt,
      promptUri: this.promptUri,
    });

    const parsed = parseDecisionJson(rawOutput);
    return validateDecision(parsed);
  }
}
