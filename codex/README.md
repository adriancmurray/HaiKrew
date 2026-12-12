# Codex adaptation (WIP)

This contribution packages an existing standalone HaiKrew skill for OpenAI Codex,
its standard-library Python router, and a configurable routing policy. The main
conversation scopes work, launches bounded helpers, reviews the actual changes
and runs repository checks. The Claude plugin remains a separate runtime.

This is a draft awaiting the contributor's review. No upstream review is requested
yet. The model names below are aliases exposed by the originating runtime, not a
claim that those names are available to every Codex or API account.

## Install the skill

Requires Python 3.9+ and a Codex environment with helper-agent tools. Inspect the
files before installation. Copy `codex/skills/haikrew/` to the skill location your
Codex client supports, such as `~/.agents/skills/haikrew/`. Compare and preserve
any existing installation rather than overwriting it blindly. Invoke `$haikrew`.

Before use, check the live spawn tool's supported models, efforts, fork semantics
and concurrency. Review `config/routing.json` and the `MODEL_EFFORTS` catalog
in `scripts/router.py` together if your runtime differs. Supplied originating
defaults are `gpt-6-luna`/medium for bounded tasks, `gpt-6.2-sol`/medium for
routine work and `gpt-6.3-astra`/high for sensitive work. There is no dynamic model
discovery in this draft.

The supplied catalog permits `gpt-6.3-astra` at low, medium, high, xhigh, max,
ultra, or persistent effort. `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`,
`gpt-6.1-sol`, `gpt-6-astra`, and `gpt-6-sol` permit low through ultra;
`gpt-6-luna` and `gpt-5.6-luna` permit low through max. Persistent effort is
valid only for `gpt-6.3-astra`. Explicit choices still require the receiving
runtime to advertise support.

## Thrifty mode

When the user says `$haikrew thrifty mode` or `thrify mode`, put
`HAIKREW mode=thrifty job=implement` on the first line of each worker brief
for that task, choosing the appropriate job tag. Use `mode=standard` to switch
back. A first-line mode overrides the top-level `mode` in `config/routing.json`,
which defaults to `standard`.

Thrifty mode uses the configured bounded model (GPT-6 Luna by default) at low
effort for automatic bounded and routine assignments. Prefer direct tools for
deterministic work. Keep briefs short and escalate difficult work with an
explicit model. Sensitive classifications, configured visual jobs, inherited
forks and explicit model or effort choices retain their standard behavior.

## Portable routing

Save the proposed launch envelope from the skill as `event.json`, then run:

```sh
python3 /path/to/haikrew/scripts/router.py < event.json
```

On an `allow` decision, the overseeing agent passes the full `updatedInput` object
to its advertised collaboration spawn tool. `deny` requires fixing the input or
policy; an empty response preserves inheritance. Do not pass `--log` in this mode.
Running the script produces routing data; it does not launch a model, authorize
a tool call, or establish that native interception occurred.

The optional `--config /path/to/routing.json` selects another validated policy.
Sensitive lexical cues override cheap job tags. Explicit supported choices are
kept. Full-history forks inherit and cannot include model or effort overrides
under this adapter's contract. These contracts must match the receiving tool.
For an explicit supported review override, the launch arguments can include:

```json
{
  "task_name": "sensitive_review",
  "fork_turns": "none",
  "model": "gpt-6.3-astra",
  "reasoning_effort": "persistent",
  "message": "Review the scoped authentication diff and report findings."
}
```

Omitting effort for an explicit model preserves the runtime's default effort.
An effort-only override must be supported by the automatically chosen model.

## Automatic Jev decisions

