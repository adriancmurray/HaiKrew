/**
 * `haikrew session-start`: the SessionStart hook. It writes the Node env file, then starts `late-failures` in the
 * background and exits 0, so a startup never fails because of that background job. Reads and writes go through the
 * injected SessionIo; cli.ts supplies the real ones.
 */

/** Options for the background run: detached from this process, no streams, no console window on Windows. */
export const BACKGROUND = { detached: true, stdio: "ignore", windowsHide: true } as const;

/** The env file write, the detached spawn, the clock, and the script and Node this process runs under. */
export type SessionIo = {
  /** Absolute path of haikrew.mjs, the script that runs the late-failures job. */
  script: string;
  /** The version of the Node running this process, as `process.versions.node` gives it. */
  nodeVersion: string;
  now(): number;
  write(text: string): void;
  /** Starts `process.execPath` with `argv` in the background. Throws when it cannot start. */
  spawn(argv: string[], options: typeof BACKGROUND): void;
};

/** Write the env file, start late-failures in the background, and return 0 whatever those do. */
export function sessionStartCmd(io: SessionIo): number {
  try {
    io.write(JSON.stringify({ node: io.nodeVersion, at: new Date(io.now()).toISOString() }));
  } catch {
    // A failed write keeps the previous env file; the next session start writes it again.
  }
  try {
    io.spawn([io.script, "late-failures"], BACKGROUND);
  } catch {
    // The flags job is optional: a failed start only means late failures are not flagged this session.
  }
  return 0;
}
