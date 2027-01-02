# Changelog

## 0.11.0

### Minor Changes

- 598ce45: A task can start from a pull or merge request, or from a branch, to carry it on or only to review it. Finishing never
  deletes such a branch. MR watch watches the request a task was started from.

## 0.10.0

### Minor Changes

- d3c3fe0: With Pull requests on, a request or issue in MR watch's view beside a session opens there too, in place of its page on
  the forge.

## [0.9.0]

- With Replies on, a task's session gets buttons above the message box: **Open PR** or **Open MR** while work has no
  request, **View #12** or **View !12** while one is open, and **Finish task** once everything has merged. Archive stays
  off the row while work or a request is left.

## [0.8.0]

- Messages are short: a line for each request or issue, and what there is to list under it. The rules for them are in the
  system prompt instead of in every message.
- A session gets one message for all its requests, once its agent has stopped working, of how things stand then. News
  that has been overtaken is left out.

## [0.7.1]

- A task with a user of its own (Tasks 0.10.0) is watched like any other, but never marked ready to finish: its checkouts
  are out of reach.

## [0.7.0]

- A view beside a session, in its "+" menu: what the session watches and how it stands, where you can mute one or stop
  its watch.

## [0.6.0]

- A page of its own, from Home or the sidebar: every watched request with the sessions that hear of it, where you can
  mute one or stop its watch. The `/mosa` settings, and the requests of sessions with no task, moved there from the
  Tasks page.

## [0.5.1]

- Starts again on a Pi that had 0.1.1: what it stored is taken over.

## [0.5.0]

- Hears of a GitLab MR's changes within seconds, over GitLab's websocket.

## [0.4.0]

- Takes your `/mosa` comments as instructions, once you turn that on, and shows with 👀 where they reach an agent.

## [0.3.0]

- Watches GitHub issues: comments, linked PRs and closing.

## [0.2.0]

- Agents can watch, unwatch, mute, list and show any merge or pull request. Each has one owner, another session can take
  it over, and a session can wait just for it to end.
- The Tasks page lists the requests that sessions with no task watch.

## [0.1.1]

- A failure to load or read merge requests shows as one, and a wait says so.

## [0.1.0]

- Watches a task's merge and pull requests on GitLab and GitHub, tells its agent when one needs it, and marks a task
  ready to finish once its work has merged.
