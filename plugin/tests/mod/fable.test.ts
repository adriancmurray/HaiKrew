/** Fable is its own colour family, refused like Opus while gate.allow_opus is off, and untyped roster rows are not drawn. */
import { expect, test } from "claude-code/testing";
import { modelFamily, typedRows } from "../../src/mod/crew.ts";
import type { Row } from "../../src/mod/crew.ts";
import { gate } from "../../src/mod/gate.ts";
import { bandScene } from "../../src/mod/band/scene.ts";
import type { GateSettings } from "../../src/mod/gate.ts";
import { defaults } from "../../src/schema.ts";
import type { Settings } from "../../src/schema.ts";

const passThrough = (e: any) => ({ next: e });

/** The gate settings at their schema default, turned on. */
function gateOn(): GateSettings {
  return { ...defaults().gate, enabled: true } as unknown as GateSettings;
}

/** The deny reason of a gate reply, or "" when the reply passed the spawn on. */
function denial(reply: unknown): string {
  return (reply as { deny?: string }).deny ?? "";
}

test("modelFamily names a Fable model fable, whatever its case", () => {
  expect(modelFamily("claude-fable-5-2")).toBe("fable");
  expect(modelFamily("Fable")).toBe("fable");
  expect(modelFamily("claude-haiku-5-5")).toBe("haiku");
});

test("a named Fable model is refused while allow_opus is off, and allowed when it is on", () => {
  const cfg = gateOn();
  expect(denial(gate(cfg, { subagentType: "general", model: "claude-fable-5-2" }, passThrough))).toMatch(/Opus and Fable/);
  expect(gate({ ...cfg, allow_opus: true }, { subagentType: "general", model: "claude-fable-5-2" }, passThrough))
    .toEqual({ next: { subagentType: "general", model: "claude-fable-5-2" } });
});

test("a fork that names a Fable model is refused while allow_opus is off", () => {
  expect(denial(gate(gateOn(), { subagentType: "general", fork: true, model: "fable" }, passThrough))).toMatch(/Fable/);
});

test("typedRows drops rows with an empty or unknown type and keeps the rest", () => {
  const row = (id: string, type: string): Row => ({
    id, depth: 0, name: id, type, model: "haiku", task: "", state: "working", elapsedMs: 0,
    calls: 0, last: "", tokens: 0, cached: 0, over: false,
  } as Row);
  expect(typedRows([row("a", "haiku-coder"), row("b", ""), row("c", "unknown"), row("d", "agent")]).map((r) => r.id))
    .toEqual(["a", "d"]);
});

test("the band draws the typed rows only, and an untyped row is left out of the scene", () => {
  const row = (id: string, type: string): Row => ({
    id, depth: 0, name: id, type, model: "haiku", task: "", state: "working", elapsedMs: 0,
    calls: 0, last: "Read a.ts", tokens: 0, cached: 0, over: false,
  } as Row);
  const band = { ...defaults().band, sky: "night", scenery: "city", season: "winter", clouds: true } as Settings["band"];
  const crew = { rows: [row("a", "haiku-coder"), row("b", ""), row("c", "unknown")], working: 3, lead: { state: "directing", model: "opus" } };
  const scene = bandScene(crew as any, { width: 1000, band, now: new Date(2026, 0, 12, 23, 0).getTime(), bubble: false });
  expect(scene.spots.map((s) => s.id)).toEqual(["lead", "a"]);
  expect(scene.overflow).toBe(0);
});
