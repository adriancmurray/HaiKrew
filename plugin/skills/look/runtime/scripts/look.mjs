#!/usr/bin/env node
// Small standalone entrypoint used by the look skill and its Codex installation.
const { lookMain } = await import("../src/look.ts");
process.exitCode = await lookMain(process.argv.slice(2));
