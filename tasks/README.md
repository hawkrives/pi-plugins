# Tasks

One session that works across several repositories. Each task is a folder with a [jj](https://jj-vcs.dev) workspace of
each repository, so tasks never touch each other or your own clones. Needs `jj` 0.48 and the Jujutsu plugin (`jj/`), on
the device Pi runs on.

- **Start**: New task in the sidebar, or the Tasks tile on Home (owners only). Pick a name, a prompt, the
  model (your usual default is preselected) and the repositories. The session appears in a project named Tasks.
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

## Coordinators and workers

A task's agent can split its work: it proposes workers (`natsume__tasks__tasks__start_workers`), each a task of its own
with its name, repositories, prompt and maybe a model. You read every prompt and allow all of them or none (8 at most).
The Tasks page shows them under their coordinator. Subagents, which Pi has already, are for small parallel work inside
one task; workers are for work that needs its own checkouts or pull request, that you can watch and step into.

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

A worker's session looks for its own open requests every two seconds while it runs, since Pi tells no plugin of them.

## What it does to your clones

- A clone that only has git becomes a colocated jj repository the first time a task uses it.
- A partial clone is made whole, since jj can't download what it lacks.
- Each task adds a workspace and a bookmark. Finishing removes the workspace, and the bookmark once the default branch
  has all of its work. After a squash merge the bookmark can stay, unless [MR watch](../mr-watch/README.md) is on.

A repository needs a remote with a default branch.

## Settings

At the bottom of the Tasks page: where to look for repositories (`~`), the folder for tasks (`~/tasks`) and the
bookmarks' name (`task/{task}`).

The rules for workspaces and finishing come from mosa, a tool for the same in Rex.
