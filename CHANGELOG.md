HaiKrew is a Claude Code mod. It sets the model used for agent launches (the gate), adds squeeze and read guards on tool calls, keeps a ledger of agent runs, and shows the crew in a `/haikrew` pane. Release 0.1.0 introduced the gate, guards, ledger, pane, the haiku-coder and haiku-scout agents and the crew-overseer skill. Releases 0.4.0 to 0.5.5 added per-task model rules, rule effort and selectors, checks, ledger suggestions and a packaging change. Releases 0.6.0 to 0.6.5 redesigned the `/haikrew` pane and the band above the prompt, made the crew the default route for spec-able work, gave subagents names, set token warnings per model and added review tiers. The newest release covered here is 0.6.17, dated 2026-11-29.

## 0.6.17 — 2026-11-29

- On Windows without `HOME`, the mod finds the home folder through `USERPROFILE` (then `HOMEDRIVE` and `HOMEPATH`). Before, squeeze and the late-failure flags could not find the store folder there.
- The SessionStart hook runs `node scripts/haikrew.mjs session-start` instead of `sh -c`, so it works on Windows without a Unix shell. `session-start` writes `~/.claude/plugins/store/haikrew-env.json` (the Node version and the time) and starts `late-failures` in the background, detached and without a window; a failure in that background start never fails the hook.
- Squeeze waits for Node. It redirects a command only when the env file names Node 22.18 or later seen within 14 days. Otherwise the command runs unchanged, and one toast per session says squeeze is paused until Node is installed. The bare `haikrew` launcher rewrite is unchanged.
- README: a "New to Claude Code?" section with the desktop-app steps (Plugins, Add marketplace, Sync, install haikrew, restart, `/haikrew`) and the terminal commands, plus the Node and Windows notes.

## 0.6.16 — 2026-11-21

- `package.json` with `"type": "module"` at the repo root and in `plugin/`, so a `package.json` with `"type": "commonjs"` in a parent folder no longer breaks the CLI.
- Transcripts over 4 MiB are recorded. `$.fs.read` rejects them, which silently dropped the ledger row and the review plan. A failed read now falls back to the new `haikrew digest`, which streams the file. Where that cannot run, the run gets a `partial` row and still gets a review plan, with a toast. A partial stop does not replace a row the agent already has, or its stored review packet unless the agent changed more.
- Squeeze's suggested command keeps a leading `cd x &&` or `A=1` in the shell. It used to put them after `--`, where squeeze spawned `cd` itself and the real command ran in the wrong folder, or spawned `A=1` and failed.
- `record_verdict` writes under the ledger lock, so a run recorded at the same moment is no longer lost.
- dagr export (off by default, Settings › General › dagr graph; `dagr.enabled`, `dagr.debounce_ms`): while on and a crew works, `.dagr/haikrew.json` in the session folder is kept a valid dagr contract-v3 run, so `dagr view .dagr/haikrew.json` shows the crew as a live graph: one task per agent, review tasks depending on the work they check, a checker's FAIL as a rejected attempt and the send-back as a new one. Evidence is `reported` for a checker's or `record_verdict` verdict, `asserted` for an agent's own, `settled_unverified` when nobody claimed anything; never `verified`. No herdr or dagr is needed to produce it: HaiKrew validates the document itself (`haikrew dagr-publish`, tested against real `dagr check --strict`). Terminal CLI only; the desktop app says so in the settings card. It never touches bellwether's `.dagr/run.json`, refuses a symlinked `.dagr`, and adds `.dagr/.gitignore` when it creates `.dagr/`. Switched on mid-session, it starts at the next agent launch. Design: docs/specs/2026-11-13-dagr-run-design.md.

## 0.6.15 — 2026-11-08

