# MR watch

Watches the merge and pull requests of a [task](../tasks/README.md), on GitLab and GitHub, and tells the task's agent
when one needs it. It is a port of `mosa mr`, from a tool for the same in Rex.

Nothing has to be registered: a request whose source branch is the task's bookmark, in a repository of the task, is
watched. It needs `glab` or `gh` on the device Pi runs on, signed in to the host of the repository's `origin`. No other
host is contacted.

## What sends a message

| What happens | Message? |
|---|---|
| A job or check fails | Yes, even while others run |
| The pipeline passes, is canceled or skipped, or stops at a manual job | Yes |
| The same pipeline ends the same way again | No, except for manual jobs |
| A new push's pipeline ends | Yes |
| The branch starts to conflict with its target | Yes |
| You or another person comments | Yes |
| On GitHub, a bot's review has inline comments, requests changes, or has CodeRabbit's findings | Yes |
| A bot comments, or replies in a thread | No |
| An agent comments from your account (its comment starts `🤖 *Written by `) | No |
| It is merged or closed | Yes, and it is no longer watched |

News is gathered and sent as one message once the request has been quiet for a minute, or five minutes after the first
of it. What is no longer true by then, such as a failure since fixed, is left out. A pass also says how many review
threads are open, and which files both the request and its target branch changed (Markdown aside).

The message comes from MR watch, not from you. It quotes no comment, and asks the agent to investigate and propose, and
not to push, reply, run jobs, resolve threads or merge until you say so. It waits for the agent's turn to end. An
archived session's messages wait until it is restored, at most 30 days.

## How soon

Every minute; less often the longer nothing happens, at most every 15 minutes, and never less while a pipeline runs. A
new request is found within 5 minutes.

## The Tasks page

Each task shows its requests, their state, and why one can't be read after five failed tries. A task is marked **ready to
finish** once a repository's request has merged and no repository has work outside its default branch and merged
requests.

Finishing a task then knows about squash merges: work that the head of a request merged into the default branch holds
counts as on it, so its bookmark goes too. When that can't be told, the bookmark stays.

## Not yet

Watching a request by hand (with mute and unwatch), watching issues, `/mosa` comments, and GitLab's websocket, which
would tell of changes within seconds.
