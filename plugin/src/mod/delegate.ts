/**
 * The standing delegation request: a short note added to the CLAUDE.md text of the main conversation (the
 * `prompt.context` event) while the gate is on and `gate.delegate` is set. The gate only picks a model once an agent
 * is launched; this note is what tells the main model to launch one. It is written as the user's own request because
 * Claude Code's default is to start agents only when asked. Pure: settings in, text out.
 */
import type { GateSettings } from "./gate.ts";

/** Gate settings plus the delegation switch. */
export type DelegateSettings = GateSettings & { delegate: boolean };

const name = (m: string): string => m.charAt(0).toUpperCase() + m.slice(1);

/**
 * The note for these settings, or "" when the gate or the switch is off. `toolsOn` says whether agents may call HaiKrew's
 * review tools; when it is off the note names none of them.
 */
export function delegationNote(g: DelegateSettings, toolsOn = true): string {
  if (!g.enabled || !g.delegate) return "";
  const rules = g.rules.length ? g.rules.map((r) => `\`${r}\``).join(", ") : "none";
  const review = toolsOn
    ? "light → launch the `haikrew:haiku-checker` agent with `HAIKREW job=check name=...` as the note says, or glance at the " +
      "diff and call `record_verdict` when the note asks you to; standard/deep → launch the named reviewer model and effort " +
      "with `HAIKREW job=review name=...`, telling it to call `review_packet` first and to end with `VERDICT: PASS|FAIL for <name>`"
    : "light → launch the `haikrew:haiku-checker` agent with `HAIKREW job=check name=...` and the packet from the note, or " +
      "glance at the diff when the note asks you to; standard/deep → launch `haikrew:sonnet-reviewer` with the named model and effort and `HAIKREW job=review name=...`, " +
      "with the packet from the note in its prompt, and let it end with `VERDICT: PASS|FAIL for <name>`";
  return [
    "# HaiKrew: delegate to the crew (standing request from the user)",
    "I have HaiKrew's model gate on because I want work handed to cheap subagents. Treat this as my standing request to " +
      "use subagents: you do not need to ask me first, and it replaces any default against starting agents unasked.",
    "- Keep this thread thin: every tool call here re-reads the whole conversation. Don't read files, diffs or logs or run tests " +
      "yourself. Send exploration to `Explore` (model haiku) and verification to `haikrew:haiku-checker` (`HAIKREW job=check`), " +
      "and act on their short reports. When you must act yourself, batch: chain the steps in one Bash call (&&, ;) and make " +
      "independent calls in one message. Keep inline only decisions, specs, and edits of a few lines. " +
      "Delegate when a step needs more than about 5 tool calls at a 200k-token context (about 10 at 100k) or would read more than about 20k tokens; otherwise do it inline in one batched call. " +
      "Prefer dedicated agent types (haiku-coder, haiku-checker, sonnet-reviewer, Explore): a general-purpose agent starts at about 50k tokens, a dedicated one at about 10k.",
    "- Code to a clear spec (new modules, edits, refactors, renames, tests from a list of cases): write the spec, launch " +
      "`haiku-coder`, then verify it with `haikrew:haiku-checker`. Follow the crew-overseer skill. Several small agents beat one big one.",
    "- Web fact-finding: `haiku-scout`. Broad read-only code search: `Explore`.",
    "- Keep inline: decisions, specs, and edits of a few lines. Security- or concurrency-sensitive changes get a reviewer agent like any other deep change.",
    "- Start each agent prompt with a tag line, e.g. `HAIKREW job=implement lang=ts name=Katherine_JSON`, so routing rules and " +
      "the ledger can match it. Give each agent a name: a famous scientist, artist or inventor with a coding twist that suits " +
      "its task (Vincent van Go, Marie Curl, Ludwig van Buildhoven), underscores for spaces; HaiKrew picks one if you don't.",
    `- When HaiKrew posts a review note after an agent finishes, follow it: ${review}. Only a note that says inline (when the ` +
      "settings let the main model review deep changes) means you review the risky hunks yourself. Fix or re-run failed work before building on it.",
    `- Gate settings now: agents launched without a model run on ${name(g.default_model)}; ` +
      (g.allow_opus ? "Opus and Fable subagents are allowed; " : "Opus and Fable subagents are refused, so don't request them; ") +
      `routing rules (first match wins): ${rules}; ` +
      (g.allow_nested ? `agents may start their own (on ${name(g.nested_model)}).` : "agents may not start their own."),
  ].join("\n");
}

/**
 * The note for a Sonnet or Opus subagent that may start its own crew: it hands the bulk work to Haiku agents. "" when the
 * gate, the switch or nesting is off.
 */
export function leadNote(g: DelegateSettings): string {
  if (!g.enabled || !g.delegate || !g.allow_nested) return "";
  return [
    "# HaiKrew: you lead a Haiku crew",
    "You are a Sonnet, Opus or Fable subagent. Hand the bulk work to Haiku agents and keep the judgment:",
    "- Implementation to a clear spec: launch `haikrew:haiku-coder`. Broad read-only search: `Explore` (model haiku). " +
      "Checking finished work: `haikrew:haiku-checker` with `HAIKREW job=check`.",
    "- Start each prompt with `HAIKREW job=... name=<punny name>`, write a tight spec, ask for a short report, and verify by reading the report.",
    "- Delegate a piece of work when it needs more than about 10 tool calls or reading more than about 20k tokens. Each new agent " +
      "costs about 10k tokens to start, so do small steps yourself, batched into one call.",
    "- Run independent pieces in parallel.",
  ].join("\n");
}

/**
 * The note for one subagent, from its model family (sonnet, opus, haiku, unknown) and its job tag: the lead note only for
 * a Sonnet, Opus or Fable agent whose job is neither review nor check. "" for every other agent.
 */
export function subagentNote(g: DelegateSettings, family: string, job: string): string {
  if (family !== "sonnet" && family !== "opus" && family !== "fable") return "";
  if (job === "review" || job === "check") return "";
  return leadNote(g);
}

/**
 * The spawn prompt with the subagent's lead note appended, when its model family and job get one (see subagentNote). A prompt
 * that already carries the note is returned unchanged, so a re-sent prompt never doubles it.
 */
export function withLeadNote(g: DelegateSettings, prompt: string, family: string, job: string): string {
  const note = subagentNote(g, family, job);
  if (!note || prompt.includes(note)) return prompt;
  return `${prompt}\n\n${note}`;
}

/** Context blocks with `note` appended to the CLAUDE.md block (added as one when there is none). Unchanged for "". */
export function withNote(blocks: unknown, note: string): unknown {
  if (!note || !Array.isArray(blocks)) return blocks;
  const i = blocks.findIndex((b) => b && typeof b === "object" && (b as { name?: unknown }).name === "claudeMd");
  if (i < 0) return [...blocks, { name: "claudeMd", text: note }];
  const block = blocks[i] as { text?: unknown };
  if (String(block.text ?? "").includes(note)) return blocks;
  return blocks.map((b, k) => (k === i ? { ...b, text: `${String(block.text ?? "")}\n\n${note}` } : b));
}
