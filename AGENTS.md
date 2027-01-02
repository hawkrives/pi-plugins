# Working on these plugins

- One folder per plugin, listed in `chord.plugins` of `package.json` (its `contract.ts` in `exports`) and in
  `README.md`. Each has its own `README.md` and `CHANGELOG.md`.
- A change people will notice in a plugin comes with a changeset: see "Changesets". Never edit a version or a
  `CHANGELOG.md` for it.
- The repository is public: no secrets or private details. Version control is `jj`.
- Check before you open a pull request: see "Checks".
- Code two plugins need lives in `shared/`. A plugin imports another's `contract*.ts` only.

## Checks

Before you open a pull request, in `nix develop`:

```sh
npm run format
npm run check
npm run upgrade-check                      # your working copy on the data of main
actionlint && zizmor .                     # after a change under .github/
```

Leave the tests to CI: push, and let it run them. Parallel runs overload the machine the agents share. Run one here only
to track down a failure: that file alone, with `node --test`, its flags from `package.json`, and `CHROMIUM_BIN=<a Chromium>`
for the page tests.

`.github/workflows/ci.yml` runs all of it on every pull request and push to main. In a workflow: `permissions: {}` at
the top and per job only what it needs, no secrets, no `pull_request_target`, `persist-credentials: false`, actions
pinned by full commit with the version in a comment, a timeout per job, and no untrusted text inside a `run`.

CI also sends every test's outcome to [flakiness.io](https://flakiness.io), to tell a flaky test from one a change broke.
`scripts/flakiness-report.ts` writes them, and the repository's variable `FLAKINESS_PROJECT` names the project there;
without it nothing is sent. Each run keeps its reports as artifacts for a week either way.

**The upgrade check** starts main's plugins on a test server, lets each `<plugin>/test/seed.ts` write, then starts
yours on the same data and lets the seeds read and write again. It fails when something declared with `thingValue`,
`table` or `document` was never written: so a plugin that stores something needs a seed, and a new stored thing needs
a line in it.

- `write` runs from main's copy of the seed and `check` from yours, so `check` reads what main's `write` left. A
  plugin main has no seed for uses yours for both.
- `scripts/upgrade/world.ts` is what a seed gets. Add to it; a change to what is there breaks main's seeds.
- It goes one step, from main (`-- --base <commit>` for another), and sees only the data the seeds write. A stored
  schema of `unknown()` hides changes inside it. A changed stored shape still needs its version, its migration and a
  test ([versions and migrations](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/data.md)).

## Changesets

[Changesets](https://changesets.dev) keeps the versions, so that two branches can't take the same one. A branch adds a
file in `.changeset/`, with any name that ends in `.md`:

```md
---
"natsume.mr-watch": minor
---

Messages are shorter.
```

- A name is the `name` in the plugin's `plugin.json`; one file may list several. The text becomes the `CHANGELOG.md`
  entry: say what changes for the person who uses the plugin.
- `minor` for something new, `patch` for a fix. While a plugin is below 1.0.0, never `major`: it would make it 1.0.0.
- None for a change nobody using a plugin would notice: tests, the build, these instructions.
- A new plugin starts at the version its `plugin.json` is given, with its first `CHANGELOG.md`, which starts with
  `# Changelog`.
- Write the file by hand: `npx changeset add` finds no packages here.

On each push to main, `.github/workflows/version.yml` runs `npm run version` (`scripts/version.ts`) and keeps a pull
request, "Version packages", with the new versions and changelog entries. Merging it releases them: the
same workflow (`scripts/release.ts`) makes a GitHub release and a tag, such as `natsume.mr-watch@0.9.0`, for each version
on main that has no release. The changelog entry is its text, so a version without one fails a test.

## Showing it to someone

`npm run preview` starts a Pi for your checkout alone, beside the previews of other tasks; give the person the link it
prints. Run it again after each edit, and for a new link (one works once, for 10 minutes). Run
`npm run preview:stop` when they are done. See "Previews" in `README.md` for what it can't show.

**Never put a branch on the Pi people use**: `~/pi-plugins` stays on main, and is applied after a merge. Work in a
`jj` workspace of your own. When something can only be tried there (a real account, a push to a phone), ask first.
When every preview is taken, ask the person which to stop: don't stop another task's.

## Pages

These follow [Designing Pi Roam plugins](https://rcarmo.github.io/pi-roam-plugins/design/) by Rui Carmo. Its parts on
his catalogue's website (its palette, fonts, social cards) don't apply here.

**Controls.** Use Pi Roam's and Elanor's before you write one, and `shared/page.tsx` for what our pages have in common.

| For | Use |
|---|---|
| Space between things | `Stack` with a named `gap` |
| A screen's name and its own buttons | `TitleRow`, left out where the tab or title bar names it already |
| Settings and lists of rows | `RowList` with `CheckRow`, `PickRow`, `ValueRow`; `RowNote` for guidance |
| Filtering a list | `SearchField` with a `clearLabel`, `autoFocus={false}` unless it is why the pane opened |
| A labelled field | `Field.Root` and `Field.Label`; a group of controls: `Fieldset.Root` and `Fieldset.Legend` |
| An action | `Button`, one `primary` per view; `IconButton` with a translated `aria-label` |
| Something that can't be undone | `ConfirmPopover` or `ConfirmSheet`, or a review of exactly what is lost; `semantic="negative"` |

**States.** Never leave a blank: tell a wait (`LoadingStatus`, or `pending` on the button pressed), an empty list, a
failure (`ErrorLine`) and something that isn't the reader's (`NotAvailable`) apart. `NotReady` does it for a page's holds.

**Drafts.** Keep what a person typed when someone else saves first: say so, and let them decide. Show exactly what an
action sends or deletes before it does.

**Keyboard.** When an action removes what had the focus, move it to the next row or a heading. Escape closes a popup and
goes back to what opened it. Everything an icon says also has words.

**Look.** Semantic tokens only (`var(--semantic-color-text-secondary)`, `var(--semantic-dimension-space-gap-small)`): no
colours, sizes or fonts of our own. Text a person may copy has the style
`SELECTABLE` (`READING` and `Secondary` have it); `data-selectable` only marks what Select all takes.

**Icons.** A distinct token in `plugin.json`, and an `icon.tsx` on `shared/icon.tsx` for the page.

**Before it is done**, look at each page narrow and wide, in light and in dark.
