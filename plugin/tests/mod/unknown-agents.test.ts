/** A SubagentStop with no agent type and no readable transcript is logged under unknown_agents, with no ledger run or review. */
import { expect, test } from "claude-code/testing";
import { resetCrew } from "../../src/mod/crew.ts";
import { resetEffort } from "../../src/mod/effort.ts";
import { resetSeams } from "../../src/mod/seam.ts";

const SETTINGS = { gate: { enabled: false }, ledger: { enabled: true } };

test("an untyped stop with no transcript logs unknown_agents and writes no ledger run", async (ctx: any, on: any) => {
  resetCrew();
  resetEffort();
  resetSeams();
  const stored: Record<string, any> = { settings: SETTINGS };
  const logs: string[] = [];
  on("store.get", async (_$: any, e: any) => ({ value: stored[e.key] }));
  on("store.set", async (_$: any, e: any) => { stored[e.key] = e.value; return { value: undefined }; });
  on("fs.read", async () => ({ deny: "no such file" }));
  on("ui.log", async (_$: any, e: any) => { logs.push(String(e.message ?? e.text ?? e)); return { value: undefined }; });
  on("ui.invalidate", async () => ({ value: undefined }));
  on("classic.SubagentStop", async () => ({ value: null }));
  await ctx.classic.SubagentStop({ agent_id: "abcdef1234567890", session_id: "s1", agent_type: "", model: "" });
  expect(stored.ledger).toBeUndefined();
  expect(stored.unknown_agents).toHaveLength(1);
  expect(stored.unknown_agents[0]).toMatchObject({ agent_id: "abcdef1234567890", session_id: "s1", agent_type: "", model: "" });
  expect(stored.unknown_agents[0].keys).toEqual(expect.arrayContaining(["agent_id", "session_id", "agent_type", "model"]));
  expect(logs.join("\n")).toContain("agent abcdef12 stopped with no type and no transcript (model none); logged under unknown_agents.");
});