- A subagent that passes its token limit is now named to the main conversation, not only toasted in the user's pane: a note in the same path as review notes, with the agent's name and id so the lead can message it and retire it (commit, hand off, stop). Once at the limit and once at 1.5x, per agent. Setting `checks.token_notes`, on by default.
- The launcher moved from `plugin/bin/` to `plugin/scripts/` (#2), because claude.ai organization distribution rejects a plugin with a top-level `bin/` directory. Inside Claude Code the mod rewrites a bare `haikrew` in Bash commands, on the main thread and in subagents, to the launcher path, so `haikrew verify` and the other examples still run; the squeeze guard accepts the scripts and older bin paths. In a terminal, run `node <repo>/plugin/scripts/haikrew.mjs` or link `plugin/scripts/haikrew`.

## 0.6.14 — 2026-10-24

- The late-failures CLI reads settings from a marketplace install's store (`haikrew_haikrew-*.json`) as well as an inline one. Before, a marketplace install fell back to default settings.
- `board` tool (crew board Phases 2 and 4): `query` returns claims and decisions on given paths (default 40 lines, `limit` up to 400, end directories with "/"), `decide` appends to the per-repo decision log (200 lines, older moved to an archive), `status` shows an agent its own state, `summary` gives a director one screen of its subtree (agents, conflicts, new decisions, unattributed changes). Not gated by `agents.control`. Settings `board.decisions`, `board.decisions_max`.
- Runs whose files are all in temp or scratchpad folders get no review note.
- Board summary: main-thread writes count as attributed; unattributed changes compare absolute paths (relative writes resolve against a leading `cd` or the session folder); runs are named by crew name, then tag name, then id.
- Contracts (Phase 3) are on hold: the seams bench baseline scored 12 of 12 integration suites on the first try, so the current tasks cannot show a gain.

## 0.6.12 — 2026-10-13

First round of the crew board (docs/specs/crew-board.md, Phases 0 and 1).
- Bash writes are classified before they run. Detection now covers `sh -c`/`bash -c` strings, every `sed -i`/`perl -i` file, quoted targets, `>|`, `>&file`, `dd of=`, `curl -o`, `git -C`, and git commit, checkout, restore, reset, merge and stash pop/apply (reported as a repo-wide write). Targets after a leading `cd` resolve against that directory. `/dev/null` and other devices are not writes.
- Read-only agents are enforced: a Bash write by `haikrew:haiku-checker`, `haikrew:sonnet-reviewer` or `Explore` outside temp folders and the scratchpad is refused (`guards.read_only_agents`, on by default). A write target that is not a literal path is refused for them too. Known misses: `node script.js`, `eval`, interpreter heredocs.
- Unattributed changes: a `git status` snapshot at spawn and at stop; repo changes no agent's recorded writes explain are listed on the run and in its review packet. Run rows record `files_by` (edit tools vs shell).
- File claims (`board.claims`: warn by default, deny, off): an agent's first write claims a file, and `owns=a.ts,dir/` in the HAIKREW tag line claims files at spawn. Under warn, a write to a file another live agent holds (not a parent or child) is refused once with the holder's name and a retry hint; a retry goes through and the director is told. Claims are released 30 minutes after the holder stops (`board.claim_grace_min`). Conflicts are logged with whether the writer backed off. Read-only agents never claim. Relative Bash targets without an absolute leading `cd` are not claimed.
- Seams bench (`bench/seams/`): four tasks, each split into three parallel specs around a shared runtime interface, with hidden unit and integration tests, to measure coordination with and without the board.

## 0.6.11 — 2026-10-12

- One definition of a run's result: `outcome()` in ledger.ts. A late failure is a failure whoever judged the run; otherwise the checker's or reviewer's verdict; otherwise unjudged. Pass rates, track records, routing, the outcome table, insights and the decider's calibration all read it. Before, routing counted a checked pass that later failed as a failure while the outcome table, insights and track records counted it as a pass.
- `haikrew verify` in this repo also runs the bench reference check, so it runs the same checks as a release.
- crew-overseer: fix specs carry the root cause with file:line; specs name `haikrew verify`, not a narrower test command; after a third fix round on the same module the overseer reads that area itself and fixes or redesigns it once.
- release.sh can be re-run after its try step fails: it skips the version commit that is already made.

## 0.6.10 — 2026-10-12

- Names survive resumes: an agent sent a follow-up message after it finished keeps its crew name (agent id to name map, up to 200). Before, it got a new name, so reviewer verdicts naming it matched nothing.
- Run rows count `resumes` (only when there is new work; a repeated stop event does not count) and keep `first_checked`, the first checker verdict, so "failed review, fixed, passed" is recorded.
- A repeated stop event no longer wipes a checker's verdict.
- Self-reported verdicts no longer count: an agent's own "VERDICT: PASS" is stored as `self_verdict`. Only a checker or reviewer sets `verdict`. Pass rates, track records, routing and insights use checked verdicts only. Older rows without a checker count as unchecked, so insights may show fewer judged runs and lower pass rates.
- Routing pass rate: a late failure counts as a judged failure (the old formula subtracted late failures from passes without counting them as runs, so a run a checker failed that later also failed late could push the rate below zero; unchecked runs were counted as passes).
- The ledger pane labels unchecked verdicts "(self-reported)".
- Late-failure detection still considers runs with only a self-reported pass.

## 0.6.9 — 2026-10-12

- README rewritten for 0.6.8 and later: shorter, with sections, and settings and CLI tables.
- Review: changes that touch only `.md` or `.mdx` files get the light tier (Haiku checker), whatever their size. Agent, skill, command and CLAUDE.md files keep the normal size rule.
- The reviewer and checker agents can call `review_packet` (added to their tools list), so they no longer fall back to `git diff`.
- Decider: a failed call (timeout, HTTP error, invalid answer) is recorded as an error decision with its latency instead of leaving no record. Error records are never treated as picks.
- Decider: decision records always carry size, spec clarity, terminal-heavy and has-tests. An unanswered feature is null (unknown), not false. Bare boolean answers are read.
- Ledger: a checker or reviewer verdict that arrives before the run it checks is held (24 hours, at most 50 held) and applied, with its defect counts, when that run is recorded. Before, it was dropped.
- `node_modules/` is gitignored.
- Policy: an unknown task size (`""` or null) is treated as `?`.

## 0.6.8 — 2026-10-12

Lab evidence (15 tasks over three runs): two parallel Haiku coders never beat one, an adversarial checker found real defects the tests missed in most realistic tasks, and checkers sometimes hung on their own infinite-loop probes.

- Late-failure detection works in the desktop app: `haikrew late-failures [--days N]` runs git for the ledger's passed runs and writes `~/.claude/plugins/store/haikrew-late.json`; a SessionStart command hook runs it in the background, and the mod merges that file where `$.process` (CLI only) is unavailable. When neither path exists the Insights card says detection is off.
- Update check: new setting `pane.update_check` (default on). At most once every 6 hours the mod fetches the latest `plugin.json` from GitHub (nothing is sent); when a newer release exists the pane shows a strip with an Update button and release notes link, and the main agent says "A HaiKrew update is available!" in a speech bubble in the band, whose hover card has the same button. The button runs `claude plugin update haikrew@haikrew` and then asks for a restart.
- Bench: the `bench/` folder holds six terse-spec tasks with hidden suites, reference solutions and `prep.sh`, `score.sh` and `refcheck.sh`; its README records setups S and C, and B (two parallel coders) as retired, with the run 3 numbers. `scripts/try.sh` runs `refcheck.sh` (about 5 s). New skill `bench` tells the main model how to launch a Sonnet lab lead to measure setups or models.
- Checker: every probe run is wrapped in a 20 s timeout (`timeout`, or `perl alarm` on macOS), and a probe that times out is reported as a finding.
- Checker stats: when a check run stops, its BROKE entries that show a defect are counted as `defects_found` on the checker's run and `checker_defects` on the checked run. The Insights card and `haikrew analyze` show the checker catch rate per job, language and size: checked runs with at least one defect, out of checked runs that have a count.
- Data-driven checker skip: new setting `review.checker_skip_after` (default 15, 0 never skips). A light change whose job, language and size has that many checked runs with no checker-found defect gets no checker (the main model glances), with the reason "checker found nothing in N runs of this kind". A defect found resets the count. New setting `review.checker_recheck_every` (default 5, 0 never) runs the checker on every Nth light run of a skipped kind; skipped runs are marked `checker_skipped` in the ledger and counted per bucket.

## 0.6.7 — 2026-10-12

- Marketplace: a second entry, `clefkit` (typed decisions from Clef models, from `adriancmurray/Clefkit`, path `plugin`), and a README section on using it as the decider backend.
- Late failures: a run that passed is flagged `late_fail` (with `late_fail_commit`) when, within `ledger.late_fail_days` days (default 5), a later commit in the same repo touches a file it changed and its message says fix, revert, bug, broke or regress. When a run is recorded it keeps its repo root and repo-relative paths; at the first agent launch of a session the mod runs one `git log --since` per repo for runs from the last window. Older runs without those fields are skipped.
- Decider health: with `decider.mode` on, the first agent launch (then at most every 10 minutes) checks `<url>/health` with a 1.5 s timeout. A failure shows one toast and a warning line on the Decider settings card, with the command to start the server; the line clears when the check passes.
- The delegation note tells the main model to batch when it must act itself, and states a break-even rule: delegate when a step needs more than about 5 tool calls at a 200k-token context (about 10 at 100k) or would read more than about 20k tokens; prefer dedicated agent types (about 10k tokens at start against about 50k for a general-purpose agent).
- Decider features and data policy: the decider receives task features (size level and others), and `policy.ts` chooses the model from the ledger's per-bucket record (job, language, size), counting late failures against a model and exploring a cheaper pick at `explore_rate`.
- Routing analysis: `outcomes.ts` and `insights.ts` compute checked pass rates, late failures, escalations and paid tokens per accepted result; the pane has an Insights card and `haikrew analyze` prints the same as a table, with the Clef calibration (over- and under-escalated).
- New agent `haikrew:sonnet-reviewer` (Sonnet, read-only): reviews the risky hunks from the review packet, runs the tests and ends with a `VERDICT` line. Standard and deep review notes now name it as the `subagent_type`, with the model and effort the plan sets.
- A Sonnet or Opus subagent (not on a review or check job) gets a lead note while nested agents are allowed: it hands the bulk work to Haiku agents and keeps the judgment. Haiku agents, reviewers and checkers get no note.

## 0.6.6 — 2026-10-12

Fixes from a full audit (five auditors, one checker, every fix reviewed), plus a decider slot for decision models.

- Gate: a model the caller names is checked against `allow_opus` on every path, pinned agent types and forks included, in any letter case. Agents can no longer change `gate.enabled`, `gate.pinned_types` or `gate.rules_override`.
- `haikrew verify` works as a bare command: the plugin ships an extensionless `bin/haikrew` launcher. `squeeze` keeps up to 256 MiB of output, so a long passing build is no longer reported as failed.
- Verdicts: reports handed back through `SubagentHandback` are read again, so coders' STATUS and VERDICT lines count. A checker's `VERDICT: PASS|FAIL for <name>` no longer judges the checker's own run, names match however they are spelled (underscores, case, trailing text), and interrupted turns are not counted as attempts.
- Review tiers: writes made through shell commands count as changes; scratch paths, refused calls and failed calls do not; removed lines count. Deep reviews stay with the main agent when it is at least as strong as the deep reviewer. With agent tools off, review notes carry the context packet instead of naming tools. `deep_jobs` entries match by prefix (`security` covers `security-review`). Subagent names are unique within a session.
- Ledger: reads and writes are serialised, so two agents finishing together both get recorded. Output averages use live-counted runs; transcript-only output counts are lower bounds and show with "≥".
- Band: the drawing stays under the 131,072-character limit at any width and crew size (largest measured 124,869), and a "+N" mark counts agents not drawn. Model dots on the home page follow the band colours.
- `scripts/try.sh` runs every CLI spec; `scripts/release.sh` stages CHANGELOG.md and checks it for private paths.

Decider slot (off by default):

- Decider slot: a `decider` settings section (`mode` off, shadow or decide; `url`, `timeout_ms`, `min_confidence`, `explore_rate`) asks a SystemOne-compatible endpoint (the local Clefkit server at http://127.0.0.1:8790, Jev or a proxy) for a model, effort and review need for launches that name no model and match no rule. Shadow only records the answer; decide applies a confident model and effort (Opus still needs Allow Opus). Errors and timeouts leave the launch as it was. The task text (first 4000 characters), the tag, the session folder's name and a table of past results are sent to the endpoint.
- Exploration: with probability `explore_rate`, a pick above Haiku runs on the next cheaper model when the endpoint gives it at least 0.25. Such runs are marked and get at least a standard review. Shadow mode records "would explore" only.
- Each ledger run keeps a `decision` (mode, model, effort, review, confidence, explored, latency, model probabilities) until the run is folded into a monthly bucket. History sent to the endpoint uses mean tokens in the `median_tokens` field.

## 0.6.5 — 2026-10-12

- Review tiers: when a subagent finishes, HaiKrew picks how its work gets checked from the files it changed, the size of the change, its test claim, its job and the model's checked record: light (the main agent glances), standard (a Sonnet reviewer) or deep (an Opus reviewer, or Sonnet when Opus is not allowed). Thresholds and reviewer models are `review.*` settings.
- Reviewers start from a context packet (the original spec, the agent's report, the files it changed, its test claim) through the new `review_packet` tool, and the main conversation gets a one-line note with the tier.
- The checker's verdict replaces the worker's: a reviewer ends with `VERDICT: PASS|FAIL for <name>`, or the main agent calls `record_verdict`; pass rates count checked work.
- Fixes from a review: the one-time ledger repair skips unreadable transcripts and keeps runs added meanwhile; a resumed agent shows as working and keeps its earlier tokens.
- The band re-anchors its animation timing on every redraw, stays under the 131k limit at any width, and re-reads agents' latest lines at most every 10 seconds; a larger magnifier and a swaying thinking pose.
- Pane rows keep their buttons inside the card when text is long; the band's hover card leads with a small transcript icon.
- `patterns check` reads `--dir` (default `./patterns`) and fails when the folder is missing; the unread `patterns.*` settings are gone.

## 0.6.4 — 2026-10-12

- The band above the prompt draws Claude bots in vector art. Their faces change with mood, and their poses show desk or terminal work, a magnifier, a book, a thought bubble, coffee while waiting, and a gauge when an agent passes its token limit.
- The crowned main agent mirrors the live turn: thinking, writing, reading, editing, running a command, searching or directing.
- The scenery behind the bots is mountains, a city, a forest or hills, with a sky that follows the clock and shows the real moon phase. Extras include shooting stars, aurora, lit windows, fireflies, birds, snow in winter and leaves in autumn.
- Subagents get names. The main agent picks one per tag line, and HaiKrew falls back to a list of 46. A spec's tag line may set the name. Names appear in hover cards (with activity, elapsed time and tokens), the crew card and the transcript pane, with the agent type shown beside them. The delegation note asks the main agent to name its agents.
- Token warnings are per model: Haiku 800k, Sonnet 400k, Opus 200k. They scale with effort (low 0.5x, medium 1x, high 1.5x, xhigh 2x, max 3x). `checks.token_warning` is replaced by `checks.token_limits` and `checks.token_effort_scale`. An unknown model takes the smallest limit.
- The band redraws only when its state changes, with a 15-minute tick so an idle sky keeps moving. Animations continue rather than restarting on redraw.
- The band is an exact 3-row height, with smaller pixels and stars across the whole sky.

## 0.6.3 — 2026-10-12

- The ledger judges a run by its last `VERDICT: PASS|FAIL` or `STATUS: done|blocked` line. Runs with neither line are unjudged and left out of pass rates. Before this change they counted as failures (165 of 167 runs in the author's ledger).
- Token counts are new work (input, cache writes and output), counted live per step. Cache reads are shown separately as "cached".
- On first start, kept runs are re-read once from their transcripts (ledger_v2). Suggestions use judged runs only.
- The main agent leads the band above the prompt. It stands larger than the subagents in its model's colour, wears a crown, wizard hat or cap, and shows whether it is working, directing, waiting or asleep.
- Subagents in the band have two legs and arms and act out their work. A pixel sky follows the clock, with stars, the real moon phase and optional clouds. The sun or moon opens the pane. Model colours are settings (Haiku purple, Sonnet teal, Opus orange).
- Hover cards no longer overlap, and each subagent's card opens its transcript in a HaiKrew pane.
- A pinned agent type matches with or without its plugin prefix, so `haikrew:haiku-coder` keeps its own model.

## 0.6.2 — 2026-10-12

- Fixed: the agent tools `status`, `set_setting`, `add_rule` and `remove_rule` showed an error on every call, even when the change had been saved. Claude Code rejects a plain object as a tool result.
- `status` now answers with its report as JSON text. The change tools answer with a one-line confirmation.
- A wiring test calls each tool and checks that the answer is text and that the change landed.

## 0.6.1 — 2026-10-12

- The gate asks the main model to hand work to the crew. A new setting, `gate.delegate`, is on by default and is only active while the gate is on. It adds a short note to the main conversation's CLAUDE.md text, a standing request to hand spec-able work to haiku-coder and haiku-scout. Subagents never receive the note.
- The note states the current default model, the Opus setting, the routing rules and nesting.
- The crew-overseer skill triggers on any task that writes more than a few lines of code, with or without a verify command.
- The pane's Routing summary shows "crew preferred".

## 0.6.0 — 2026-10-12

- The `/haikrew` pane is redesigned as one page in the desktop app. It opens with a pixel-art banner, then Controls, Your crew (each working agent's latest message), Token use, Track record and Settings. Each card folds to one line.
- The animated crew walks in a band above the prompt and opens the pane from a hover button.
- Rules, instructions, default effort and squeeze patterns are chosen from dropdowns and buttons, and read as sentences. Stored formats are unchanged. On/off settings are shown as Off | On. The terminal keeps a plain three-tab version.
- New settings: `pane.open_on_start`, `pane.time_style`, `pane.crew_band` and `agents.control` (off by default).
- New agent tools: `status`, `set_setting`, `add_rule` and `remove_rule`. They cannot change agent control or allow Opus.
- Suggestions go both ways. A job that a stronger model nearly always passes is offered one model down, replacing its rule. Untagged runs get an inferred job, shown as inferred and never turned into rules.
- A failed agent offers "Retry on Sonnet", which asks the main conversation to rerun it.
- `checks.token_warning` (200k by default) warns when one subagent passes that many tokens, with a toast, a mark in the crew and a "!" in the band.

## 0.5.5 — 2026-10-08

- The ledger no longer builds its strings from templates.
- Guard wording no longer uses the word "pass", which a directory scan had flagged as a false trigger.
- No behaviour change is described in the commit.

## 0.5.4 — 2026-10-08

- Comments and literals that a directory scan read as environment reads or built commands are reworded.
- No behaviour change is described in the commit.
- Part of a run of releases (0.5.3 to 0.5.5) that reword code to stop directory scan false triggers.

## 0.5.3 — 2026-10-08

- The settings rename is finished.
- A settings loop variable and a heading regex are renamed or reworded, because a directory scan flagged them.
- No behaviour change is described in the commit.

## 0.5.2 — 2026-10-08

- Squeeze logs are written to the temp folder.
- The exact seam prompt is now disclosed.
- Test examples use neutral paths.

## 0.5.0 — 2026-10-08

- Rules can set an effort level, and there is a default effort.
- Rules can match on language (`lang`) and working directory (`cwd`) selectors, and on combined terms.
- Gate settings can carry agent instructions.
- A checks section adds a hook-bypass guard and a parallel-batch seam check.
- The ledger offers rule suggestions. Adding a suggested rule takes two presses.

## 0.4.0 — 2026-10-08

- The gate is off by default. A fresh install passes agent launches through unchanged.
- Per-task model rules: ordered rules on `job:`, `type:` or `desc:` map a task to a model. `gate.rules_override` lets a matching rule replace a model that the launch names.
- The Opus check applies to the model a rule resolves to, and names the rule that chose it.
- Removed: the stats CLI (which read `~/.claude/projects`) and the `HAIKREW_DATA` environment override.
- The README discloses every hook, the session usage shown in the Tokens tab, and what is not read.
- The plugin is packaged in `plugin/`, settings are kept in the mod store, and process use is dropped.
- A pixel icon: a crew lead with three outlined crew members.

## 0.1.0 — 2026-10-08

- First release of HaiKrew, a Claude Code mod for token-efficient agent crews.
- A model gate on agent launches, with squeeze and read guards on tool calls.
- A condensing ledger of agent runs, and a `/haikrew` pane with a live pixel crew.
- Two crew agents, haiku-coder and haiku-scout, and the crew-overseer skill.
- A small CLI.

## What has NOT been verified

- This changelog was written from commit messages only (`git log`, subjects and bodies). The code, tests, released artefacts and the installed plugin were not read or run.
- Dates are author dates from `git log`, not release or publish dates.
- Versions 0.2.0 and 0.3.0 have no commit subject with that version, so they have no section. 0.3.0 is named only in the body of 7e80e56, whose work is folded into 0.4.0. No commit names 0.5.1.
- Commits without a version subject are folded into the next version above them in history. The tests-only commit 0574da1 is folded into 0.5.2.
- The 0.5.0, 0.4.0 and 0.1.0 commits use the subject form `HaiKrew X.Y.Z:` rather than `X.Y.Z:`, and are treated as releases.
- Feature descriptions (guards, the hook-bypass guard, the seam check, the Opus check, token limits, the band art) are taken from commit text and were not checked against behaviour.
- Numbers (token limits, the list of 46 names, the 15-minute tick, 165 of 167 runs) are copied from commit messages, not measured.
- The 0.5.2 to 0.5.5 entries are thin because their commit messages describe only wording and renames.
