#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

const root = resolve(process.cwd());
const errors = [];

function fail(message) {
  errors.push(message);
}

function collectFiles(dirPath, predicate = () => true) {
  const results = [];
  if (!existsSync(dirPath)) return results;

  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const full = join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, predicate));
    } else if (entry.isFile() && predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

function extractModuleSpecifiers(source) {
  const specs = [];
  const pattern = /(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    specs.push(match[1]);
  }
  return specs;
}

// 1. Repository structure contract
const requiredFiles = [
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  ".env.example",
  "AGENTS.md",
  "docs/decisions.md",
];
const requiredDirs = ["src", "tests", "config", "prompts"];

for (const rel of requiredFiles) {
  const full = join(root, rel);
  if (!existsSync(full) || !statSync(full).isFile()) {
    fail(`Missing required repository file: ${rel}`);
  }
}

for (const rel of requiredDirs) {
  const full = join(root, rel);
  if (!existsSync(full) || !statSync(full).isDirectory()) {
    fail(`Missing required repository directory: ${rel}/`);
  }
}

// 2. Core purity & vendor-neutrality contract (src/core/**)
const coreFiles = collectFiles(
  join(root, "src/core"),
  (file) => extname(file) === ".ts",
);
for (const file of coreFiles) {
  const rel = relative(root, file).replace(/\\/g, "/");
  const content = readFileSync(file, "utf8");
  for (const spec of extractModuleSpecifiers(content)) {
    const allowed = spec.startsWith("./") || spec === "zod";
    if (!allowed) {
      fail(
        `Core purity violation in ${rel}: disallowed import "${spec}". src/core must remain vendor-neutral and free of I/O or outer-layer imports.`,
      );
    }
  }
}

// 3. Execution boundary contract (orchestrator.internal is private to src/core/orchestrator.ts)
const allSrcTsFiles = collectFiles(
  join(root, "src"),
  (file) => extname(file) === ".ts",
);
for (const file of allSrcTsFiles) {
  const rel = relative(root, file).replace(/\\/g, "/");
  const content = readFileSync(file, "utf8");
  for (const spec of extractModuleSpecifiers(content)) {
    if (
      spec.includes("orchestrator.internal") &&
      rel !== "src/core/orchestrator.ts"
    ) {
      fail(
        `Execution boundary violation in ${rel}: "${spec}" may only be imported by src/core/orchestrator.ts.`,
      );
    }
  }
}

// 4. Agent purity contract (Agent implementations must never import Orchestrator or Tool execution)
const agentImplementationFiles = [
  "src/core/agent.ts",
  "src/core/deterministic-agent.ts",
  "src/adapters/model-agent.ts",
  "src/adapters/http-model-client.ts",
];
for (const rel of agentImplementationFiles) {
  const full = join(root, rel);
  if (!existsSync(full)) continue;
  const content = readFileSync(full, "utf8");
  for (const spec of extractModuleSpecifiers(content)) {
    if (spec.includes("orchestrator") || spec.endsWith("/tool") || spec === "./tool") {
      fail(
        `Agent boundary violation in ${rel}: Agent modules must not import tool execution or orchestrator modules ("${spec}").`,
      );
    }
  }
}

// 5. Prompt versioning contract (prompts/v<N>/ with prompt + eval fixture)
const promptsDir = join(root, "prompts");
if (existsSync(promptsDir)) {
  for (const entry of readdirSync(promptsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!/^v\d+$/.test(entry.name)) {
      fail(
        `Invalid prompt directory "prompts/${entry.name}". Expected versioned directory such as "prompts/v1".`,
      );
      continue;
    }
    const versionFiles = readdirSync(join(promptsDir, entry.name));
    if (!versionFiles.some((name) => name.endsWith(".md"))) {
      fail(`Prompt directory "prompts/${entry.name}" has no .md prompt file.`);
    }
    if (!versionFiles.some((name) => name.endsWith(".eval.json"))) {
      fail(
        `Prompt directory "prompts/${entry.name}" has no .eval.json evaluation fixture.`,
      );
    }
  }
}

// 6. JSON validity check
const jsonFiles = [
  join(root, "package.json"),
  join(root, "tsconfig.json"),
  ...collectFiles(join(root, "config"), (file) => extname(file) === ".json"),
  ...collectFiles(join(root, "prompts"), (file) => extname(file) === ".json"),
];
for (const file of jsonFiles) {
  if (!existsSync(file)) continue;
  const rel = relative(root, file).replace(/\\/g, "/");
  try {
    JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    fail(
      `Invalid JSON in ${rel}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

// 7. Git secret, conflict, and formatting hygiene check
if (existsSync(join(root, ".git"))) {
  const tracked = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    {
      cwd: root,
      encoding: "utf8",
    },
  )
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const privateKeyRegex = new RegExp(
    "-".repeat(5) + "BEGIN [A-Z0-9 ]*PRIVATE KEY" + "-".repeat(5),
  );
  const conflictStart = "<".repeat(7) + " ";
  const conflictEnd = ">".repeat(7) + " ";

  for (const rel of tracked) {
    const base = rel.split("/").pop() ?? "";
    if ((base === ".env" || base.startsWith(".env.")) && base !== ".env.example") {
      fail(`Tracked secret environment file detected: ${rel}`);
    }
    if (base.endsWith(".pem") || base.endsWith(".key")) {
      fail(`Tracked key material detected: ${rel}`);
    }

    const full = join(root, rel);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    const text = readFileSync(full, "utf8");
    if (text.length === 0) continue;

    if (privateKeyRegex.test(text)) {
      fail(`Private key header detected in file: ${rel}`);
    }
    if (text.includes(conflictStart) || text.includes(conflictEnd)) {
      fail(`Unresolved merge conflict marker detected in file: ${rel}`);
    }
    if (!text.endsWith("\n")) {
      fail(`Missing trailing newline at end of file: ${rel}`);
    }
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      if (/[ \t]+$/.test(lines[i])) {
        fail(`Trailing whitespace in ${rel}:${i + 1}`);
        break;
      }
    }
  }
}

if (errors.length > 0) {
  console.error("Repository lint failed:");
  for (const message of errors) {
    console.error(`  - ${message}`);
  }
  process.exit(1);
}

console.log(
  "Repository lint passed: core purity, execution boundary, prompt governance, and secret hygiene verified.",
);
