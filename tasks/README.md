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
- **Finish**: on the Tasks page, or when the agent asks (`natsume__tasks__tasks__finish`) and you allow it. It says first what isn't pushed. It then lets the agent end its answer, or stops it, removes the folder and archives the session.
  Commits you didn't push stay in your clone, with their bookmark. Files jj doesn't track are deleted, and so are
  ignored ones, which it doesn't list.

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
