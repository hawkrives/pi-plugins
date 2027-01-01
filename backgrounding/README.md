# Backgrounding

A shell command that takes long goes on in the background, and the agent gets back to work. It follows
[Claude Code](https://code.claude.com/docs/en/tools-reference), with one addition: check-ins, so that a command that hangs
in the background is looked at too.

It covers every `bash` call, also from Code Mode scripts and subagents, while the plugin is on. A quick command answers
as before.

## When a command moves

| What happens | What becomes of the command |
|---|---|
| It still runs after 2 minutes, or after the agent's `timeout` (at most 10 minutes) | It goes on in the background |
| You send a message to the running turn | It goes on in the background, once it has run for 2 seconds, and the agent reads your message |
| The agent sets `run_in_background` | It starts there |
| You press Stop | It is killed. One already in the background runs on |
| The session, or the subagent that started it, is archived | It is killed |

- `timeout` no longer kills a command.
- In a script, a call whose command moves fails, so that the script doesn't go on as if it were done. With
  `run_in_background` it answers `background: { id, log }` and no `exitCode`.
- The same command isn't started again in the same folder while it runs in the background.

## What the agent hears

- **As it moves:** the output so far, the command's ID and its log file, and that it should ask itself whether the
  command should take this long.
- **At its end:** the exit code and the end of the output. This wakes an idle agent.
- **While it runs on:** a check-in after 10 minutes, then 20, then 40, then every hour. It says how long the command has
  run and when it last printed something.

Each message costs a model turn.

## The agents' tools

Under `natsume__backgrounding__tools__`, with a switch each in a place's Settings:

| Tool | What it does |
|---|---|
| `list` | The session's background commands |
| `wait` | Waits up to 10 minutes for one to end, for a script or a subagent that needs its result. No message follows then |
| `stop` | Stops one and all it started |
| `check_ins` | Turns check-ins off for one that is meant to run on, such as a server |

## How it works

The plugin passes Pi's own `bash` a script that starts the command in a session of its own, with its output in a file,
and prints that file as it grows. Each command has a folder in `$TMPDIR/pi-backgrounding-<user id>/` on its machine,
which only that user can read. It is removed once the next command starts, or a week later for one that moved. A stored
task in the session waits for the end on that machine, also after a restart of Pi.

## Limits

- Only `bash`. Another tool that hangs still holds the turn.
- A restart of Pi leaves commands running. One of its systemd service ends them, as systemd stops all that the service
  started, and so does a restart of the machine. The agent is told that the command ended without an exit code.
- A process that the command leaves behind (`server &`) isn't watched, and what it prints after the command's end isn't
  in the result.
- Without `bash`, or both `setsid` and Perl, and on Windows, commands run as without this plugin.
