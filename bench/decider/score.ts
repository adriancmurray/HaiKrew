/**
 * Scores a decider runs file against a reference labelling: latency percentiles, timeouts, agreement with the reference
 * (overall, when confident, and per question) and stability across repeats. Run from the repository root:
 * `node bench/decider/score.ts <runs.jsonl> [--json]`.
 */
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { MODELS, QUESTION_KINDS } from "./models.ts";
import type { QuestionId } from "./models.ts";
import type { RunRow } from "./run.ts";

/** The labelled answers for one bench item. */
export type RefItem = {
  model: string;
  effort: number;
  needs_review: boolean;
  size: number;
  terminal_heavy: boolean;
  has_tests: boolean;
  spec_clarity: number;
};

/** The reference labelling: who labelled it and the label per item id. */
export type Reference = { labeller?: string; items: Record<string, RefItem> };

/** One question's value as read from an answer, with the model's confidence in it (null when not given). */
export type Answer = { value: unknown; confidence: number | null };

/** The scores for one model. Shares are 0-1, and null where the denominator is empty. */
export type ModelSummary = {
  calls: number;
  errors: number;
  cold_p50: number | null;
  cold_p90: number | null;
  warm_p50: number | null;
  warm_p90: number | null;
  within_timeout: number | null;
  model_agree: number | null;
  model_confident: number | null;
  model_agree_confident: number | null;
  /** Share of all calls HaiKrew could act on: ok, within the timeout, and a model answer at or above the minimum confidence. */
  usable: number | null;
  /** Share of ok rows whose highest model probability reaches the minimum: the same floor on a like-for-like quantity. */
  model_top: number | null;
  /** Agreement with the reference among those rows. */
  model_agree_top: number | null;
  effort_confident: number | null;
  all_agree: number | null;
  per_question: Record<QuestionId, number | null>;
  within_one: { effort: number | null; size: number | null; spec_clarity: number | null };
  stable: number | null;
  mean_input_tokens: number | null;
  cost_per_1k: number | null;
};

/** The latency, timeout, stability and cost fields of a model summary. */
type LatencyFields = Pick<
  ModelSummary,
  "cold_p50" | "cold_p90" | "warm_p50" | "warm_p90" | "within_timeout" | "stable" | "mean_input_tokens" | "cost_per_1k"
>;

/** The question kinds that a choice, score or noul answer can take. */
export type QuestionKind = (typeof QUESTION_KINDS)[QuestionId];

/** A decoded ok row that has a reference item. */
type Scored = { ref: RefItem; read: Record<QuestionId, Answer> };

const QUESTIONS = Object.keys(QUESTION_KINDS) as QuestionId[];
const WITHIN_ONE: ("effort" | "size" | "spec_clarity")[] = ["effort", "size", "spec_clarity"];
const NO_ANSWER: Answer = { value: null, confidence: null };

