/**
 * The Node env file: `haikrew session-start` writes the Node version that runs HaiKrew's CLI, and the mod reads it so
 * squeeze only redirects commands when that Node can run the CLI (22.18 or later). Pure: the mod reads the text (in
 * register.ts) and passes it here.
 */
import { isObject } from "./api.ts";

/** The file, in the store folder, that holds the Node version and the time it was seen. */
export const ENV_FILE_NAME = "haikrew-env.json";
// ponytail: ceiling. Node removed after the last session start is noticed only when the file ages past this, because a
// missing Node cannot rewrite the file. The mod cannot probe Node itself: $.process is CLI-only, not in the desktop app.
/** How old the env file's `at` may be before squeeze treats Node as unknown. */
export const ENV_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** The text squeeze shows once per session while it is paused for Node. */
export const SQUEEZE_PAUSED_TEXT = "HaiKrew: squeeze is paused until Node 22.18 or later is installed (nodejs.org). Commands run normally meanwhile.";

/** The env file's text as a value, or null when it is missing or not JSON. */
export function parseEnv(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * True when `env` ({node, at}) names a Node version of 22.18 or later, seen within ENV_MAX_AGE_MS of `now`. A
 * version with a leading `v` is accepted; anything else, or a missing or unparsable `at`, is not ready.
 */
export function nodeReady(env: unknown, now: number = Date.now()): boolean {
  if (!isObject(env) || typeof env.node !== "string" || typeof env.at !== "string") return false;
  const version = /^v?(\d+)\.(\d+)/.exec(env.node);
  if (!version) return false;
  const seen = Date.parse(env.at);
  if (!Number.isFinite(seen) || now - seen > ENV_MAX_AGE_MS) return false;
  const major = Number(version[1]);
  const minor = Number(version[2]);
  return major > 22 || (major === 22 && minor >= 18);
}

/** Runs `show` the first time only. The caller keeps `state` for the session. */
export function showOnce(state: { shown: boolean }, show: () => void): void {
  if (state.shown) return;
  state.shown = true;
  show();
}
