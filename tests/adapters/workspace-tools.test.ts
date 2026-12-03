import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  SecretAccessDeniedError,
  WorkspaceBoundaryError,
  createCheckStructureTool,
  createListFilesTool,
  createReadFileTool,
  createWorkspaceTools,
  describeTools,
} from "../../src/adapters/workspace-tools";

const tempDirs: string[] = [];

function makeTempWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai2027-ws-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("Workspace tools adapter", () => {
  it("lists workspace entries while filtering .git, node_modules, and secrets", async () => {
    const ws = makeTempWorkspace();
    mkdirSync(join(ws, ".git"));
    mkdirSync(join(ws, "node_modules"));
    mkdirSync(join(ws, "src"));
    writeFileSync(join(ws, "README.md"), "# Demo\n", "utf8");
    writeFileSync(join(ws, ".env.example"), "APP_ENV=development\n", "utf8");
    writeFileSync(join(ws, ".env"), "AI_API_KEY=secret\n", "utf8");
    writeFileSync(join(ws, "private.key"), "secret-key\n", "utf8");

    const listTool = createListFilesTool({ workspaceRoot: ws });
    const output = await listTool.execute({ directory: "." });

    expect(output).toEqual({
      directory: ".",
      entries: [
        { name: ".env.example", kind: "file" },
        { name: "README.md", kind: "file" },
        { name: "src", kind: "directory" },
      ],
    });
  });

  it("reads safe files and .env.example while blocking path traversal, symlinks, and secrets", async () => {
    const ws = makeTempWorkspace();
    const outside = makeTempWorkspace();
    writeFileSync(join(ws, "notes.txt"), "hello workspace", "utf8");
    writeFileSync(join(ws, ".env.example"), "APP_ENV=development\n", "utf8");
    writeFileSync(join(ws, ".env"), "AI_API_KEY=secret\n", "utf8");
    writeFileSync(join(ws, "cert.pem"), "secret-cert\n", "utf8");
    writeFileSync(join(outside, "outside.txt"), "escaped", "utf8");
    symlinkSync(join(outside, "outside.txt"), join(ws, "escape-link.txt"));

    const readTool = createReadFileTool({ workspaceRoot: ws, maxReadBytes: 32 });

    expect(await readTool.execute({ path: "notes.txt" })).toEqual({
      path: "notes.txt",
      content: "hello workspace",
      sizeBytes: 15,
    });

    expect((await readTool.execute({ path: ".env.example" })).path).toBe(
      ".env.example",
    );

    expect(() => readTool.execute({ path: "../outside.txt" })).toThrow(
      WorkspaceBoundaryError,
    );
    expect(() => readTool.execute({ path: "escape-link.txt" })).toThrow(
      WorkspaceBoundaryError,
    );
    expect(() => readTool.execute({ path: ".env" })).toThrow(
      SecretAccessDeniedError,
    );
    expect(() => readTool.execute({ path: "cert.pem" })).toThrow(
      SecretAccessDeniedError,
    );

    writeFileSync(join(ws, "large.txt"), "x".repeat(64), "utf8");
    expect(() => readTool.execute({ path: "large.txt" })).toThrow(
      /exceeds limit/,
    );
  });

  it("validates repository structure on the real repository and detects missing paths", async () => {
    const realCheck = createCheckStructureTool({
      workspaceRoot: resolve(process.cwd()),
    });
    expect(await realCheck.execute({})).toEqual({
      valid: true,
      missing: [],
    });

    const emptyWs = makeTempWorkspace();
    const emptyCheck = createCheckStructureTool({ workspaceRoot: emptyWs });
    const result = await emptyCheck.execute({});
    expect(result.valid).toBe(false);
    expect(result.missing).toContain("README.md");
    expect(result.missing).toContain("src/");
  });

  it("describes tools without exposing execute functions or schemas to Agents", () => {
    const ws = makeTempWorkspace();
    const tools = createWorkspaceTools({ workspaceRoot: ws });
    const descriptions = describeTools(tools);

    expect(descriptions).toHaveLength(3);
    for (const desc of descriptions) {
      expect(desc).toHaveProperty("name");
      expect(desc).toHaveProperty("description");
      expect(desc).not.toHaveProperty("execute");
      expect(desc).not.toHaveProperty("inputSchema");
    }
  });
});
