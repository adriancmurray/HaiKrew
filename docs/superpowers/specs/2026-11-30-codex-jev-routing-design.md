# Jev decisions in Codex routing

The installed Codex adapter routes by text rules. The separate Claude plugin
already has an optional SystemOne decider. The requested change adds Jev to the
Codex adapter's existing automatic routing workflow and enables it locally.

Jev chooses one of `bounded`, `routine`, or `sensitive` in one typed Choice.
Code maps that answer to the validated local model/effort policy. Explicit model
choices, inherited forks, and sensitive text rules retain precedence. Jev cannot
grant permission, alter the task, or return an arbitrary model. Low confidence,
bad responses, missing credentials, timeouts, and network failures retain the
existing route. Calls are bounded and are never retried in a hook.

The upstream configuration defaults to `off`; `shadow` records a suggestion and
`decide` applies a unique winning answer when confidence and probability both
reach 0.85. The local installation will use
`decide` with the existing private TypeSafe environment file. A configured key
environment variable takes precedence. Environment files are parsed as data,
never executed. Keys and task text are never written to diagnostics or receipts.
Only the proposed task brief is sent to TypeSafe's fixed HTTPS API, with no
redirects. Briefs over 4000 characters skip Jev instead of hiding their tail.
The request timeout is 1500 ms by default and capped below the 5-second hook.

Approaches considered: changing only instructions would leave routing lexical;
replacing the router with unconstrained model output would discard its contracts.
The selected bounded Choice preserves those contracts and adds semantic judgment.
This is an implementation choice under the user's instruction to make the change.

Done when: offline behavior and transport tests pass, a public synthetic brief
produces an observed Jev route and a successful worker dispatch, the local copy
matches the reviewed code, and existing draft PR #4 contains the change. Native
hook interception is a separate claim requiring a real native receipt.
