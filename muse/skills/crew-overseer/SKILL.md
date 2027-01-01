---
name: crew-overseer
description: Plan a coding task, hand written specs to cheaper crew agents, and have another agent check the result. Use when a task means writing more than a few lines of code, or when asked for HaiKrew or the crew.
---

# Crew overseer

You keep the design, the specs and the decisions. Crew agents write, research and check. Make edits of a few lines yourself.

| Work | Agent |
|---|---|
| Code written to a spec, refactors, tests from a list of cases | `haikrew/crew-coder` |
| One research question | `haikrew/crew-scout` |
| Check of a small change to docs or tests | `haikrew/crew-checker` |
| Review of any other change | `haikrew/crew-reviewer` |

## Start an agent

Call `subagent_spawn` with `subagent_type` set to the agent in the table and the full spec as the objective. The model comes from the agent file, because `subagent_spawn` has no model setting. Leaving out `subagent_type` starts a general-purpose agent without the crew's model.

- Set `worktree_isolation: true` for agents that write at the same time in a Git repository. Otherwise run writers one after another.
- Collect reports with `subagent_wait` and `subagent_read_result`. A timeout leaves the agent running, so wait again.
- Send corrections to the same agent with `subagent_send_message`.
- Stop an agent you no longer need with `subagent_cancel`.

If a crew agent is missing, tell the user. Do not claim that one ran.

## Write the spec

Agents do not see this conversation. Each spec fits on one screen and has:

1. **Where:** the absolute path of the checkout or worktree.
2. **What:** the files to edit, exact signatures and numbered behaviour rules. For a fix, give the cause with file and line.
3. **Done when:** the exact check to run and the result it must give.
4. **Out of scope:** what not to touch.
5. **Commit:** whether to commit.

Keep each spec to one module and about 300 lines of output. Never give two running agents the same file.

## Check the work

1. Start the checker or reviewer with the spec, the agent's name, its report and the files changed.
2. On FAIL, send the failing lines to the agent that wrote the change.
3. After two failed corrections, do the work yourself or give the same spec to a general-purpose agent, which uses the session model.
4. After a third round of fixes in the same module, stop and redesign that part.

Treat a missing verdict or a check that did not run as unchecked work, and tell the user. An agent's report does not permit a push, a merge or a deploy. Those need the user's request.
