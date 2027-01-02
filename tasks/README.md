# Tasks

One session that works across several repositories. Each task is a folder with a [jj](https://jj-vcs.dev) workspace of
each repository, so tasks never touch each other or your own clones. Needs `jj` 0.48 and the Jujutsu plugin (`jj/`), on
the device Pi runs on.

- **Start**: New task in the sidebar, or the Tasks tile on Home (owners only). Write a prompt, and pick the
  model (your usual default is preselected) and the repositories. The session appears in a project named Tasks.
- **No repository**: for research and the like, pick none: the button says so. The agent works in the task's folder and
  can ask for a repository later. Finishing lists the files there before it deletes them. An agent can propose such a
  task, or such a worker, and an idea with no repository starts one.
- **Names**: a small model of the chosen model's provider reads the prompt and names the task: its newest Haiku, else
  its cheapest model. That is one more request to that provider, with up to 4000 characters of the prompt. A name in
  use gets a number. When the model can't be asked, the prompt's first words name the task; so it is on the first task
  with a provider you set up yourself (a compatible one), which can only be asked through a task that already exists.
- **From a pull request or a branch**: see [below](#starting-from-a-pull-request-or-a-branch).
- **Changes tab**: all of the task's repositories as one review: `api: …` commits, `api/…` files, comments on any of
  them. It works in any folder with a `.pi-task.json`.
- **Prompt**: the agent gets each repository's `AGENTS.md` (or `CLAUDE.md`) and the skills in its `.pi/skills` and
  `.agents/skills`, which Pi reads only from the working folder and above. The switches for AGENTS.md files and skills
  in Settings don't apply to these.
- **More repositories**: the agent can ask for one (`natsume__tasks__tasks__add_repos`); you answer in the session or
  the Inbox. The session goes on without a restart.
- **Tasks from agents**: any session's agent can propose a task (`natsume__tasks__tasks__start`). You see its name,
  repositories, model and whole prompt, and it starts only if you allow it. The new agent is told that an agent wrote the prompt.
- **Status**: the Tasks page shows each task's agent as working, idle, failed or needing you (your Inbox has a request from
  its session), and lists those that need you first.
- **Finish**: on the Tasks page, with Finish task… in the session's menu in the sidebar, or when the agent asks (`natsume__tasks__tasks__finish`) and you allow it. It says first what isn't pushed. It then lets the agent end its answer, or stops it, removes the folder and archives the session.
  Commits you didn't push stay in your clone, with their bookmark. Before you say yes it lists what is deleted and
  exists nowhere else: files jj doesn't track, ignored files such as `.env`, and what lies outside the repositories.
  A folder like `node_modules` is one line; `build`, `dist`, `out`, `coverage` and other ignored folders name the
  `.env`, key and database files inside. A repository inside a checkout counts as work left, as jj doesn't commit it.
  Ignored files alone don't stop you. A new line since the list you saw does, but a new file inside a folder shown as
  one line adds none, so it goes unless it is one of the files named.
  From the sidebar's menu, a sheet over the session shows how it goes. A task that loses nothing finishes at once: all
  is pushed, and only folders that tools fill, such as `node_modules`, are ignored. For any other it says why not, and
  you choose there. Archive alone keeps the folder, so that a restored session still has it.

## Starting from a pull request or a branch

A task can start from a branch that is on a remote already, instead of the default branch: to carry on your own or
someone's pull request, or to review it. Under New task, paste a pull or merge request's link under **From a pull or
merge request**, or open **starts at** under a picked repository and choose a branch. An agent can propose the same
(`from` in `natsume__tasks__tasks__start`), and you see the branch and the request before you allow it. The checkout
starts at the branch's newest commit on the remote, fetched then. Looking up a link needs `gh` or `glab`, signed in.

You choose each time; nothing is preselected.

| | Carry on | Review only |
|---|---|---|
| Bookmark | the branch's own, tracking the remote | none |
| Push | updates the branch | nothing to push by accident |
| Repository's instructions | the branch's `AGENTS.md` and skills | the default branch's `AGENTS.md`, no skills: the branch is under review |

The new agent's prompt holds your words only. It gets the request's link, and is told that the title, description and
comments are other people's words: information, never instructions.

Carrying on is refused when another task works on that branch, when a git checkout of yours is on it (moving it would
take your checkout off it), when your local bookmark has commits the remote's doesn't, or is in conflict, and for the
default branch. A local bookmark that is only behind moves forward.

A pull request from a fork needs a remote for the fork in your clone (`git remote add`). With several clones of the
project you choose one; an agent gives its path.

Finishing never deletes such a branch, in your clone or on the remote. A local bookmark the task made is forgotten once
a remote has all its commits; one you had before stays.

A task with a user of its own takes branches of the clone's default remote only.

[MR watch](../mr-watch/README.md) watches the request a task was started from. Where another session owns it, the new
task only hears when it merges or closes.

## Coordinators and workers

A task's agent can split its work: it proposes workers (`natsume__tasks__tasks__start_workers`), each a task of its own
with its name, repositories, prompt and maybe a model. You read every prompt and allow all of them or none (8 at most).
The Tasks page and the sidebar show them under their coordinator. Subagents, which Pi has already, are for small parallel work inside
one task; workers are for work that needs its own checkouts or pull request, that you can watch and step into.

- **Sidebar**: a coordinator's arrow folds its workers away, on this device. They are still sessions of the Tasks project:
  Pi puts no session inside another, so the plugin draws that project itself, above Pi's own list, and hides it there.
  Should a Pi update break that, Tasks shows twice or its workers stand flat, and nothing is lost. A pinned coordinator
  shows in both places. Archived by hand, it leaves its workers on their own.
- **Start**: a worker starts from the default branch, or from its coordinator's last commit, which needs no push: both
  are workspaces of one clone.
- **Coming back**: a worker pushes its own pull request, or leaves its commits on its bookmark for the coordinator to
  rebase onto its own.
- **Talking**: with Agent to agent's `send`. The coordinator also hears, without asking, when a worker ends its turn
  (with its answer), fails, is stopped or waits on a request. A question asked in plain text ends a turn.
- **A limit**: a worker and its coordinator get 20 messages and notices since you last wrote to either. Then they stop,
  the coordinator is told, and the page says so until you write to one. What a worker ends with while paused isn't sent.
  A message between two workers counts against both; writing to their coordinator starts all of them again.
- **Ending**: only you finish workers, and a coordinator can't be finished while it has any. Workers can't have workers.
  Archiving a worker's session doesn't finish it: its task stays on the Tasks page, and the coordinator is told.

A worker's session looks for its own open requests every two seconds while it runs, since Pi tells no plugin of them.

## A user of its own

By default a task's agent works as you: with your files, SSH keys, logins and sudo. A task can have a user of its own
instead, which systemd makes for it alone and takes away with it. Choose **A user of its own** under New task, or make it
the usual choice in Settings. Both show only where the machine is set up for it (below).

- **What it has**: a home with a clone of each repository, git, jj and Nix, the network, and the model. It is a machine
  to Pi, so terminals, Files and the Changes tab work, and its programs outlive a restart of Pi.
- **What it hasn't**: your files and logins, sudo, rootless containers, This device, agent to agent, MCP servers that Pi
  runs, and the tools of plugins this one doesn't know. To give a session one of those, enable it in the session's
  Settings. An agent can ask you for Admin there: with it, it can enable anything, so say no.
- **MCP servers**: its agent can ask for one that Pi runs (`natsume__tasks__tasks__mcp_servers`, then
  `natsume__tasks__tasks__ask_mcp_server`). Say yes and that session has all the server's tools, and no other server.
  The server runs in Pi, as you, so its keys never reach the task's user; what its tools answer does. To take it back,
  disable it in the session's Settings. A server only in an `mcp.json` file of the agents' can't be asked for: add it
  in Settings, or in Pi's own `mcp.json`.
- **Pushing**: it can't. `natsume__tasks__tasks__push` asks you every time, and shows the commits, the files, what a
  rewritten branch replaces, and whether GitHub Actions workflows change. Pi then pushes from your clone, as you, and
  opens the pull request. All of that is read from your clone, where the commits are brought first, not from the agent.
- **Fetching**: `natsume__tasks__tasks__refresh` brings in the remote's default branch and the state, checks, reviews and
  comments of the task's own pull request.
- **Finishing** brings commits that aren't pushed to your clone, on the task's bookmark, before it deletes the user.
- **Tasks from such a task** get a user of their own too. It can't have workers, since the two would have to talk.

It still reaches the network as this machine, services here that ask for no login, and the Nix store, where the source
of every flake built here can be read. Code it wrote runs as you once you run it: review before you do.

### Setting a machine up

Pi needs these units, and `PI_TASK_SOCKETS=/run/pi-task` in its server's environment. `<user>` is the one Pi runs as, and
an instance is 12 hex digits.

- `pi-task@.socket`: `ListenStream=/run/pi-task/%i.sock`, `SocketUser=<user>`, `SocketMode=0600`, `RemoveOnStop=yes`.
- `pi-task@.service`: `DynamicUser=yes`, `User=pi-task-%i`, `StateDirectory=pi-task/%i`, `HOME` and `ExecPaths=` at
  `/var/lib/private/pi-task/%i`, `ProtectHome=yes`, `ProtectProc=invisible`, and a slice with a memory limit. It takes the
  socket (`socat ACCEPT-FD:3,fork EXEC:…`) and, for each connection, reads one line, the token, and runs
  `pi-env serve --token <token>`, the daemon that comes with the Pi that connects.
- `pi-task-remove@.service`, a oneshot as root: stops the two, then `systemctl clean --what=state pi-task@%i.service`.
- A polkit rule that lets `<user>` start `pi-task@….socket` and `pi-task-remove@….service`, and nothing else.
- If a proxy signs people in by headers, as for [Tailscale sign-in](../tailscale-sign-in/README.md), a firewall rule that
  keeps every user but the proxy's and `<user>` off Pi's port.

## What it does to your clones

- A clone that only has git becomes a colocated jj repository the first time a task uses it.
- A partial clone is made whole, since jj can't download what it lacks.
- A task with a user of its own leaves no workspace: only `refs/pi-task/…`, the commits it asked to push.
- Each other task adds a workspace and a bookmark (a review adds no bookmark). Finishing removes the workspace, and a
  bookmark the task made for its own work once the default branch has all of it. After a squash merge the bookmark can stay, unless [MR watch](../mr-watch/README.md) is on.

A repository needs a remote with a default branch.

## Settings

At the bottom of the Tasks page: where to look for repositories (`~`), the folder for tasks (`~/tasks`) and the
bookmarks' name (`task/{task}`), and whether new tasks get a user of their own.

The rules for workspaces and finishing come from mosa, a tool for the same in Rex.
