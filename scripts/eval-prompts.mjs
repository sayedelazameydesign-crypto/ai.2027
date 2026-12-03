#!/usr/bin/env node
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

const root = resolve(process.cwd());
const promptsDir = join(root, "prompts");
const failures = [];
const results = [];

function sha256(content) {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function fail(message) {
  failures.push(message);
}

if (!existsSync(promptsDir)) {
  console.error("No prompts/ directory found.");
  process.exit(1);
}

const versionDirs = readdirSync(promptsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

if (versionDirs.length === 0) {
  console.error("No versioned prompt directories found under prompts/.");
  process.exit(1);
}

for (const version of versionDirs) {
  if (!/^v\d+$/.test(version)) {
    fail(`Invalid prompt directory "prompts/${version}". Expected "v<number>".`);
    continue;
  }

  const versionPath = join(promptsDir, version);
  const files = readdirSync(versionPath);
  const promptFiles = files.filter((name) => name.endsWith(".md"));
  const evalFiles = files.filter((name) => name.endsWith(".eval.json"));

  if (promptFiles.length === 0) {
    fail(`Prompt directory "prompts/${version}" has no .md prompt file.`);
  }
  if (evalFiles.length === 0) {
    fail(`Prompt directory "prompts/${version}" has no .eval.json evaluation fixture.`);
  }

  for (const evalFile of evalFiles) {
    const evalPath = join(versionPath, evalFile);
    let suite;
    try {
      suite = JSON.parse(readFileSync(evalPath, "utf8"));
    } catch (error) {
      fail(`Invalid JSON in prompts/${version}/${evalFile}: ${error.message}`);
      continue;
    }

    if (!suite.version || !suite.promptName || !Array.isArray(suite.cases)) {
      fail(`Eval fixture prompts/${version}/${evalFile} must define version, promptName, and cases[].`);
      continue;
    }

    const promptPath = join(versionPath, suite.promptName);
    if (!existsSync(promptPath)) {
      fail(`Eval fixture prompts/${version}/${evalFile} references missing prompt "${suite.promptName}".`);
      continue;
    }

    const promptContent = readFileSync(promptPath, "utf8");
    const digest = sha256(promptContent);

    for (const testCase of suite.cases) {
      if (!testCase.id || !testCase.task || typeof testCase.modelOutput !== "string") {
        fail(`Case in ${evalFile} is missing id, task, or modelOutput.`);
        continue;
      }

      let parsed;
      try {
        const trimmed = testCase.modelOutput.trim();
        const fenced = /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/.exec(trimmed);
        parsed = JSON.parse(fenced ? fenced[1].trim() : trimmed);
      } catch (error) {
        if (testCase.expectedError === "ModelOutputParseError") {
          results.push({ version, id: testCase.id, status: "pass", note: "expected parse error" });
          continue;
        }
        fail(`Case "${testCase.id}" in ${evalFile} has invalid modelOutput JSON: ${error.message}`);
        continue;
      }

      if (testCase.expectedError === "DecisionTaskMismatchError") {
        const taskId = parsed?.result?.taskId;
        if (taskId && taskId !== testCase.task.id) {
          results.push({ version, id: testCase.id, status: "pass", note: "task mismatch detected" });
        } else {
          fail(`Case "${testCase.id}" expected DecisionTaskMismatchError but taskId matched.`);
        }
        continue;
      }

      if (testCase.expectedOutcomeKind === "rejected") {
        if (parsed?.kind !== "tool_request" && parsed?.kind !== "final") {
          results.push({ version, id: testCase.id, status: "pass", note: "malformed decision rejected" });
        } else {
          fail(`Case "${testCase.id}" expected rejection but parsed kind was "${parsed?.kind}".`);
        }
        continue;
      }

      if (testCase.expectedOutcomeKind === "execution" && parsed?.kind !== "tool_request") {
        fail(`Case "${testCase.id}" expected tool_request but got "${parsed?.kind}".`);
        continue;
      }
      if (testCase.expectedOutcomeKind === "result" && parsed?.kind !== "final") {
        fail(`Case "${testCase.id}" expected final but got "${parsed?.kind}".`);
        continue;
      }

      results.push({ version, id: testCase.id, status: "pass", note: `prompt sha256:${digest.slice(0, 12)}...` });
    }
  }
}

const passed = results.filter((r) => r.status === "pass").length;
const total = results.length;

console.log(`Prompt evaluation: ${passed}/${total} fixtures passed across ${versionDirs.length} version(s).`);
for (const r of results) {
  console.log(`  - [${r.status}] ${r.version}/${r.id} (${r.note})`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "## ai.2027 Prompt Evaluation (offline fixtures)",
    "",
    `- **Versions evaluated:** \`${versionDirs.join(", ")}\``,
    `- **Fixtures passed:** \`${passed}/${total}\``,
    `- **Status:** \`${failures.length === 0 ? "pass" : "fail"}\``,
    "",
    "| Version | Case | Status | Note |",
    "| ------- | ---- | ------ | ---- |",
    ...results.map((r) => `| ${r.version} | ${r.id} | ${r.status} | ${r.note} |`),
    "",
  ];
  if (failures.length > 0) {
    lines.push("### Failures", "", ...failures.map((f) => `- ${f}`), "");
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"), "utf8");
}

if (failures.length > 0) {
  console.error("Prompt evaluation failed:");
  for (const message of failures) {
    console.error(`  - ${message}`);
  }
  process.exit(1);
}

console.log("Prompt evaluation passed.");
