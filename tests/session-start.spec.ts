/** `haikrew session-start` with the env write and the background spawn injected, and the SessionStart hook command. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sessionStartCmd, type SessionIo } from "../plugin/src/sessioncli.ts";
import { nodeReady } from "../plugin/src/mod/node-env.ts";

const SCRIPT = "/plugins/haikrew/scripts/haikrew.mjs";
const NOW = Date.parse("2026-11-29T12:00:00Z");

/** An io that records the env text and each spawn. `failWrite` or `failSpawn` makes that step throw. */
function fakeIo(opts: { failWrite?: boolean; failSpawn?: boolean } = {}) {
  const written: string[] = [];
  const spawns: { argv: string[]; options: unknown }[] = [];
  const io: SessionIo = {
    script: SCRIPT,
    nodeVersion: "22.18.0",
    now: () => NOW,
    write: (text) => {
      if (opts.failWrite) throw new Error("write failed");
      written.push(text);
    },
    spawn: (argv, options) => {
      if (opts.failSpawn) throw new Error("spawn failed");
      spawns.push({ argv, options });
    },
  };
  return { io, written, spawns };
}

test("session-start writes the Node env file and returns 0", () => {
  const { io, written } = fakeIo();
  assert.equal(sessionStartCmd(io), 0);
  assert.deepEqual(JSON.parse(written[0]), { node: "22.18.0", at: "2026-11-29T12:00:00.000Z" });
  assert.equal(nodeReady(JSON.parse(written[0]), NOW), true);
});

test("session-start starts late-failures detached, with no streams and no window", () => {
  const { io, spawns } = fakeIo();
  sessionStartCmd(io);
  assert.deepEqual(spawns, [
    { argv: [SCRIPT, "late-failures"], options: { detached: true, stdio: "ignore", windowsHide: true } },
  ]);
});

test("session-start exits 0 when the background spawn throws", () => {
  assert.equal(sessionStartCmd(fakeIo({ failSpawn: true }).io), 0);
});

test("session-start exits 0 and still starts the background job when the env write throws", () => {
  const { io, spawns } = fakeIo({ failWrite: true });
  assert.equal(sessionStartCmd(io), 0);
  assert.equal(spawns.length, 1);
});

test("the SessionStart hook runs session-start through node, with no sh", () => {
  const hooks = JSON.parse(readFileSync(new URL("../plugin/hooks/hooks.json", import.meta.url), "utf8"));
  const [hook] = hooks.hooks.SessionStart[0].hooks;
  assert.equal(hook.command, 'node "${CLAUDE_PLUGIN_ROOT}/scripts/haikrew.mjs" session-start');
  assert.equal(hook.timeout, 5);
  assert.equal(JSON.stringify(hooks).includes("sh -c"), false);
});
