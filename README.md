# pi-plugins

Plugins for [Pi Roam](https://github.com/earendil-works/pi).

- [`alerts/`](alerts/README.md): tells your phone when something waits for you, by Web Push.
- [`autocompact/`](autocompact/README.md): configure auto-compaction window, thresholds, and global or workspace defaults via `/autocompact`, settings, and an agent tool.
- [`autoresearch/`](autoresearch/README.md): the agent tries changes one after another, measures each, keeps what is better and undoes the rest.
- [`backgrounding/`](backgrounding/README.md): a shell command that takes long goes on in the background, and the agent is told when it ends.
- [`dictation/`](dictation/README.md): a microphone button in the composer, using Claude's speech to text.
- [`dreaming/`](dreaming/README.md): at night, reads the sessions you allow and proposes what is worth remembering to Memento.
- [`folder-tint/`](folder-tint/README.md): tints Pi in a colour of the folder a session works in; a task blends its repositories' colours.
- [`guardian/`](guardian/README.md): holds back risky tool calls: blocks them, asks you, or has models check them against what you asked for.
- [`ideas/`](ideas/README.md): a list of proposed work that agents add to and only you start, as tasks.
- [`ios-keyboard/`](ios-keyboard/README.md): keeps the page above the on-screen keyboard on iOS Safari (experimental).
- [`jj/`](jj/README.md): Jujutsu repositories in the Changes tab.
- [`mr-watch/`](mr-watch/README.md): tells a task's agent when its merge or pull requests need it, on GitLab and GitHub.
- [`one-line-composer/`](one-line-composer/README.md): a message box one line high, with + and Send at its edges.
- [`plan-review/`](plan-review/README.md): an agent hands you a plan; you comment on its parts and send one verdict back.
- [`pulls/`](pulls/README.md): read a pull request, merge request, or issue beside a session: comments, diff, checks, and logs.
- [`session-reader/`](session-reader/README.md): an agent reads another session's transcript, once you allow it.
- [`replies/`](replies/README.md): suggested replies and actions above the message box. By [Tung](https://github.com/dinhtungdu/pi-roam-plugins).
- [`tasks/`](tasks/README.md): one session across several repositories, reviewed together.
- [`titles/`](titles/README.md): a small model names a new session from its first message, or one you ask it to. It also says what each run of steps did, from [Tung](https://github.com/dinhtungdu/pi-roam-plugins).
- [`tailscale-sign-in/`](tailscale-sign-in/README.md): signs the owner in on chosen devices by their tailnet login, behind tsnsrv.
- [`studio/`](studio/README.md): simpler navigation, a calmer look, a Home that shows what needs you, and a creature for every session. By [Tung](https://github.com/dinhtungdu/pi-roam-plugins).
- [`selection/`](selection/README.md): select words in a chat to quote, discuss, or copy them. By [Tung](https://github.com/dinhtungdu/pi-roam-plugins).

## Install

In Pi Roam's Plugins page, **Add plugin** with `git:github.com/hawkrives/pi-plugins`, or from a terminal:

```sh
pi-roam plugin install git:github.com/hawkrives/pi-plugins
```

## Develop

```sh
nix develop            # Node, jj, and a Biome that runs on NixOS
npm install --ignore-scripts
npm run format
npm run check
npm test
```

The browser tests run only with `CHROMIUM_BIN` set to a Chromium.

Without Nix you need Node 26.15.1 or newer, and `jj` for the jj tests.

### Changesets

A change people will notice in a plugin comes with a [changeset](https://changesets.dev): a file such as
`.changeset/shorter-messages.md`, in place of an edit to its version or `CHANGELOG.md`.

```md
---
"natsume.mr-watch": minor
---

Messages are shorter.
```

The name is the one in the plugin's `plugin.json`; `minor` is for something new, `patch` for a fix. Merging the
"Version packages" pull request, which CI keeps up to date and which shows the new changelog entries, releases them:
each version gets a tag and a [GitHub release](https://github.com/hawkrives/pi-plugins/releases).
[`AGENTS.md`](AGENTS.md#changesets) has the rest.

### Previews

`npm run preview` starts a throwaway Pi with this checkout's plugins and some sample data, and prints a sign-in link.
Run it again after an edit, or for a new link. Each checkout gets its own, at most three at a time.
`npm run preview:list` lists them; `npm run preview:stop` stops this checkout's and deletes its data
(`-- <port>`: another's).

- It needs Linux with a systemd user session. With Tailscale, and your user as its operator, it opens from any device
  on your tailnet (ports 8851 to 8853); else on this machine only.
- It has its own home folder, and none of your accounts or models. The accounts and the model in the sample data are
  made up, so what needs a real one (an agent's answer, a push to a phone) shows an error.
- It stops after 12 hours and keeps its data; one whose checkout is gone is deleted the next time any of these run.
