# Changelog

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
