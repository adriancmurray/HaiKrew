/**
 * The user's home folder for the mod's store files. The desktop app and a plain Windows shell may have no HOME, so the
 * Windows variables stand in for it. Pure: the mod reads the variables (register.ts) and passes them here.
 */

/** The home folder from the environment values: HOME, else USERPROFILE, else HOMEDRIVE + HOMEPATH; null when none is set. */
export function homeOf(env: Record<string, string | null | undefined>): string | null {
  const set = (name: string): string => {
    const value = env[name];
    return typeof value === "string" ? value : "";
  };
  const home = set("HOME") || set("USERPROFILE");
  if (home) return home;
  const drive = set("HOMEDRIVE");
  const path = set("HOMEPATH");
  return drive && path ? drive + path : null;
}