The optional decider adds a semantic judgment to the same router command. It uses
[TypeSafe's System One API](https://docs.typesafe.ai/api/system-one) and one Choice
over `bounded`, `routine`, and `sensitive`; code maps the answer to the configured
model and effort. Jev does not launch workers or grant tool permission.

In `config/routing.json`, set `decider.mode` to `decide` to apply confident
answers, or `shadow` to observe suggestions while retaining lexical routing.
Both reported confidence and the selected option's probability must meet the
threshold, and the selected option must be the unique most likely answer.
The shipped default is `off`, which makes no external call. The remaining defaults
are `model: "jev-latest"`, `min_confidence: 0.85`, and `timeout_ms: 1500`.
The threshold is a configurable starting point, not a measured accuracy claim.

Supply the key through the environment variable named by `decider.api_key_env`
(default `TYPESAFE_API_KEY`). For hooks that do not inherit that variable, configure
`decider.env_file` with an absolute path or a `~/` path to a private file containing
`TYPESAFE_API_KEY=...`. Keep the file outside the repository with owner-only access.
An existing environment variable takes precedence, including an empty value.
The file is parsed as data: no shell sourcing, expansion, or command execution.
Only regular files are read; pipes, devices, and symlinks are refused.
No credential or personal path is included in this contribution.

When enabled, the router sends the proposed task brief (the launch's `message`,
`prompt`, `description`, and `task` fields) to `https://api.typesafe.ai/v1/systemone`.
Do not put secrets in worker briefs. It sends no repository files, conversation
history, or separately collected local state. Empty briefs and briefs over 4000
characters skip the call. Explicit models, full-history inheritance, invalid
launches, and the sensitive lexical override also bypass Jev.

Missing credentials, malformed responses, low confidence, incompatible explicit
effort, and service failures use the existing lexical route. The request runs in
a child process with a total timeout capped at 3000 ms, no redirects or retries,
and a 64 KiB response limit. The key travels to that child over stdin, never argv.
Keep the native hook's outer timeout above the request timeout.

`permissionDecisionReason` carries sanitized `haikrew_decider` metadata: status,
selected tier/confidence when valid, latency, and observed model/token usage when
returned. Native receipts include the same metadata; neither includes task text
or credentials. Portable routing still creates no receipt by default. If using
the TypeSafe skill, record successful observed usage in its session ledger using
the [current model price](https://docs.typesafe.ai/models). Timeouts may hide a
billed upstream result, so missing usage is unknown, not proof of zero cost.

Verify with a harmless synthetic brief: inspect the decider metadata and the
returned launch arguments, then dispatch those arguments through the live tool.
This proves the portable workflow. It does not prove native hook interception.

## Optional native hooks

Use portable routing unless interception has been demonstrated in the receiving
local Codex runtime. The current [Codex hooks documentation](https://learn.chatgpt.com/docs/hooks)
describes `PreToolUse.updatedInput` and review/trust requirements. Cloud
orchestration does not execute local command hooks, including when a computer
performs the tool work.

For an authorized local installation, merge a matcher for the actual advertised
spawn-tool spelling into the existing hooks configuration. A representative
handler is:

```json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "^(spawn_agent|collaboration[.:]+spawn_agent)$",
      "hooks": [{
        "type": "command",
        "command": "python3 /absolute/path/to/haikrew/scripts/router.py --log /absolute/existing/private-directory/routes.jsonl",
        "timeout": 5
      }]
    }]
  }
}
```

Use your installation paths and an existing private receipt directory. Preserve
other hooks and avoid duplicate registrations. This repository does not install
or enable hooks. Open `/hooks`, inspect and trust the exact definition. Do not
edit trust hashes or bypass that review.

Then verify a real no-model helper spawn, the native hook receipt and the worker's
actual model. A fixture's JSON output or a portable dispatch is insufficient.
Optional receipts contain route metadata and hashed identifiers, not task text;
they are not an authorization or security boundary.

## MacBook Minion integration

The optional [MacBook Minion skill](https://github.com/ashrocket/macbookminion/tree/main/skills/macbook-minion)
moves portable tool execution and scratch storage to compatible SSH workers.
Install and pair it through its own documented workflow. Reuse its canonical
private configuration, persistent queue, coordinator and per-worker job lock.
No Minion configuration or credentials are included here.

An overseer first defines a bounded tool job and reviews its transfer list. Using
the installed controller and a reviewed task/script/source directory:

```sh
python3 /path/to/macbook-minion/scripts/minion.py pressure
python3 /path/to/macbook-minion/scripts/minion.py route TASK.json
python3 /path/to/macbook-minion/scripts/minion.py offload SOURCE \
  --task TASK.json --script JOB.sh --owner PROJECT/SESSION_ID \
  --title 'Bounded task' --description 'Scope and expected artifacts'
```

Inspect the placement result: `local` or `defer` submits nothing. Preserve the
worker/job IDs and reconcile existing jobs before retrying a submission. Verify
exit status and checksummed returned artifacts before integrating. Keep reasoning
on the subscription agent and unknown quota readings unknown. This workflow
does not add model quota or bypass task permissions; a remote working directory
is not an OS sandbox.

## Verification and remaining work

```sh
python3 -m unittest discover -s codex/tests -v
python3 /path/to/skill-creator/scripts/quick_validate.py codex/skills/haikrew
node --test tests/*.spec.ts
```

The repository's `.haikrew/verify` is the full Claude plugin/release check; inspect
it and satisfy its prerequisites before claiming release verification. The Python
suite exercises routes, overrides, fork handling, malformed input, custom policy,
CLI behavior, Jev confidence and fallback, credential parsing, bounded transport,
and receipt privacy. It makes no model or network calls.

Before promotion: the contributor reviews the diff, supported Codex deployments
and model configuration are agreed, and real native interception is demonstrated
where claimed. Automated routing tests do not prove a model ran, token savings,
a Minion run or compatibility across Codex clients. The draft adds no crew pane,
verdict ledger, plugin installation or background service to Codex.
