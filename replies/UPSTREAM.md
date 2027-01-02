# Upstream

This folder is a copy of `packages/replies` in [dinhtungdu/pi-roam-plugins](https://github.com/dinhtungdu/pi-roam-plugins),
copied and published with Tung's permission.

Commit copied from, or last merged: `f924a03`

Left out, as they load plugins this repository does not have: `test/actions.test.ts`, `test/apart.test.ts`,
`test/archive.test.ts`, `test/icons.test.ts`, and `test/switch.test.ts`.
So is one test in `test/browser.test.ts`, "shows the next steps a drawn answer brings", which loads `visuals`.

Our versions come from changesets (`AGENTS.md`). After a merge, keep our version and our changelog entries, and add a
changeset for what came in.

Here `cheap.ts` and `turns.ts` are in `shared/`, for `titles` too: merge upstream's changes to them there.
