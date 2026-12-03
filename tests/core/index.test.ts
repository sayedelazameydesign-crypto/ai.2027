import { describe, expect, it } from "vitest";

import * as coreSurface from "../../src/core";
import * as rootSurface from "../../src";

describe("Public module boundaries", () => {
  it("exposes core contracts without leaking internal invokeTool", () => {
    expect(coreSurface.Orchestrator).toBeDefined();
    expect(coreSurface.DeterministicAgent).toBeDefined();
    expect(coreSurface.transition).toBeTypeOf("function");
    expect(coreSurface.validateDecision).toBeTypeOf("function");
    expect(coreSurface).not.toHaveProperty("invokeTool");
  });

  it("exposes adapters, config, and runtime runner from root barrel without invokeTool", () => {
    expect(rootSurface.TaskRunner).toBeDefined();
    expect(rootSurface.ModelDecisionAgent).toBeDefined();
    expect(rootSurface.createWorkspaceTools).toBeTypeOf("function");
    expect(rootSurface.loadVersionedPrompt).toBeTypeOf("function");
    expect(rootSurface.loadRuntimeConfig).toBeTypeOf("function");
    expect(rootSurface).not.toHaveProperty("invokeTool");
  });
});
