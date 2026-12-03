import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, relative, resolve, sep } from "node:path";
import { z } from "zod";

import { AgentToolDescription } from "../core/agent";
import { MapToolRegistry, ToolRegistry } from "../core/orchestrator";
import { Tool } from "../core/tool";

export class WorkspaceBoundaryError extends Error {
  readonly requestedPath: string;

  constructor(requestedPath: string) {
    super(`Path "${requestedPath}" escapes the configured workspace root.`);
    this.name = "WorkspaceBoundaryError";
    this.requestedPath = requestedPath;
  }
}

export class SecretAccessDeniedError extends Error {
  readonly requestedPath: string;

  constructor(requestedPath: string) {
    super(`Access to sensitive path "${requestedPath}" is denied.`);
    this.name = "SecretAccessDeniedError";
    this.requestedPath = requestedPath;
  }
}

const DEFAULT_IGNORED_NAMES = new Set([".git", "node_modules"]);
const DEFAULT_MAX_READ_BYTES = 65_536;

const REQUIRED_REPO_FILES = [
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  ".env.example",
  "docs/decisions.md",
] as const;

const REQUIRED_REPO_DIRS = ["src", "tests", "config", "prompts"] as const;

function isSensitiveRelativePath(relPosixPath: string): boolean {
  const normalized = relPosixPath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  const file = segments[segments.length - 1] ?? "";

  if (file === ".env.example") {
    return false;
  }
  if (file === ".env" || file.startsWith(".env.")) {
    return true;
  }
  if (file.endsWith(".pem") || file.endsWith(".key")) {
    return true;
  }
  if (
    file === ".git-credentials" ||
    file === ".netrc" ||
    normalized === ".git/config" ||
    normalized === ".git/credentials"
  ) {
    return true;
  }
  return false;
}

export function resolveSafeWorkspacePath(
  workspaceRoot: string,
  requestedPath: string,
): { readonly absolutePath: string; readonly relativePath: string } {
  const canonicalRoot = existsSync(workspaceRoot)
    ? realpathSync(workspaceRoot)
    : resolve(workspaceRoot);
  const candidate = resolve(canonicalRoot, requestedPath);

  if (
    candidate !== canonicalRoot &&
    !candidate.startsWith(canonicalRoot + sep)
  ) {
    throw new WorkspaceBoundaryError(requestedPath);
  }

  const resolvedTarget = existsSync(candidate)
    ? realpathSync(candidate)
    : candidate;

  if (
    resolvedTarget !== canonicalRoot &&
    !resolvedTarget.startsWith(canonicalRoot + sep)
  ) {
    throw new WorkspaceBoundaryError(requestedPath);
  }

  const rel = relative(canonicalRoot, resolvedTarget).replace(/\\/g, "/");
  if (isSensitiveRelativePath(rel)) {
    throw new SecretAccessDeniedError(requestedPath);
  }

  return {
    absolutePath: resolvedTarget,
    relativePath: rel === "" ? "." : rel,
  };
}

export interface WorkspaceToolsOptions {
  readonly workspaceRoot: string;
  readonly maxReadBytes?: number;
}

export interface WorkspaceDirectoryEntry {
  readonly name: string;
  readonly kind: "file" | "directory";
}

export interface ListFilesOutput {
  readonly directory: string;
  readonly entries: readonly WorkspaceDirectoryEntry[];
}

export interface ReadFileOutput {
  readonly path: string;
  readonly content: string;
  readonly sizeBytes: number;
}

export interface CheckStructureOutput {
  readonly valid: boolean;
  readonly missing: readonly string[];
}

