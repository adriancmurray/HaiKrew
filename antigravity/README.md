# HaiKrew for Antigravity

Your main model plans the work. Crew agents on set Gemini tiers write, research and check it.

| Agent | Model tier |
|---|---|
| `crew-coder` | `flash` |
| `crew-scout` | `flash_lite` |
| `crew-checker` | `flash` |
| `crew-reviewer` | `pro` |

To use another tier, edit the `model` line in `agents/*.md`. Antigravity accepts `inherit`, `flash_lite`, `flash` and `pro`.

## Install

From a clone of this repository:

```sh
agy plugin install ./antigravity
```

Start a new conversation and ask for the crew, for example "use the HaiKrew crew to implement this".

## What is not included

This folder has the crew agents and the overseer skill. The model gate, squeeze, read guards, ledger, pane and band are Claude Code mod features and are not ported.
