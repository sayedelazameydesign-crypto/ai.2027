import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";

export interface LoadedPrompt {
  readonly version: string;
  readonly name: string;
  readonly content: string;
  readonly sha256: string;
  readonly relativeUri: string;
}

export class PromptLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromptLoadError";
  }
}

const VERSION_PATTERN = /^v\d+$/;
const PROMPT_FILE_PATTERN = /^[a-zA-Z0-9._-]+\.md$/;

export function loadVersionedPrompt(
  version: string,
  name: string,
  promptsRoot: string = resolve(process.cwd(), "prompts"),
): LoadedPrompt {
  if (!VERSION_PATTERN.test(version)) {
    throw new PromptLoadError(
      `Invalid prompt version "${version}". Expected "v<number>" (e.g. "v1").`,
    );
  }
  if (!PROMPT_FILE_PATTERN.test(name) || name.includes("..")) {
    throw new PromptLoadError(
      `Invalid prompt filename "${name}". Expected a markdown filename inside prompts/${version}/.` ,
    );
  }

  const rootPath = resolve(promptsRoot);
  const filePath = resolve(rootPath, version, name);
  if (!filePath.startsWith(rootPath + sep)) {
    throw new PromptLoadError("Resolved prompt path escapes prompts directory.");
  }

  let content: string;
  try {
    content = readFileSync(filePath, "utf8");
  } catch (error) {
    throw new PromptLoadError(
      `Unable to read prompt "prompts/${version}/${name}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  return {
    version,
    name,
    content,
    sha256,
    relativeUri: `prompts/${version}/${name}#sha256:${sha256}`,
  };
}
