/**
 * Decider health: while decider.mode is not "off", GET <url>/health (short timeout) at session start or the first
 * agent launch, then at most every 10 minutes. A failure raises one toast and a status line on the settings card;
 * recovery clears the line. State is module memory; the fetch and the clock come in as arguments.
 */
import { LOOPBACK_HOSTS } from "./decider.ts";

export const HEALTH_EVERY_MS = 10 * 60 * 1000;
export const HEALTH_TIMEOUT_MS = 1500;
export const START_HINT = "launchctl kickstart -k gui/$(id -u)/com.clefkit.workers-ai";

type State = { checkedAt: number; ok: boolean; url: string };
let state: State | null = null;

/** Why the decider is not asked for a key reason (missing or refused key), or "" when there is none. */
let keyProblem = "";

/** Whether a url's host is this machine, where the local server can be started from here. */
function isLocal(url: string): boolean {
  try {
    return LOOPBACK_HOSTS.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Sets the reason the decider is not asked because of its key; "" clears it. */
export function setKeyProblem(text: string): void {
  keyProblem = text;
}

/**
 * The endpoint that refused the key and why, or null. Kept apart from keyProblem so the next health check, which finds
 * a key set, does not clear it: the process environment cannot change mid-session, so the same URL stays refused.
 * A different decider.url clears it (forgetRejectedUnless), as does a new session.
 */
let rejected: { url: string; text: string } | null = null;

/** Records that the endpoint at url refused the key (HTTP 401 or 403), so the card explains it and launches skip it. */
export function noteRejected(status: number, url: string): void {
  rejected = { url: url.replace(/\/+$/, ""), text: `the endpoint refused the key (HTTP ${status})` };
}

/** Forgets a refusal recorded for any URL other than this one. */
export function forgetRejectedUnless(url: string): void {
  if (rejected && rejected.url !== url.replace(/\/+$/, "")) rejected = null;
}

/** The warning for the settings card, or "" when the decider is fine or not checked yet. */
export function healthLine(): string {
  if (keyProblem || rejected) return `Decider not asked: ${keyProblem || rejected?.text}`;
  if (!state || state.ok) return "";
  const hint = isLocal(state.url) ? ` Start it: ${START_HINT}` : "";
  return `Offline at ${state.url}: decisions are skipped.${hint}`;
}

/** Forget the last check and the key reason (tests; a mode change to "off"). */
export function resetHealth(): void {
  state = null;
  inflight = null;
  keyProblem = "";
  rejected = null;
}

let inflight: Promise<string> | null = null;

/**
 * Check the endpoint unless a check ran in the last 10 minutes for this url or one is running now (parallel callers
 * share it, so only one can toast). Returns the toast text when the decider just went offline, else "". `get` resolves
 * true for a 2xx answer and rejects or resolves false otherwise.
 */
export function checkHealth(url: string, now: number, get: (url: string, timeoutMs: number) => Promise<boolean>): Promise<string> {
  const base = url.replace(/\/+$/, "");
  if (inflight || (state && state.url === base && now - state.checkedAt < HEALTH_EVERY_MS)) return Promise.resolve("");
  const was = state && state.url === base ? state.ok : true;
  state = { checkedAt: now, ok: was, url: base }; // claimed before the await
  inflight = get(`${base}/health`, HEALTH_TIMEOUT_MS).catch(() => false).then((ok) => {
    state = { checkedAt: now, ok, url: base };
    if (ok || !was) return "";
    return isLocal(base) ? `Clef decider offline at ${base}: decisions are skipped. Start it: ${START_HINT}` : `Decider offline at ${base}: decisions are skipped.`;
  }).finally(() => { inflight = null; });
  return inflight;
}
