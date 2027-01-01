# HaiKrew for Muse Code

Your main Muse model plans the work. Crew agents on set models write, research and check it.

| Agent | Model | Effort |
|---|---|---|
| `haikrew/crew-coder` | `muse-ember-1.1` | medium |
| `haikrew/crew-scout` | `muse-ember-1.1` | low |
| `haikrew/crew-checker` | `muse-ember-1.1` | medium |
| `haikrew/crew-reviewer` | `muse-spark-1.3` | high |

`muse-ember-1.1` has the lowest token price on [Meta's pricing page](https://dev.meta.ai/docs/pricing). To use other models, edit the `model` line in `agents/*.md`, then run `muse plugins update haikrew`. `muse exec --list-models` shows the models your account has.

## Install

From a clone of this repository:

```sh
muse plugins install ./muse
muse plugins approve haikrew
```

Muse keeps plugin agents off until you approve them. Read `muse/agents/` first. Start a new session and ask for the crew, for example "use the HaiKrew crew to implement this".

The plugin uses Muse's Claude-compatible format because native Muse plugins cannot include agents.

## What is not included

This folder has the crew agents and the overseer skill. The model gate, squeeze, read guards, ledger, pane and band are Claude Code mod features and are not ported.
