/** Local screenshot discovery and worker-only native extraction. Discovery never reads image bytes. */
import { execFile } from "node:child_process";
import { constants, accessSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type LookConfig = { model: string; screenshot_location: string; lookback_minutes: number; apple_intelligence: "auto" | "off" };
export type LookArgs = { command: "dispatch" | "config" | "extract"; flags: Partial<LookConfig>; config?: string; file?: string; question: string };
export type Runner = (command: string, args: string[], options: { timeout: number; maxBuffer: number }) => Promise<string>;
export type LookIo = { home: string; env: NodeJS.ProcessEnv; platform: string; now(): number; run: Runner; out(text: string): void; err(text: string): void };
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const imageExtensions = new Set([".png", ".jpg", ".jpeg", ".heic", ".tiff", ".tif", ".bmp", ".gif", ".webp"]);
export const nativeRunner: Runner = (command, args, options) => new Promise((accept, reject) => {
  execFile(command, args, { ...options, encoding: "utf8" }, (error, stdout) => error ? reject(error) : accept(stdout));
});
export function expandPath(path: string, home = homedir()): string {
  return resolve(path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path);
}
function validModel(value: unknown): value is string { return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(value); }
export function validateConfig(value: unknown): Partial<LookConfig> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("config must be a JSON object");
  const config = value as Record<string, unknown>;
  for (const [key, item] of Object.entries(config)) {
    if (key === "model") { if (!validModel(item)) throw new Error("model must be a nonempty model name"); }
    else if (key === "screenshot_location") { if (typeof item !== "string" || !item.trim() || item.includes("\0")) throw new Error("location must be a nonempty path"); }
    else if (key === "lookback_minutes") { if (typeof item !== "number" || !Number.isFinite(item) || item <= 0) throw new Error("lookback must be a finite number greater than 0"); }
    else if (key === "apple_intelligence") { if (item !== "auto" && item !== "off") throw new Error("apple-intelligence must be auto or off"); }
    else throw new Error(`unknown config key ${key}; remove it from the config`);
  }
  return config as Partial<LookConfig>;
}
export function parseLookArgs(argv: string[]): LookArgs {
  const result: LookArgs = { command: "dispatch", flags: {}, question: "" };
  let i = 0;
  const seen = new Set<string>();
  if (argv[0] === "config" || argv[0] === "extract") result.command = argv[i++] as "config" | "extract";
  if (argv[i]?.startsWith(":")) {
    if (result.command !== "dispatch" || !validModel(argv[i].slice(1))) throw new Error("use :MODEL with a valid model name");
    result.flags.model = argv[i++].slice(1);
    seen.add("model");
  }
  for (; i < argv.length; i++) {
    if (argv[i] === "--") {
      if (result.command !== "dispatch") throw new Error("questions are only allowed for look dispatch");
      result.question = argv.slice(i + 1).join(" ");
      break;
    }
    const match = /^--(model|location|lookback|file|config|apple-intelligence)(?:=(.*))?$/.exec(argv[i]);
    if (!match) throw new Error(`unknown argument ${argv[i]}; put the question after --`);
    if (seen.has(match[1])) throw new Error(`duplicate --${match[1]}; specify each option once`);
    seen.add(match[1]);
    const value = match[2] ?? argv[++i];
    if (!value || value.startsWith("--")) throw new Error(`--${match[1]} requires a value`);
    const key = match[1];
    if (key === "config") result.config = value;
    else if (key === "file") result.file = value;
    else if (key === "model") result.flags.model = value;
    else if (key === "location") result.flags.screenshot_location = value;
    else if (key === "lookback") result.flags.lookback_minutes = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
    else result.flags.apple_intelligence = value as "auto" | "off";
  }
  validateConfig(result.flags);
  if (result.command === "config" && result.file) throw new Error("look config does not accept --file");
  if (result.command === "extract") {
    if (!result.file) throw new Error("look extract requires --file PATH");
    if (Object.keys(result.flags).some((key) => key !== "apple_intelligence")) throw new Error("look extract only accepts --file, --config and --apple-intelligence");
  }
  return result;
}
export function configPath(arg: string | undefined, io: Pick<LookIo, "home" | "env">): string {
  return expandPath(arg ?? join((io.env.XDG_CONFIG_HOME && isAbsolute(io.env.XDG_CONFIG_HOME) ? io.env.XDG_CONFIG_HOME : join(io.home, ".config")), "haikrew", "look.json"), io.home);
}
export function readLookConfig(path: string): Partial<LookConfig> {
  try { return validateConfig(JSON.parse(readFileSync(path, "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new Error(`cannot load config ${path}: ${error instanceof Error ? error.message : String(error)}; fix the file or use --config PATH`);
  }
}
export function saveLookConfig(path: string, config: LookConfig): void {
  validateConfig(config);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(config) + "\n", { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally { try { unlinkSync(temp); } catch { /* absent after rename */ } }
}
export type ImageMetadata = { path: string; size: number; modified_time: string };
export function imageMetadata(path: string): ImageMetadata {
  let stat;
  try { stat = lstatSync(path); accessSync(path, constants.R_OK); }
  catch { throw new Error(`cannot read image ${path}; check the path and permissions`); }
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`image must be a regular non-symlink file: ${path}`);
  if (!imageExtensions.has(extname(path).toLowerCase())) throw new Error(`unsupported image extension: ${path}`);
  if (stat.size > MAX_IMAGE_BYTES) throw new Error(`image exceeds 50 MiB: ${path}`);
  return { path, size: stat.size, modified_time: stat.mtime.toISOString() };
}
export function selectImage(location: string, lookback: number, now: number, file?: string): ImageMetadata {
  if (file) return imageMetadata(file);
  let entries;
  try { entries = readdirSync(location, { withFileTypes: true }); }
  catch { throw new Error(`cannot read screenshot directory ${location}; set --location DIR`); }
  const candidates = entries.filter((entry) => entry.isFile() && !entry.isSymbolicLink() && imageExtensions.has(extname(entry.name).toLowerCase()))
    .map((entry) => {
      const path = join(location, entry.name);
      try { const stat = lstatSync(path); return stat.isFile() && !stat.isSymbolicLink() ? { path, mtime: stat.mtimeMs } : null; } catch { return null; }
    }).filter((item): item is { path: string; mtime: number } => item !== null && item.mtime <= now && item.mtime >= now - lookback * 60000)
    .sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (!candidates.length) throw new Error(`no images within ${lookback} minutes in ${location}; use --file PATH or increase --lookback`);
  for (const candidate of candidates) {
    try { return imageMetadata(candidate.path); } catch { /* Skip unreadable, oversized or changed automatic candidates. */ }
  }
  throw new Error(`no readable images under 50 MiB within ${lookback} minutes in ${location}; use --file PATH`);
}
export async function resolveLookConfig(parsed: LookArgs, io: LookIo): Promise<LookConfig> {
  const saved = readLookConfig(configPath(parsed.config, io));
  let location = parsed.flags.screenshot_location ?? saved.screenshot_location;
  if (!location && io.platform === "darwin") {
    try { location = (await io.run("/usr/bin/defaults", ["read", "com.apple.screencapture", "location"], { timeout: 5000, maxBuffer: 16384 })).trim() || undefined; } catch { /* Desktop is the system fallback. */ }
  }
  return { model: "auto", lookback_minutes: 10, apple_intelligence: "auto", ...saved, ...parsed.flags, screenshot_location: expandPath(location || join(io.home, "Desktop"), io.home) };
}
export async function lookCmd(argv: string[], overrides: Partial<LookIo> = {}): Promise<number> {
  const io: LookIo = { home: homedir(), env: process.env, platform: process.platform, now: Date.now, run: nativeRunner, out: (text) => { process.stdout.write(text); }, err: (text) => { process.stderr.write(text); }, ...overrides };
  try {
    const parsed = parseLookArgs(argv);
    const config = await resolveLookConfig(parsed, io);
    if (parsed.command === "config") {
      if (Object.keys(parsed.flags).length) saveLookConfig(configPath(parsed.config, io), config);
      io.out(JSON.stringify(config) + "\n");
    } else {
      const file = selectImage(config.screenshot_location, config.lookback_minutes, io.now(), parsed.file ? expandPath(parsed.file, io.home) : undefined);
      if (parsed.command === "extract") {
        if (io.platform !== "darwin") throw new Error("look extract requires macOS; dispatch look to a macOS worker");
        const helper = fileURLToPath(new URL("../scripts/look-extract.swift", import.meta.url));
        let output: string;
        try { output = await io.run("/usr/bin/swift", [helper, "--file", file.path, "--apple-intelligence", config.apple_intelligence], { timeout: 90000, maxBuffer: 1024 * 1024 }); }
        catch { throw new Error("native extraction failed or exceeded its limits; check macOS Swift availability and retry"); }
        let evidence: unknown;
        try { evidence = JSON.parse(output); } catch { throw new Error("native extractor returned invalid JSON"); }
        io.out(JSON.stringify(evidence) + "\n");
      } else io.out(JSON.stringify({ command: "look", file, options: config, question: parsed.question }) + "\n");
    }
    return 0;
  } catch (error) { io.err(`haikrew look: ${error instanceof Error ? error.message : String(error)}\n`); return 1; }
}

/** Real-IO entrypoint used by both the main CLI and the lightweight launcher. */
export async function lookMain(argv: string[]): Promise<number> { return lookCmd(argv); }
