/**
 * Argument dispatch for scripts/haikrew.mjs. Each subcommand calls one module function.
 * Hooks, the ledger and the panel run inside the Claude Code mod (hooks/register.ts), not here.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { AnalyzeIo } from "./analyze.ts";
import { LATE_FILE_NAME, lateFailuresCmd, type LateIo } from "./latecli.ts";
import { ENV_FILE_NAME } from "./mod/node-env.ts";
import { defaults, validate } from "./schema.ts";
import { sessionStartCmd, type SessionIo } from "./sessioncli.ts";
import { listMarkdown, splitLines } from "./squeeze.ts";

const USAGE = "usage: haikrew squeeze [--max-lines N] [--wrap PREFIX] -- <cmd...> | verify | " +
  "patterns check [--dir PATH] [--max-files N] [--max-lines N] | analyze [--store PATH] | late-failures [--days N] | " +
  "digest <transcript> | dagr-publish <json> | session-start";
/** How long one git call may run before late-failures gives up on it. */
const GIT_TIMEOUT_MS = 15000;
/** The `patterns check` caps when no flag overrides them. */
const PATTERNS_MAX_FILES = 20;
const PATTERNS_MAX_LINES = 40;

/** Dispatch argv to squeeze/verify/patterns. Resolves to the exit code. */
export async function main(argv: string[]): Promise<number> {
  if (argv.length === 0) return usage();
  const [cmd, ...rest] = argv;
  if (cmd === "squeeze") {
    const parsed = parseSqueezeArgs(rest);
    if (!parsed) return badArgs("squeeze");
    const { run } = await import("./squeeze.ts");
    return run(parsed.argv, { maxLines: parsed.maxLines, wrap: parsed.wrap });
  }
  if (cmd === "verify") {
    const { verify } = await import("./squeeze.ts");
    return verify(process.cwd());
  }
  if (cmd === "patterns" && rest[0] === "check") return patternsCheck(rest.slice(1));
  if (cmd === "analyze") {
    const flags = parseFlags(rest, { store: "" });
    if (!flags) return badArgs("analyze");
    const { analyze } = await import("./analyze.ts");
    return analyze(flags.store as string, storeIo());
  }
  if (cmd === "late-failures") {
    const flags = parseFlags(rest, { days: 5 });
    if (!flags) return badArgs("late-failures");
    return lateFailuresCmd(flags.days as number, lateIo());
  }
  if (cmd === "session-start") return rest.length === 0 ? sessionStartCmd(sessionIo()) : badArgs("session-start");
  if (cmd === "digest") {
    if (rest.length !== 1) return badArgs("digest");
    const { digestCmd } = await import("./digest.ts");
    return digestCmd(rest[0] as string);
  }
  if (cmd === "dagr-publish") {
    if (rest.length !== 1) return badArgs("dagr-publish");
    const { publishRun } = await import("./dagr-publish.ts");
    const result = publishRun(process.cwd(), rest[0] as string);
    if (result.ok) return 0;
    process.stderr.write(`${result.reason}\n`);
    return 1;
  }
  return usage();
}

/**
 * Count the pattern files in --dir (default ./patterns in the working directory) and their lines against the caps.
 * Exit 2 when the folder is missing or is not a directory, 1 on any violation, 0 otherwise.
 */
function patternsCheck(rest: string[]): number {
  const flags = parseFlags(rest, { dir: "patterns", "max-files": PATTERNS_MAX_FILES, "max-lines": PATTERNS_MAX_LINES });
  if (!flags) return badArgs("patterns check");
  const dir = resolve(process.cwd(), flags.dir as string);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    process.stderr.write(`patterns: no patterns folder at ${dir} (pass --dir)\n`);
    return 2;
  }
  const maxFiles = flags["max-files"] as number;
  const maxLines = flags["max-lines"] as number;
  const files = listMarkdown(dir);
  const problems: string[] = [];
  if (files.length > maxFiles) problems.push(`${files.length} pattern files, most allowed is ${maxFiles}`);
  for (const file of files) {
    const lines = splitLines(readFileSync(join(dir, file), "utf8")).length;
    if (lines > maxLines) problems.push(`${file}: ${lines} lines, most allowed is ${maxLines}`);
  }
  for (const problem of problems) process.stdout.write(`violation: ${problem}\n`);
  if (problems.length) return 1;
  process.stdout.write(`patterns ok: ${files.length} files within caps\n`);
  return 0;
}

