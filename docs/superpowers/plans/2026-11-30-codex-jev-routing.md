# Codex Jev Routing Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation and one independent whole-change review.

**Goal:** Make Jev an optional automatic decider in the Codex router and enable it in the owner's installation.

**Architecture:** Preserve routing precedence and use one bounded TypeSafe Choice to choose a configured tier. Keep transport, validation, fallback, and execution in code.

**Tech Stack:** Python 3.9+ standard library; unittest; TypeSafe HTTP API.

**Spec:** `docs/superpowers/specs/2026-11-30-codex-jev-routing-design.md`

## Global Constraints

- Preserve explicit choices, inherited forks, sensitive rules, and existing receipts.
- Ship `off` by default; support `shadow` and `decide`, confidence 0.85, timeout 1500 ms.
- Never execute credential files or log secrets/task text; no redirects or retries.
- Preserve draft status and do not request upstream review.

## Review Focus

- Malformed, non-finite, out-of-range, or contradictory API answers must fall back.
- Explicit choices and sensitive rules must not make unnecessary external calls.
- Slow, failed, redirected, or oversized responses must not block a launch indefinitely.
- Credentials must stay in the Authorization header and out of diagnostics.
- CLI behavior and the installed copy must exercise the same decider code.

### Task 1: Route with Jev and document the contracts

**Files:** `codex/skills/haikrew/scripts/router.py`, new `scripts/jev_decider.py`,
`config/routing.json`, `codex/tests/test_router.py`, new `codex/tests/test_jev.py`,
`codex/README.md`, and the packaged skill instructions.

**Interfaces:** Keep `route(event, config)` returning `(hook_output, reason)`.
The decider returns a validated tier plus metadata; it never launches a worker.

- [x] Write tests for changed routing and every Review Focus behavior, using synthetic transport responses at the network boundary.
- [x] Run the new tests and observe failure because the decider is absent.
- [x] Implement the bounded decider, optional config, precedence, and metadata.
- [x] Run `python3 -B -m unittest discover -s codex/tests -v`; expect all pass.
- [x] Update README and skill guidance with opt-in, credential loading, data sent, fallback, cost metadata, and runtime proof limits.
- [x] Run skill validation and `.haikrew/verify`; report any baseline failure by name.
- [x] Obtain independent review, address material findings with regression tests, then commit.

### Task 2: Enable and verify the installation; update the PR

- [x] Preserve existing local skill customizations and back up replaced files outside the source tree.
- [x] Install reviewed routing files; configure local `decide` and the existing private environment file.
- [x] Run the installed router on a public synthetic brief, record actual Jev usage and latency, and dispatch its returned arguments.
- [ ] Push the existing draft branch and rewrite PR #4 around its final behavior and verification.
- [ ] Read back the PR commit/draft status, preserve the checkout, and publish one final handoff.

## Verification ledger

- Baseline: 14 Python and 27 Node tests passed. New automatic-tier test failed
  against the original adapter, then passed with the implementation.
- Independent review found four issues: invalid lexical effort could reach Jev;
  oversized JSON integers raised OverflowError; tied probabilities could route;
  and a credential FIFO could block. All were reproduced with regression tests
  before correction. The fixed suite passes 31 tests on Python 3.9 and 3.15.
- The probability threshold now applies to both reported confidence and winning
  probability. This conservative refinement can retain lexical routing more often.
- Skill validation passed with PyYAML 6.0.3 in a disposable validation directory.
- Before updating the upstream base, full verification had 445 Claude plugin
  passes and one existing failure: `on the desktop the crew sits in the band above
  the prompt, unless turned off or a survey holds it`, with missing `clock.after`.
  The release script stopped before its bench phase. The changed files do not
  include that plugin or test.
- A synthetic public brief resolved to Jev 1.14.0, selected bounded with confidence
  0.98 in 294 ms, and its returned worker arguments completed successfully.
  Observed usage: 482 input and 39 output tokens. This is portable dispatch proof.
- Upstream main `029ea9f` was merged and the README conflict resolved by retaining
  both install guides. Final Node checks: 83 pass, 2 platform skips; plugin tests:
  486 pass. The old desktop failure is resolved by the upstream changes.
- The release wrapper cannot count its benchmark tests without GNU `timeout` on
  this Mac. Equivalent direct Node execution with Python's 180-second per-process
  timeout passed all six reference cases (138 assertions), and every starter
  failed its hidden suite as expected. No benchmark source was changed.
- The installed routing code matches the reviewed checkout. Local skill additions
  were preserved, and backups kept outside this repository. An installed-default
  router call selected bounded at confidence 0.98/probability 0.99 in 259 ms; its
  worker completed. Two observed Jev 1.14.0 calls used 964 input and 78 output
  tokens, costing $0.000040488 at the verified $0.042 per million input tokens.
- Native hook interception remains unproven in this orchestration environment.
