/**
 * Calls each decider model on each bench item and appends one JSON line per call. Repeat 0 is a cold call (no
 * connection reuse); later repeats are warm, reusing one keep-alive socket per host. Run from the repository root:
 * `node bench/decider/run.ts --help`.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import * as https from "node:https";
import * as path from "node:path";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { deciderRequest } from "../../plugin/src/mod/decider.ts";
import { MODELS } from "./models.ts";
import type { ModelSpec } from "./models.ts";

/** One line of the runs file: a single decider call and what it returned. */
export type RunRow = {
  ts: string;
  model: string;
  item: string;
  repeat: number;
  conn: "cold" | "warm";
  ms: number;
  http: number;
  ok: boolean;
  input_tokens: number | null;
  answers: Record<string, unknown> | null;
  error: string | null;
};

/** A bench item from items.json: an inline prompt, or a spec path relative to bench/. */
type Item = { id: string; kind: string; prompt?: string; spec?: string };

/** The raw outcome of one HTTPS request, before the response is read. */
type Reply = { http: number; text: string; ms: number; error?: string };

const TIMEOUT_MS = 15000;
const BENCH_DIR = path.resolve(import.meta.dirname, "..");
const SECRET_VARS = ["TYPESAFE_API_KEY", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"];
const USAGE = `Usage: node bench/decider/run.ts [--repeats N=3] [--models a,b] [--items id,id] [--out file]

Calls each decider model on each bench item and appends one JSON line per call to the output file.
  --repeats N   repeats per item; repeat 0 is cold, later repeats warm (default 3)
  --models a,b  model keys from models.ts (default: all)
  --items id,id item ids from items.json (default: all)
  --out file    output JSONL (default bench/decider/runs/<timestamp>.jsonl)
`;

/** The value as a plain object, or null for anything else. */
function asObject(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Removes URLs, bearer tokens and secret values from an error message, and keeps it to 200 characters. */
export function scrub(message: string): string {
  let out = message.replace(/https?:\/\/\S+/g, "[url]").replace(/Bearer\s+\S+/gi, "[redacted]");
  for (const name of SECRET_VARS) {
    const value = process.env[name];
    if (value) out = out.split(value).join("[redacted]");
  }
  return out.slice(0, 200);
}

/** The environment variables a model needs that are not set. */
function missingEnv(spec: ModelSpec): string[] {
  const names = spec.provider === "systemone" ? [spec.key_env ?? ""] : ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"];
  return names.filter((name) => !process.env[name]);
}

/** The endpoint and bearer token for a model. Call only after missingEnv is empty. */
function credentials(spec: ModelSpec): { url: URL; token: string } {
  if (spec.provider === "systemone") {
    return { url: new URL(`${spec.url}/v1/systemone`), token: process.env[spec.key_env ?? ""] ?? "" };
  }
  const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? "";
  const url = new URL(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${spec.id}`);
  return { url, token: process.env.CLOUDFLARE_API_TOKEN ?? "" };
}

/** Keep-alive agents for warm calls, one per host. */
const warmAgents = new Map<string, https.Agent>();

/** The warm agent for a host, created on first use. */
function warmAgent(host: string): https.Agent {
  let agent = warmAgents.get(host);
  if (!agent) {
    agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
    warmAgents.set(host, agent);
  }
  return agent;
}

/** POSTs a JSON payload and resolves with the status, body and elapsed milliseconds. Never rejects. */
function post(url: URL, token: string, payload: string, agent: https.Agent | false): Promise<Reply> {
  return new Promise((resolve) => {
    const start = performance.now();
    let settled = false;
    const elapsed = () => Math.round(performance.now() - start);
    const finish = (reply: Reply) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(reply);
    };
    const req = https.request(
      url,
      {
        method: "POST",
        agent,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => finish({ http: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8"), ms: elapsed() }));
        res.on("error", (e: Error) => finish({ http: 0, text: "", ms: elapsed(), error: scrub(e.message) }));
      },
    );
    const timer = setTimeout(() => req.destroy(new Error("timeout")), TIMEOUT_MS);
    req.on("error", (e: Error) => finish({ http: 0, text: "", ms: elapsed(), error: scrub(e.message) }));
    req.end(payload);
  });
}

/** One decider call for an item and repeat, as a runs-file row. */
async function call(model: string, spec: ModelSpec, item: Item, prompt: string, repeat: number): Promise<RunRow> {
  const conn = repeat === 0 ? "cold" : "warm";
  const { url, token } = credentials(spec);
  const agent = conn === "cold" ? false : warmAgent(url.host);
  const body = { ...deciderRequest({ prompt, tag: {}, agentType: "general-purpose", cwd: "project", history: [] }), model };
  const ts = new Date().toISOString();
  const reply = await post(url, token, JSON.stringify(body), agent);

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(reply.text);
  } catch {
    parsed = null;
  }
  const root = asObject(parsed);
  const answers = asObject(root?.answers ?? asObject(root?.result)?.answers);
  const usage = asObject(root?.usage ?? asObject(root?.result)?.usage);
  const input_tokens = typeof usage?.input_tokens === "number" ? usage.input_tokens : null;
  const ok = reply.http === 200 && answers !== null;

  let error: string | null = null;
  if (reply.error) error = reply.error;
  else if (reply.http !== 200) error = `HTTP ${reply.http}`;
  else if (root === null) error = "response is not JSON";
  else if (answers === null) error = "response has no answers";

  return { ts, model, item: item.id, repeat, conn, ms: reply.ms, http: reply.http, ok, input_tokens, answers, error };
}

/** The item list from items.json, filtered to the requested ids. */
function selectItems(ids: string | undefined): Item[] {
  const all = (JSON.parse(readFileSync(path.join(BENCH_DIR, "decider", "items.json"), "utf8")) as { items: Item[] }).items;
  if (!ids) return all;
  return ids.split(",").map((id) => {
    const item = all.find((i) => i.id === id.trim());
    if (!item) throw new Error(`unknown item: ${id.trim()}`);
    return item;
  });
}

/** The prompt text of an item: its inline prompt, or the file its spec names. */
function loadPrompt(item: Item): string {
  if (item.prompt !== undefined) return item.prompt;
  if (item.spec) return readFileSync(path.resolve(BENCH_DIR, item.spec), "utf8");
  throw new Error(`item ${item.id} has neither prompt nor spec`);
}

/** The requested model keys that exist in MODELS and have their environment set, with a warning for each skipped one. */
function selectModels(names: string | undefined): string[] {
  const requested = names ? names.split(",").map((m) => m.trim()) : Object.keys(MODELS);
  const runnable: string[] = [];
  for (const name of requested) {
    const spec = MODELS[name];
    if (!spec) throw new Error(`unknown model: ${name}`);
    const missing = missingEnv(spec);
    if (missing.length) process.stderr.write(`skipping ${name}: set ${missing.join(", ")}\n`);
    else runnable.push(name);
  }
  return runnable;
}

/** Runs the bench and prints the output path. */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      repeats: { type: "string" },
      models: { type: "string" },
      items: { type: "string" },
      out: { type: "string" },
      help: { type: "boolean" },
    },
    strict: true,
  });
  if (values.help) {
    process.stdout.write(USAGE);
    return;
  }
  const repeats = values.repeats === undefined ? 3 : Number(values.repeats);
  if (!Number.isInteger(repeats) || repeats < 1) throw new Error("--repeats must be a positive integer");
  const items = selectItems(values.items);
  const prompts = items.map(loadPrompt);
  const models = selectModels(values.models);
  if (models.length === 0) throw new Error("no runnable models");

  const stamp = new Date().toISOString().replace(/:/g, "-");
  const out = path.resolve(values.out ?? path.join(BENCH_DIR, "decider", "runs", `${stamp}.jsonl`));
  mkdirSync(path.dirname(out), { recursive: true });

  for (let repeat = 0; repeat < repeats; repeat++) {
    for (const [i, item] of items.entries()) {
      const rot = i % models.length;
      for (const model of [...models.slice(rot), ...models.slice(0, rot)]) {
        const row = await call(model, MODELS[model], item, prompts[i], repeat);
        appendFileSync(out, `${JSON.stringify(row)}\n`);
        process.stderr.write(`${model} ${item.id} r${repeat} ${row.conn} ${row.ms}ms http=${row.http}\n`);
      }
    }
  }
  process.stdout.write(`${out}\n`);
}

if (process.argv[1] === import.meta.filename) {
  main().catch((e: unknown) => {
    process.stderr.write(`${scrub(e instanceof Error ? e.message : String(e))}\n`);
    process.exitCode = 1;
  });
}
