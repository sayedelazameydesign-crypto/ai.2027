import { describe, expect, it, vi } from "vitest";

import {
  GITHUB_MODELS_INFERENCE_URL,
  HttpChatModelClient,
  ModelTransportError,
  createGitHubModelsClient,
} from "../../src/adapters/http-model-client";
import { ModelDecisionAgent } from "../../src/adapters/model-agent";

describe("HttpChatModelClient and GitHub Models free transport", () => {
  it("resolves GITHUB_TOKEN automatically and completes a ModelDecisionAgent turn", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  kind: "tool_request",
                  toolName: "repo.check_structure",
                  input: {},
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = createGitHubModelsClient({
      model: "catalog-test-model",
      env: { GITHUB_TOKEN: "ghs_secret_actions_token" },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const agent = new ModelDecisionAgent({
      name: "github-models-agent",
      prompt: "Return valid Decision JSON.",
      client,
    });

    const decision = await agent.decide({
      task: {
        id: "task-gh-1",
        goal: "Check repository structure",
        createdAt: "2026-12-03T08:00:00.000Z",
        status: "executing",
        requiresApproval: false,
        version: 2,
      },
      availableTools: [
        { name: "repo.check_structure", description: "Validate repo layout" },
      ],
    });

    expect(decision).toEqual({
      kind: "tool_request",
      toolName: "repo.check_structure",
      input: {},
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(GITHUB_MODELS_INFERENCE_URL);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer ghs_secret_actions_token",
    );
    const parsedBody = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(parsedBody.model).toBe("catalog-test-model");
    expect(parsedBody.response_format).toEqual({ type: "json_object" });
  });

  it("never leaks the secret token when HTTP errors or empty responses occur", async () => {
    const secretToken = "ghp_do_not_leak_me_12345";
    const failingFetch = vi.fn().mockResolvedValue(
      new Response("Unauthorized", { status: 401 }),
    );

    const client = new HttpChatModelClient({
      endpoint: GITHUB_MODELS_INFERENCE_URL,
      model: "catalog-test-model",
      apiKey: secretToken,
      fetchImpl: failingFetch as unknown as typeof fetch,
    });

    try {
      await client.complete({
        taskId: "task-err",
        systemPrompt: "sys",
        userPrompt: "usr",
      });
      throw new Error("Expected transport error");
    } catch (error) {
      expect(error).toBeInstanceOf(ModelTransportError);
      const transportErr = error as ModelTransportError;
      expect(transportErr.statusCode).toBe(401);
      expect(transportErr.message).not.toContain(secretToken);
    }

    expect(() =>
      createGitHubModelsClient({ model: "catalog-test-model", env: {} }),
    ).toThrow(ModelTransportError);
  });
});