export function createListFilesTool(
  options: WorkspaceToolsOptions,
): Tool<{ directory: string }, ListFilesOutput> {
  return {
    name: "repo.list_files",
    description:
      "List files and directories at a relative path inside the repository workspace.",
    inputSchema: z.object({
      directory: z.string().min(1).default("."),
    }),
    execute: (input) => {
      const { absolutePath, relativePath } = resolveSafeWorkspacePath(
        options.workspaceRoot,
        input.directory,
      );
      const dirents = readdirSync(absolutePath, { withFileTypes: true });
      const entries: WorkspaceDirectoryEntry[] = [];

      for (const entry of dirents) {
        if (DEFAULT_IGNORED_NAMES.has(entry.name)) {
          continue;
        }
        const childRel =
          relativePath === "." ? entry.name : `${relativePath}/${entry.name}`;
        if (isSensitiveRelativePath(childRel)) {
          continue;
        }
        if (entry.isDirectory()) {
          entries.push({ name: entry.name, kind: "directory" });
        } else if (entry.isFile()) {
          entries.push({ name: entry.name, kind: "file" });
        }
      }

      entries.sort((a, b) => a.name.localeCompare(b.name));
      return { directory: relativePath, entries };
    },
  };
}

export function createReadFileTool(
  options: WorkspaceToolsOptions,
): Tool<{ path: string }, ReadFileOutput> {
  const maxBytes = options.maxReadBytes ?? DEFAULT_MAX_READ_BYTES;

  return {
    name: "repo.read_file",
    description:
      "Read a UTF-8 text file inside the repository workspace with secret and boundary guards.",
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    execute: (input) => {
      const { absolutePath, relativePath } = resolveSafeWorkspacePath(
        options.workspaceRoot,
        input.path,
      );
      const stats = statSync(absolutePath);
      if (!stats.isFile()) {
        throw new Error(`Path "${relativePath}" is not a regular file.`);
      }
      if (stats.size > maxBytes) {
        throw new Error(
          `File "${basename(absolutePath)}" (${stats.size} bytes) exceeds limit of ${maxBytes} bytes.`,
        );
      }
      const content = readFileSync(absolutePath, "utf8");
      return {
        path: relativePath,
        content,
        sizeBytes: stats.size,
      };
    },
  };
}

export function createCheckStructureTool(
  options: WorkspaceToolsOptions,
): Tool<Record<string, never>, CheckStructureOutput> {
  return {
    name: "repo.check_structure",
    description:
      "Validate that required ai.2027 repository files and directories exist.",
    inputSchema: z.object({}).strict(),
    execute: () => {
      const missing: string[] = [];

      for (const requiredFile of REQUIRED_REPO_FILES) {
        const { absolutePath } = resolveSafeWorkspacePath(
          options.workspaceRoot,
          requiredFile,
        );
        if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
          missing.push(requiredFile);
        }
      }

      for (const requiredDir of REQUIRED_REPO_DIRS) {
        const { absolutePath } = resolveSafeWorkspacePath(
          options.workspaceRoot,
          requiredDir,
        );
        if (!existsSync(absolutePath) || !statSync(absolutePath).isDirectory()) {
          missing.push(`${requiredDir}/`);
        }
      }

      return {
        valid: missing.length === 0,
        missing,
      };
    },
  };
}

export function createWorkspaceTools(
  options: WorkspaceToolsOptions,
): readonly Tool<unknown, unknown>[] {
  return [
    createListFilesTool(options) as Tool<unknown, unknown>,
    createReadFileTool(options) as Tool<unknown, unknown>,
    createCheckStructureTool(options) as Tool<unknown, unknown>,
  ];
}

export function createWorkspaceToolRegistry(
  options: WorkspaceToolsOptions,
): ToolRegistry {
  const tools = createWorkspaceTools(options);
  return new MapToolRegistry(
    new Map(tools.map((tool) => [tool.name, tool])),
  );
}

/**
 * Strips executable behavior and schema internals so an Agent receives only
 * read-only tool capability descriptions.
 */
export function describeTools(
  tools: readonly Pick<Tool<unknown, unknown>, "name" | "description">[],
): readonly AgentToolDescription[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
  }));
}
