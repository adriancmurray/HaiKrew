/** The home folder for store files: HOME, then USERPROFILE, then HOMEDRIVE + HOMEPATH, else null. */
import { expect, test } from "claude-code/testing";
import { homeOf } from "../../src/mod/home.ts";

test("HOME is the home folder when it is set", () => {
  expect(homeOf({ HOME: "/Users/x", USERPROFILE: "C:\\Users\\y" })).toBe("/Users/x");
});

test("USERPROFILE stands in when HOME is unset or empty", () => {
  expect(homeOf({ USERPROFILE: "C:\\Users\\x" })).toBe("C:\\Users\\x");
  expect(homeOf({ HOME: "", USERPROFILE: "C:\\Users\\x" })).toBe("C:\\Users\\x");
});

test("HOMEDRIVE and HOMEPATH join when neither HOME nor USERPROFILE is set", () => {
  expect(homeOf({ HOMEDRIVE: "C:", HOMEPATH: "\\Users\\x" })).toBe("C:\\Users\\x");
});

test("a lone HOMEDRIVE or HOMEPATH, or no variable at all, gives null", () => {
  expect(homeOf({ HOMEDRIVE: "C:" })).toBe(null);
  expect(homeOf({ HOMEPATH: "\\Users\\x", HOMEDRIVE: null })).toBe(null);
  expect(homeOf({})).toBe(null);
});
