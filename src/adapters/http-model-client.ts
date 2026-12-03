import { ModelClient, ModelCompletionRequest } from "./model-agent";

export const GITHUB_MODELS_INFERENCE_URL =
  "https://models.github.ai/inference/chat/completions";

export interface HttpChatModelClientOptions {
  readonly endpoint: string;
  readonly model: string;
  readonly apiKey: string;
  readonly temperature?: number;
  readonly timeoutMs?: number;
  readonly jsonResponseFormat?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly extraHeaders?: Readonly<Record<string, string>>;
}

export interface GitHubModelsClientOptions {
  readonly model: string;
  readonly apiKey?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly endpoint?: string;
  readonly temperature?: number;
  readonly timeoutMs?: number;
  readonly jsonResponseFormat?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export class ModelTransportError extends Error {
  readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = "ModelTransportError";
    this.statusCode = statusCode;
  }
}

interface ChatCompletionEnvelope {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

/**
 * Vendor-neutral HTTP chat-completions adapter implementing ModelClient.
 * Works with GitHub Models (free with GITHUB_TOKEN) and any compatible HTTP
 * inference endpoint using Node's built-in fetch without external SDKs.
 */
export class HttpChatModelClient implements ModelClient {
  private readonly endpoint: string;
  private readonly model: string;
  private readonly apiKey: string;
  private readonly temperature: number;
  private readonly timeoutMs: number;
  private readonly jsonResponseFormat: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly extraHeaders: Readonly<Record<string, string>>;

  constructor(options: HttpChatModelClientOptions) {
    if (!options.endpoint.trim()) {
      throw new ModelTransportError("Model endpoint URL must not be empty.");
    }
    if (!options.model.trim()) {
      throw new ModelTransportError("Model identifier must not be empty.");
    }
    if (!options.apiKey.trim()) {
      throw new ModelTransportError(
        "Missing inference token (set AI_API_KEY or GITHUB_TOKEN).",
      );
    }

    this.endpoint = options.endpoint.trim();
    this.model = options.model.trim();
    this.apiKey = options.apiKey.trim();
    this.temperature = options.temperature ?? 0;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.jsonResponseFormat = options.jsonResponseFormat ?? true;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.extraHeaders = options.extraHeaders ?? {};
  }

  async complete(request: ModelCompletionRequest): Promise<string> {
    const body: Record<string, unknown> = {
      model: this.model,
      temperature: this.temperature,
      messages: [
        { role: "system", content: request.systemPrompt },
        { role: "user", content: request.userPrompt },
      ],
    };

    if (this.jsonResponseFormat) {
      body.response_format = { type: "json_object" };
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          ...this.extraHeaders,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ModelTransportError(
        `Inference HTTP request failed for task "${request.taskId}": ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (!response.ok) {
      throw new ModelTransportError(
        `Inference endpoint returned HTTP ${response.status} for task "${request.taskId}".`,
        response.status,
      );
    }

    const payload = (await response.json()) as ChatCompletionEnvelope;
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim().length === 0) {
      throw new ModelTransportError(
        `Inference response contained no message content for task "${request.taskId}".`,
      );
    }

    return content;
  }
}

/**
 * Convenience factory targeting GitHub Models free inference endpoint.
 * Resolves credentials from explicit apiKey, AI_API_KEY, or GITHUB_TOKEN
 * (automatically available in GitHub Actions with `models: read` permission).
 */
export function createGitHubModelsClient(
  options: GitHubModelsClientOptions,
): HttpChatModelClient {
  const env = options.env ?? process.env;
  const resolvedKey =
    options.apiKey ?? env.AI_API_KEY ?? env.GITHUB_TOKEN ?? "";

  return new HttpChatModelClient({
    endpoint: options.endpoint ?? env.AI_BASE_URL ?? GITHUB_MODELS_INFERENCE_URL,
    model: options.model,
    apiKey: resolvedKey,
    temperature: options.temperature,
    timeoutMs: options.timeoutMs,
    jsonResponseFormat: options.jsonResponseFormat,
    fetchImpl: options.fetchImpl,
  });
}
