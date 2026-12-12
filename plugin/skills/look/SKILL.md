---
name: look
description: Inspect a saved screenshot through a dedicated visual subagent, using local Apple image extraction first and keeping pixels and detailed evidence out of the main conversation. Use for screenshot questions and follow-up discussion about the same image.
---

# Look

The crewboss owns the user's question. One visual agent owns the screenshot and
its detailed evidence for the life of the discussion. Do not open the image,
run extraction, or read the worker's evidence in the main conversation. Passing a
file path does not require opening it. An image already attached to the main chat
cannot be removed by this skill; avoid loading it again.

## Resolve the request

Resolve the [CLI](runtime/scripts/look.mjs) relative to this skill's directory and
run it with Node 22.18+. Use absolute paths when passing it to a worker. For Claude Code, use `${CLAUDE_SKILL_DIR}/runtime/scripts/look.mjs`. For Codex, use the directory containing this SKILL.md.

Syntax: `look [:modelname] [--location DIR] [--lookback MINUTES] [--file PATH]
[--model NAME] [--config PATH] [--apple-intelligence auto|off] [-- QUESTION]`.
Translate the user's natural-language question into the argument after `--`.
Pass arguments as an array or correctly shell-quote each argument; never execute
raw user text. `:modelname` and `--model` are alternatives, not two separate picks.

The helper only selects a saved image and returns a compact dispatch descriptor.
It does not launch an agent or extract evidence. Runtime options override the
saved configuration. `look config` shows it; `look config --model NAME --location
DIR --lookback MINUTES` updates only the supplied settings. Defaults are model
`auto`, the macOS screenshot folder (otherwise `~/Desktop`), ten minutes, and
Apple Intelligence `auto`. See [configuration and limits](references/usage.md).

If no recent screenshot exists, report that fact. Do not widen the time window,
scan other folders, take a live capture, or choose an older image silently. An
explicit `--file` is the user's choice of an image and can be older.

## Start one visual agent

Check the runtime's actual delegation and model capabilities first. An explicit
or configured model must be supported; report an unavailable choice instead of
silently substituting. For `auto`, choose a suitable inexpensive model from the
runtime's advertised choices or the existing crew router. Never invent a model
name or claim a launch occurred from the CLI receipt alone.

- **Codex:** use `collaboration.spawn_agent` with `fork_turns: "none"`. If using HaiKrew routing, tag the first line `HAIKREW job=visual`. Supply an
  explicit supported model/effort when the runtime permits them. Keep the returned
  agent ID/task name. Send follow-ups with `send_message` while running or
  `followup_task` when idle, using that same agent.
- **Claude Code:** use the available Agent tool with an explicit supported model,
  a fresh context, and its supported resume mechanism for subsequent questions.
  Keep its returned resume ID. Respect HaiKrew's model gate and allow-Opus setting.
- If delegation is unavailable, report the limitation. Do not silently move the
  screenshot or full extraction into the crewboss context.

Give the worker only: the user's question, the selected image path/metadata,
resolved options, the absolute CLI path, and the absolute path to the
[observer instructions](references/observer.md). Ask it to read those instructions
and run extraction itself. Do not fork the full conversation, read the observer's
output files yourself, or forward private screenshots to a separate API service.

## Discuss, then finish

Have the worker return at most 120 words: its answer, the relevant visible
evidence, uncertainty, and any question for the crewboss. It retains extraction
details and any necessary image view in its own context. Do not request a full
transcript, OCR dump, image attachment, or base64 content in its report.

Answer a worker's clarification or ask a focused follow-up through the same
agent. A completed turn may leave that agent idle and resumable; it need not
re-extract or reread the image for each question. Preserve its ID while discussion
continues. Confirm with the user before switching to a different screenshot if
their reference is ambiguous.

When the question is resolved or the user stops, send a finish instruction and
release the worker using the runtime's supported lifecycle. Do not invent a
`close_agent` tool. An exited or evicted worker may need a fresh extraction; say
so instead of claiming its old context survived. This is an advisory workflow,
not an enforcement hook or a guarantee of context erasure.