/** The value as a plain object, or null for anything else. */
function asObject(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** The confidence as a number, or null when it is not one. */
function confidenceOf(v: unknown): number | null {
  return typeof v === "number" ? v : null;
}

/** The level with the highest probability, or the rounded score clamped to 0-3 when there are no probabilities. */
function scoreValue(a: Record<string, unknown>): number | null {
  const probs = asObject(a.probabilities);
  if (probs) {
    let best: number | null = null;
    let bestP = -Infinity;
    for (const [key, p] of Object.entries(probs)) {
      if (typeof p === "number" && p > bestP) {
        bestP = p;
        best = Number(key);
      }
    }
    return best;
  }
  if (typeof a.score === "number") return Math.min(3, Math.max(0, Math.round(a.score)));
  return null;
}

/** The value and confidence of one answer, read according to its question kind. */
export function readAnswer(answer: unknown, kind: QuestionKind): Answer {
  const a = asObject(answer);
  if (!a) return NO_ANSWER;
  if (kind === "choice") return { value: a.choice ?? null, confidence: confidenceOf(a.confidence) };
  if (kind === "noul") {
    if (typeof a.noul !== "number") return NO_ANSWER;
    return { value: a.noul >= 0.5, confidence: Math.max(a.noul, 1 - a.noul) };
  }
  return { value: scoreValue(a), confidence: confidenceOf(a.confidence) };
}

/** The nearest-rank percentile of the values, or null when there are none. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

/** A ratio, or null when the denominator is zero. */
function share(part: number, whole: number): number | null {
  return whole === 0 ? null : part / whole;
}

/** The reference value for a question id. */
function refValue(ref: RefItem, q: QuestionId): unknown {
  return (ref as unknown as Record<string, unknown>)[q];
}

/** The rows that are confident in a question, meaning their confidence is at least minConfidence. */
function confident(scored: Scored[], q: QuestionId, minConfidence: number): Scored[] {
  return scored.filter((s) => s.read[q].confidence !== null && s.read[q].confidence! >= minConfidence);
}

/** The share of scored rows whose value for a question equals the reference. */
function agreement(scored: Scored[], q: QuestionId): number | null {
  return share(scored.filter((s) => s.read[q].value === refValue(s.ref, q)).length, scored.length);
}

/** The share of scored rows whose value for a question is within one level of the reference. */
function withinOne(scored: Scored[], q: QuestionId): number | null {
  const near = scored.filter((s) => {
    const v = s.read[q].value;
    return typeof v === "number" && Math.abs(v - (refValue(s.ref, q) as number)) <= 1;
  });
  return share(near.length, scored.length);
}

/** The share of items whose ok rows all give the same model value. Items with no ok rows are left out. */
function stability(okRows: RunRow[]): number | null {
  const byItem = new Map<string, Set<unknown>>();
  for (const row of okRows) {
    const values = byItem.get(row.item) ?? new Set<unknown>();
    values.add(readAnswer(row.answers?.model, "choice").value);
    byItem.set(row.item, values);
  }
  const stable = [...byItem.values()].filter((values) => values.size <= 1).length;
  return share(stable, byItem.size);
}

/** Latency, timeouts, token use and cost for the rows of one model. */
function latencyAndCost(rows: RunRow[], model: string, timeoutMs: number): LatencyFields {
  const ok = rows.filter((r) => r.ok);
  const ms = (conn: RunRow["conn"], p: number) => percentile(ok.filter((r) => r.conn === conn).map((r) => r.ms), p);
  const tokens = ok.map((r) => r.input_tokens).filter((t): t is number => typeof t === "number");
  const meanTokens = tokens.length ? tokens.reduce((a, b) => a + b, 0) / tokens.length : null;
  const price = MODELS[model]?.price_per_m;
  return {
    cold_p50: ms("cold", 50),
    cold_p90: ms("cold", 90),
    warm_p50: ms("warm", 50),
    warm_p90: ms("warm", 90),
    within_timeout: share(ok.filter((r) => r.ms <= timeoutMs).length, rows.length),
    stable: stability(ok),
    mean_input_tokens: meanTokens,
    cost_per_1k: meanTokens !== null && price !== undefined ? (meanTokens * price) / 1000 : null,
  };
}

/** Agreement with the reference for the rows of one model, over the ok rows whose item is labelled. */
function agreementOf(rows: RunRow[], reference: Reference, minConfidence: number): Pick<ModelSummary, "model_agree" | "model_confident" | "model_agree_confident" | "effort_confident" | "all_agree" | "per_question" | "within_one"> {
  const scored: Scored[] = [];
  for (const row of rows) {
    const ref = reference.items[row.item];
    if (!row.ok || !ref) continue;
    const answers = asObject(row.answers) ?? {};
    const read = {} as Record<QuestionId, Answer>;
    for (const q of QUESTIONS) read[q] = readAnswer(answers[q], QUESTION_KINDS[q]);
    scored.push({ ref, read });
  }
  const perQuestion = {} as Record<QuestionId, number | null>;
  for (const q of QUESTIONS) perQuestion[q] = agreement(scored, q);
  const values = QUESTIONS.map((q) => perQuestion[q]);
  const allAgree = values.every((v) => v !== null) ? (values as number[]).reduce((a, b) => a + b, 0) / QUESTIONS.length : null;
  const withinOneShares = Object.fromEntries(WITHIN_ONE.map((q) => [q, withinOne(scored, q)])) as ModelSummary["within_one"];
  return {
    model_agree: perQuestion.model,
    model_confident: share(confident(scored, "model", minConfidence).length, scored.length),
    model_agree_confident: agreement(confident(scored, "model", minConfidence), "model"),
    effort_confident: share(confident(scored, "effort", minConfidence).length, scored.length),
    all_agree: allAgree,
    per_question: perQuestion,
    within_one: withinOneShares,
  };
}

/** Scores every model in the runs. Rows for items missing from the reference count for latency and cost only. */
/** The highest probability in a model answer, or null. */
function topProbability(rows: RunRow[], reference: Reference, minConfidence: number): Pick<ModelSummary, "model_top" | "model_agree_top"> {
  const ok = rows.filter((r) => r.ok && reference.items[r.item]);
  const top = ok.filter((r) => {
    const probs = asObject(asObject(r.answers)?.model)?.probabilities;
    const values = Object.values(asObject(probs) ?? {}).filter((v): v is number => typeof v === "number");
    return values.length > 0 && Math.max(...values) >= minConfidence;
  });
  const agree = top.filter((r) => readAnswer(asObject(r.answers)?.model, "choice").value === reference.items[r.item].model).length;
  return { model_top: share(top.length, ok.length), model_agree_top: top.length ? agree / top.length : null };
}

export function summarize(rows: RunRow[], reference: Reference, opts: { timeoutMs: number; minConfidence: number }): Record<string, ModelSummary> {
  const byModel = new Map<string, RunRow[]>();
  for (const row of rows) byModel.set(row.model, [...(byModel.get(row.model) ?? []), row]);
  const out: Record<string, ModelSummary> = {};
  for (const [model, modelRows] of byModel) {
    out[model] = {
      calls: modelRows.length,
      errors: modelRows.filter((r) => !r.ok).length,
      ...latencyAndCost(modelRows, model, opts.timeoutMs),
      ...agreementOf(modelRows, reference, opts.minConfidence),
      ...topProbability(modelRows, reference, opts.minConfidence),
      usable: share(modelRows.filter((r) => {
        const c = readAnswer(asObject(r.answers)?.model, "choice").confidence;
        return r.ok && r.ms <= opts.timeoutMs && c !== null && c >= opts.minConfidence;
      }).length, modelRows.length),
    };
  }
  return out;
}

/** A share as a whole percent, or a dash. */
function pct(v: number | null): string {
  return v === null ? "-" : `${Math.round(v * 100)}%`;
}

/** A latency in whole milliseconds, or a dash. */
function ms(v: number | null): string {
  return v === null ? "-" : String(Math.round(v));
}

/** The two Markdown tables: latency and agreement per model, then per-question agreement. */
function markdown(summary: Record<string, ModelSummary>, minConfidence: number): string {
  const models = Object.keys(summary);
  const head = `| model | calls | errors | cold p50 | cold p90 | warm p50 | warm p90 | within timeout | model agree | model conf>=${minConfidence} | agree when confident | usable | top prob>=${minConfidence} | agree when top | effort conf>=${minConfidence} | all agree | stable | $/1k |`;
  const lines = [
    "## Models",
    head,
    `|${"---|".repeat(head.split("|").length - 2)}`,
    ...models.map((m) => {
      const s = summary[m];
      const cells = [m, s.calls, s.errors, ms(s.cold_p50), ms(s.cold_p90), ms(s.warm_p50), ms(s.warm_p90), pct(s.within_timeout),
        pct(s.model_agree), pct(s.model_confident), pct(s.model_agree_confident), pct(s.usable), pct(s.model_top), pct(s.model_agree_top), pct(s.effort_confident), pct(s.all_agree),
        pct(s.stable), s.cost_per_1k === null ? "-" : s.cost_per_1k.toFixed(4)];
      return `| ${cells.join(" | ")} |`;
    }),
    "",
    "## Per-question agreement",
    `| question | ${models.join(" | ")} |`,
    `|${"---|".repeat(models.length + 1)}`,
    ...QUESTIONS.map((q) => `| ${q} | ${models.map((m) => pct(summary[m].per_question[q])).join(" | ")} |`),
  ];
  return `${lines.join("\n")}\n`;
}

/** The usage text for --help. */
const USAGE = `Usage: node bench/decider/score.ts <runs.jsonl> [--reference bench/decider/reference.json] [--timeout-ms 800] [--min-confidence 0.6] [--json]
Prints Markdown tables of latency, timeouts and agreement with the reference, or the summary as JSON with --json.
`;

/** Reads the runs and reference, then prints the report. */
function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      reference: { type: "string" },
      "timeout-ms": { type: "string" },
      "min-confidence": { type: "string" },
      json: { type: "boolean" },
      help: { type: "boolean" },
    },
    strict: true,
  });
  if (values.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (positionals.length !== 1) throw new Error("expected one runs file\n" + USAGE);
  const timeoutMs = values["timeout-ms"] === undefined ? 800 : Number(values["timeout-ms"]);
  const minConfidence = values["min-confidence"] === undefined ? 0.6 : Number(values["min-confidence"]);
  const rows = readFileSync(path.resolve(positionals[0]), "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as RunRow);
  const reference = JSON.parse(readFileSync(path.resolve(values.reference ?? "bench/decider/reference.json"), "utf8")) as Reference;
  const summary = summarize(rows, reference, { timeoutMs, minConfidence });
  process.stdout.write(values.json ? `${JSON.stringify(summary, null, 2)}\n` : markdown(summary, minConfidence));
}

if (process.argv[1] === import.meta.filename) {
  try {
    main();
  } catch (e) {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  }
}
