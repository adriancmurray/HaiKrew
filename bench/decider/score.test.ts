import { test } from "node:test";
import assert from "node:assert/strict";
import { MODELS } from "./models.ts";
import { percentile, readAnswer, summarize } from "./score.ts";
import type { RefItem, Reference } from "./score.ts";
import type { RunRow } from "./run.ts";

/** A score answer with all of its probability on one level. */
function level(n: number, confidence = 0.9) {
  return { probabilities: { "0": n === 0 ? 1 : 0, "1": n === 1 ? 1 : 0, "2": n === 2 ? 1 : 0, "3": n === 3 ? 1 : 0 }, confidence };
}

/** A noul answer that leans the way of the given boolean. */
function yesNo(value: boolean) {
  return { noul: value ? 0.9 : 0.1 };
}

/** A full answers object that matches a reference item. The model choice and its confidence can be overridden. */
function answersFor(item: RefItem, override: { choice?: string; confidence?: number } = {}) {
  return {
    model: { type: "choice", choice: override.choice ?? item.model, confidence: override.confidence ?? 0.9 },
    effort: level(item.effort),
    needs_review: yesNo(item.needs_review),
    size: level(item.size),
    terminal_heavy: yesNo(item.terminal_heavy),
    has_tests: yesNo(item.has_tests),
    spec_clarity: level(item.spec_clarity),
  };
}

const A: RefItem = { model: "haiku", effort: 1, needs_review: false, size: 0, terminal_heavy: false, has_tests: true, spec_clarity: 3 };
const B: RefItem = { model: "sonnet", effort: 2, needs_review: true, size: 2, terminal_heavy: true, has_tests: false, spec_clarity: 1 };
const reference: Reference = { labeller: "test", items: { a: A, b: B } };

/** A runs row for the jev-1.14.0 model with the given item, repeat and outcome. */
function row(partial: Partial<RunRow> & Pick<RunRow, "item" | "repeat" | "conn" | "ms">): RunRow {
  return {
    ts: "2026-11-30T00:00:00.000Z",
    model: "jev-1.14.0",
    http: 200,
    ok: true,
    input_tokens: 1000,
    answers: null,
    error: null,
    ...partial,
  };
}

const rows: RunRow[] = [
  row({ item: "a", repeat: 0, conn: "cold", ms: 100, answers: answersFor(A) }),
  row({ item: "a", repeat: 1, conn: "warm", ms: 50, answers: answersFor(A) }),
  row({ item: "b", repeat: 0, conn: "cold", ms: 300, answers: answersFor(B, { choice: "haiku", confidence: 0.4 }) }),
  row({ item: "b", repeat: 1, conn: "warm", ms: 60, ok: false, http: 0, input_tokens: null, error: "timeout" }),
];

test("readAnswer reads a choice", () => {
  assert.deepEqual(readAnswer({ type: "choice", choice: "haiku", confidence: 0.7 }, "choice"), { value: "haiku", confidence: 0.7 });
});

test("readAnswer picks the most probable level", () => {
  assert.deepEqual(readAnswer({ probabilities: { "0": 0.2, "1": 0.5, "2": 0.3 }, confidence: 0.5 }, "score"), { value: 1, confidence: 0.5 });
});

test("readAnswer rounds and clamps a score when there are no probabilities", () => {
  assert.equal(readAnswer({ score: 2.6 }, "score").value, 3);
  assert.equal(readAnswer({ score: -0.2 }, "score").value, 0);
  assert.equal(readAnswer({ score: 9 }, "score").value, 3);
});

test("readAnswer reads a noul answer and its confidence", () => {
  const low = readAnswer({ noul: 0.22 }, "noul");
  assert.equal(low.value, false);
  assert.ok(low.confidence !== null && Math.abs(low.confidence - 0.78) < 1e-9);
  assert.deepEqual(readAnswer({ noul: 0.5 }, "noul"), { value: true, confidence: 0.5 });
});

test("readAnswer gives null for a missing answer", () => {
  assert.deepEqual(readAnswer(undefined, "choice"), { value: null, confidence: null });
});

test("percentile uses nearest rank and is null when empty", () => {
  assert.equal(percentile([50, 10, 40, 20, 30], 50), 30);
  assert.equal(percentile([50, 10, 40, 20, 30], 90), 50);
  assert.equal(percentile([], 50), null);
});

test("summarize scores the fixture model", () => {
  const s = summarize(rows, reference, { timeoutMs: 800, minConfidence: 0.6 })["jev-1.14.0"];
  assert.equal(s.calls, 4);
  assert.equal(s.errors, 1);
  assert.equal(s.cold_p50, 100);
  assert.equal(s.cold_p90, 300);
  assert.equal(s.warm_p50, 50);
  assert.equal(s.warm_p90, 50);
  assert.equal(s.within_timeout, 0.75);
  assert.equal(s.model_agree, 2 / 3);
  assert.equal(s.model_confident, 2 / 3);
  assert.equal(s.model_agree_confident, 1);
  assert.equal(s.effort_confident, 1);
  assert.equal(s.usable, 0.5);
  assert.equal(s.per_question.needs_review, 1);
  assert.ok(Math.abs((s.all_agree ?? NaN) - (6 + 2 / 3) / 7) < 1e-9);
  assert.equal(s.stable, 1);
  assert.ok(Math.abs((s.cost_per_1k ?? NaN) - (1000 * MODELS["jev-1.14.0"].price_per_m) / 1000) < 1e-12);
});

test("effort_confident is the share of answers at or above the minimum, not their agreement", () => {
  const unsure = answersFor(A) as Record<string, Record<string, unknown>>;
  unsure.effort = { ...unsure.effort, confidence: 0.3 };
  const s = summarize([
    row({ item: "a", repeat: 0, conn: "cold", ms: 100, answers: answersFor(A) }),
    row({ item: "a", repeat: 1, conn: "warm", ms: 50, answers: unsure }),
  ], reference, { timeoutMs: 800, minConfidence: 0.6 })["jev-1.14.0"];
  assert.equal(s.effort_confident, 0.5);
});

test("model_top reads the highest model probability, whatever the confidence field says", () => {
  const sure = answersFor(A, { confidence: 0.2 }) as Record<string, Record<string, unknown>>;
  sure.model = { ...sure.model, probabilities: { haiku: 0.8, sonnet: 0.15, opus: 0.05 } };
  const wrong = answersFor(A, { choice: "sonnet", confidence: 0.2 }) as Record<string, Record<string, unknown>>;
  wrong.model = { ...wrong.model, probabilities: { haiku: 0.3, sonnet: 0.65, opus: 0.05 } };
  const flat = answersFor(A, { confidence: 0.2 }) as Record<string, Record<string, unknown>>;
  flat.model = { ...flat.model, probabilities: { haiku: 0.4, sonnet: 0.35, opus: 0.25 } };
  const s = summarize([
    row({ item: "a", repeat: 0, conn: "cold", ms: 100, answers: sure }),
    row({ item: "a", repeat: 1, conn: "warm", ms: 50, answers: wrong }),
    row({ item: "a", repeat: 2, conn: "warm", ms: 50, answers: flat }),
  ], reference, { timeoutMs: 800, minConfidence: 0.6 })["jev-1.14.0"];
  assert.equal(s.model_top, 2 / 3);
  assert.equal(s.model_agree_top, 0.5);
  assert.equal(s.usable, 0);
});
