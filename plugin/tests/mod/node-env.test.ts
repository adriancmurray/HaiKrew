/** Node readiness for squeeze: the env file's version and age, the guard's pass-through while not ready, and the one-time notice. */
import { expect, test } from "claude-code/testing";
import { squeeze } from "../../src/mod/guards.ts";
import type { SqueezeGate, SqueezeSettings } from "../../src/mod/guards.ts";
import type { Input } from "../../src/mod/api.ts";
import { ENV_MAX_AGE_MS, SQUEEZE_PAUSED_TEXT, nodeReady, parseEnv, showOnce } from "../../src/mod/node-env.ts";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const env = (node: string, ageMs = 0) => ({ node, at: new Date(NOW - ageMs).toISOString() });
const passThrough = (e: Input) => ({ next: e });
const ROOT = "/plugins/haikrew";
const cfg: SqueezeSettings = { enabled: true, patterns: ["cargo"], max_lines: 40, wrap_prefix: "" };

test("nodeReady accepts Node 22.18.0 and later, with or without a leading v", () => {
  expect(nodeReady(env("22.18.0"), NOW)).toBe(true);
  expect(nodeReady(env("v22.18.0"), NOW)).toBe(true);
  expect(nodeReady(env("24.1.0"), NOW)).toBe(true);
});

test("nodeReady rejects older, unparsable, missing and stale env files", () => {
  expect(nodeReady(env("22.17.9"), NOW)).toBe(false);
  expect(nodeReady(env("20.11.0"), NOW)).toBe(false);
  expect(nodeReady(env("garbage"), NOW)).toBe(false);
  expect(nodeReady(parseEnv("not json"), NOW)).toBe(false);
  expect(nodeReady(parseEnv(null), NOW)).toBe(false);
  expect(nodeReady({ node: "24.1.0" }, NOW)).toBe(false);
  expect(nodeReady(env("24.1.0", ENV_MAX_AGE_MS + 1), NOW)).toBe(false);
  expect(nodeReady(env("24.1.0", ENV_MAX_AGE_MS - 60_000), NOW)).toBe(true);
});

test("squeeze redirects a squeezable command once Node is ready", () => {
  const gate: SqueezeGate = { ready: true, pause: () => { throw new Error("paused while ready"); } };
  const reply = squeeze(cfg, { command: "cargo test" }, ROOT, passThrough, gate) as { deny: string };
  expect(reply.deny).toContain("squeeze --max-lines 40");
});

test("squeeze passes commands through untouched while Node is not ready", () => {
  const toasts: string[] = [];
  const notice = { shown: false };
  const gate: SqueezeGate = { ready: false, pause: () => showOnce(notice, () => toasts.push(SQUEEZE_PAUSED_TEXT)) };
  expect(squeeze(cfg, { command: "cargo test" }, ROOT, passThrough, gate)).toEqual({ next: { command: "cargo test" } });
  expect(squeeze(cfg, { command: "cargo build" }, ROOT, passThrough, gate)).toEqual({ next: { command: "cargo build" } });
  expect(toasts).toEqual([SQUEEZE_PAUSED_TEXT]);
});

test("the paused notice is not shown for a command squeeze would not redirect", () => {
  const toasts: string[] = [];
  const notice = { shown: false };
  const gate: SqueezeGate = { ready: false, pause: () => showOnce(notice, () => toasts.push(SQUEEZE_PAUSED_TEXT)) };
  expect(squeeze(cfg, { command: "ls -la" }, ROOT, passThrough, gate)).toEqual({ next: { command: "ls -la" } });
  expect(toasts).toEqual([]);
});
