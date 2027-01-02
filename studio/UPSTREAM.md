# Upstream

This folder is a copy of `packages/studio` in [dinhtungdu/pi-roam-plugins](https://github.com/dinhtungdu/pi-roam-plugins),
with our changes on top, copied and published with Tung's permission.

Commit copied from, or last merged: `cf72aec6037ef58738230a91f36887cd4fff2c70`

To take in upstream changes, apply the difference between that commit and upstream's `main` for `packages/studio` and
`test/apart.ts`, keep our changes, and update the commit above.

Left out, as they load or compare with plugins this repository does not have: every test in `test/` but `agenda`,
`apart`, `creature`, `names`, `quiet`, `settings-back`, and `thin`, with their helpers and `test/walk/`; and the check
in `test/apart.ts` that compares files between plugins. Home and the chat are left without tests.

Our versions come from changesets (`AGENTS.md`). After a merge, keep our version and our changelog entries, and add a
changeset for what came in.

Here `detail.ts` is in `shared/`, for `titles` too: merge upstream's changes to them there.