/**
 * Parse squeeze's `--max-lines N` and `--wrap PREFIX` flags up to an optional `--`, then the command. Values are
 * checked against the schema. Null when a flag is unknown, a value is invalid, or no command follows.
 */
function parseSqueezeArgs(rest: string[]): { maxLines: number; wrap: string; argv: string[] } | null {
  let maxLines = defaults().squeeze.max_lines as number;
  let wrap = defaults().squeeze.wrap_prefix as string;
  let i = 0;
  while (i < rest.length && rest[i] !== "--") {
    const value = rest[i + 1];
    if (value === undefined) return null;
    if (rest[i] === "--max-lines") {
      if (!/^\d+$/.test(value) || validate("squeeze", "max_lines", Number(value)) !== null) return null;
      maxLines = Number(value);
    } else if (rest[i] === "--wrap") {
      wrap = value;
    } else {
      return null;
    }
    i += 2;
  }
  if (rest[i] === "--") i++;
  const argv = rest.slice(i);
  return argv.length === 0 ? null : { maxLines, wrap, argv };
}

/**
 * Parse `--name VALUE` or `--name=VALUE` flags over fallbacks. A number fallback takes a whole number, a text
 * fallback takes any non-empty text. Null when a flag is unknown, missing its value, or the value is bad.
 */
function parseFlags(rest: string[], fallbacks: Record<string, number | string>): Record<string, number | string> | null {
  const out = { ...fallbacks };
  for (let i = 0; i < rest.length; i++) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(rest[i]);
    if (!match || !Object.hasOwn(out, match[1])) return null;
    const raw = match[2] ?? rest[++i];
    if (!raw) return null;
    if (typeof fallbacks[match[1]] === "number") {
      if (!/^-?\d+$/.test(raw)) return null;
      out[match[1]] = Number(raw);
    } else {
      out[match[1]] = raw;
    }
  }
  return out;
}

/** The folder HaiKrew keeps its store files in. */
function storeFolder(): string {
  return join(homedir(), ".claude", "plugins", "store");
}

/** The real store folder, file reads and output for `analyze`: a folder that cannot be read has no files. */
function storeIo(): AnalyzeIo {
  const dir = storeFolder();
  return {
    stores: () => {
      try {
        return readdirSync(dir).map((name) => ({ path: join(dir, name), mtime: statSync(join(dir, name)).mtimeMs }));
      } catch {
        return [];
      }
    },
    read: (path) => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return null;
      }
    },
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  };
}

/**
 * The real io for `late-failures`: the store folder, git run in the repo (empty output when git fails or times out),
 * and the flags file written through a temp file so a reader never sees half of it.
 */
function lateIo(): LateIo {
  return {
    ...storeIo(),
    git: async (argv, cwd) => {
      try {
        return execFileSync(argv[0], argv.slice(1), { cwd, encoding: "utf8", timeout: GIT_TIMEOUT_MS, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        return "";
      }
    },
    write: (text) => {
      const file = join(storeFolder(), LATE_FILE_NAME);
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, file);
    },
    now: Date.now,
  };
}

/**
 * The real io for `session-start`: the env file written through a temp file (a reader never sees half of it), and
 * late-failures started as a detached child of this script's Node, with its error event ignored so a failed start
 * cannot crash this process.
 */
function sessionIo(): SessionIo {
  const dir = storeFolder();
  const file = join(dir, ENV_FILE_NAME);
  return {
    script: process.argv[1] ?? "",
    nodeVersion: process.versions.node,
    now: Date.now,
    write: (text) => {
      mkdirSync(dir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, file);
    },
    spawn: (argv, options) => {
      const child = spawn(process.execPath, argv, options);
      child.on("error", () => undefined);
      child.unref();
    },
  };
}

function badArgs(sub: string): number {
  process.stderr.write(`haikrew ${sub}: invalid arguments\n`);
  return 2;
}

function usage(): number {
  process.stderr.write(USAGE + "\n");
  return 2;
}
