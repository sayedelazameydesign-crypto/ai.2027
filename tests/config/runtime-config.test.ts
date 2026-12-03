import { describe, expect, it } from "vitest";

import {
  RuntimeConfigError,
  hasProviderApiKey,
  loadRuntimeConfig,
  validateRuntimeConfig,
} from "../../src/config/runtime-config";

describe("Runtime configuration", () => {
  it("loads default non-secret configuration from config/runtime.default.json", () => {
    const config = loadRuntimeConfig({ env: {} });
    expect(config).toEqual({
      appEnv: "development",
      logLevel: "info",
      promptVersion: "v1",
      maxStepsPerTask: 8,
      requireVerification: true,
    });
  });

  it("applies environment and explicit overrides while excluding secret keys", () => {
    const env = {
      APP_ENV: "production",
      LOG_LEVEL: "warn",
      AI_PROVIDER: "http-bridge",
      AI_API_KEY: "super-secret-value",
    };

    const config = loadRuntimeConfig({
      env,
      overrides: { maxStepsPerTask: 12 },
    });

    expect(config).toEqual({
      appEnv: "production",
      logLevel: "warn",
      promptVersion: "v1",
      maxStepsPerTask: 12,
      requireVerification: true,
      aiProvider: "http-bridge",
    });
    expect(config).not.toHaveProperty("AI_API_KEY");
    expect(JSON.stringify(config)).not.toContain("super-secret-value");
    expect(hasProviderApiKey(env)).toBe(true);
    expect(hasProviderApiKey({ AI_API_KEY: "   " })).toBe(false);
  });

  it("rejects invalid prompt versions, step limits, and unknown properties", () => {
    expect(() =>
      validateRuntimeConfig({
        appEnv: "development",
        logLevel: "info",
        promptVersion: "latest",
        maxStepsPerTask: 8,
        requireVerification: true,
      }),
    ).toThrow(RuntimeConfigError);

    expect(() =>
      validateRuntimeConfig({
        appEnv: "development",
        logLevel: "info",
        promptVersion: "v1",
        maxStepsPerTask: 0,
        requireVerification: true,
      }),
    ).toThrow(RuntimeConfigError);

    expect(() =>
      validateRuntimeConfig({
        appEnv: "development",
        logLevel: "info",
        promptVersion: "v1",
        maxStepsPerTask: 8,
        requireVerification: true,
        apiKey: "leaked",
      }),
    ).toThrow(RuntimeConfigError);
  });
});
