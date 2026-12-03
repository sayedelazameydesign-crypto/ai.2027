import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

export const appEnvSchema = z.enum(["development", "test", "production"]);
export const logLevelSchema = z.enum(["debug", "info", "warn", "error"]);
export const promptVersionSchema = z.string().regex(/^v\d+$/, {
  message: 'Prompt version must follow "v<number>" (e.g. "v1").',
});

export const runtimeConfigSchema = z
  .object({
    appEnv: appEnvSchema,
    logLevel: logLevelSchema,
    promptVersion: promptVersionSchema,
    maxStepsPerTask: z.number().int().min(1).max(100),
    requireVerification: z.boolean(),
    aiProvider: z.string().min(1).optional(),
    aiBaseUrl: z.string().url().optional(),
    aiModel: z.string().min(1).optional(),
  })
  .strict();

export type RuntimeConfig = z.infer<typeof runtimeConfigSchema>;

export class RuntimeConfigError extends Error {
  readonly issues: z.ZodIssue[];

  constructor(issues: z.ZodIssue[]) {
    super("Invalid runtime configuration.");
    this.name = "RuntimeConfigError";
    this.issues = issues;
  }
}

export interface LoadRuntimeConfigOptions {
  readonly configPath?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly overrides?: Partial<RuntimeConfig>;
}

export function validateRuntimeConfig(input: unknown): RuntimeConfig {
  const parsed = runtimeConfigSchema.safeParse(input);
  if (!parsed.success) {
    throw new RuntimeConfigError(parsed.error.issues);
  }
  return parsed.data;
}

/**
 * Loads non-secret runtime configuration from config/runtime.default.json,
 * overlays non-secret environment variables, and applies explicit overrides.
 * Secret credentials (such as AI_API_KEY) are intentionally excluded from
 * RuntimeConfig so they cannot leak into logs, task state, or Evidence.
 */
export function loadRuntimeConfig(
  options: LoadRuntimeConfigOptions = {},
): RuntimeConfig {
  const configPath =
    options.configPath ?? resolve(process.cwd(), "config/runtime.default.json");
  const fileRaw = JSON.parse(readFileSync(configPath, "utf8")) as Record<
    string,
    unknown
  >;
  const env = options.env ?? process.env;

  const envOverlay: Record<string, unknown> = {};
  if (env.APP_ENV && env.APP_ENV.trim().length > 0) {
    envOverlay.appEnv = env.APP_ENV.trim();
  }
  if (env.LOG_LEVEL && env.LOG_LEVEL.trim().length > 0) {
    envOverlay.logLevel = env.LOG_LEVEL.trim();
  }
  if (env.AI_PROVIDER && env.AI_PROVIDER.trim().length > 0) {
    envOverlay.aiProvider = env.AI_PROVIDER.trim();
  }
  if (env.AI_BASE_URL && env.AI_BASE_URL.trim().length > 0) {
    envOverlay.aiBaseUrl = env.AI_BASE_URL.trim();
  }
  if (env.AI_MODEL && env.AI_MODEL.trim().length > 0) {
    envOverlay.aiModel = env.AI_MODEL.trim();
  }

  return validateRuntimeConfig({
    ...fileRaw,
    ...envOverlay,
    ...options.overrides,
  });
}

/**
 * Checks whether a provider credential is present in the environment without
 * copying or returning the secret value itself.
 */
export function hasProviderApiKey(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const key = env.AI_API_KEY ?? env.GITHUB_TOKEN;
  return typeof key === "string" && key.trim().length > 0;
}
