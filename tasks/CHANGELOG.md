# Changelog

## 0.14.0

### Minor Changes

- 598ce45: A task can start from a pull or merge request, or from a branch, to carry it on or only to review it. Finishing never
  deletes such a branch. MR watch watches the request a task was started from.
- ab5a100: A task can start with no repository, for research and the like: from the Tasks page, and from an agent's proposal of a
  task or a worker.

## 0.13.0

### Minor Changes

- 979c137: A task with a user of its own can ask for an MCP server that Pi runs, such as a memory. You allow one server at a time,
  for that task alone.

## 0.12.2

### Patch Changes

- b5291cd: A coordinator can look at its workers again after you archive one's session by hand. It is told which worker's session is archived, so that it can ask you to finish that task on the Tasks page.

## [0.12.1]

- MR watch's **Finish task** button opens the finish sheet, which then waits for your press even when nothing would be
  lost.

## [0.12.0]

- Workers stand under their coordinator in the sidebar, behind a fold. The Tasks project now comes before your other
  projects there.

## [0.11.1]

- No change to what you see: the code that names a task is now shared with the Titles plugin.

## [0.11.0]

- A new task needs no name: write the prompt, and a small model of the chosen provider names the task from it.

## [0.10.0]

- A task can have a user of its own, on a Linux machine set up for it: its agent can't reach your files, logins, sudo or
  other sessions. Choose it when you start a task, or for all new ones in Settings.
- Such a task pushes, and opens pull requests, only through you: you see the commits and files first, each time.

## [0.9.0]

- Finish a task from its session's menu in the sidebar. A sheet over the session shows how it goes: it finishes at once
  when nothing would be lost, and otherwise says why not and lists what would be left or deleted, for you to decide.

## [0.8.0]

- A task's agent can propose workers, each a task of its own, which you allow as a set. The coordinator hears when
  one ends its turn, fails or needs you.
- A task an agent proposed had no model when no Session defaults named one: it takes that agent's now.

## [0.7.0]

- Before finishing, see what is deleted that exists nowhere else, ignored files such as `.env` among it. A yes covers
  exactly what was shown.
- A repository inside a checkout (a clone made there) is listed and counts as work left.
- An agent can ask to finish its task again on a Pi that had a version before this one: the request is at version 2.

## [0.6.1]

- An agent can propose a task again on a Pi that had a version before 0.6.0.
- Other plugins no longer add parts below the tasks: MR watch, which did, has its own page.

## [0.6.0]

- Choose the model and thinking level when you start a task. An agent that proposes one may name a model.

## [0.5.0]

- The Tasks page shows whether each task's agent is working, idle, failed or needs you, live, those that need you first.

## [0.4.0]

- Other plugins can add a part below the tasks on the Tasks page.

## [0.3.0]

- Other plugins can add a part to each task on the Tasks page, and say what has landed by a squash merge, which the
  finish report and finishing then count as on the default branch.
- The page follows the design rules in `AGENTS.md`: waits are shown, a settings draft survives someone else's save, and
  the focus stays in place.

## [0.2.0]

- An agent can ask to finish its own task.
- `create` takes a task with no repository, for other plugins.

## [0.1.0]

- Agents can propose a task, which a person allows.
- Start a task across several repositories, review it as one, add repositories, and finish it safely.
