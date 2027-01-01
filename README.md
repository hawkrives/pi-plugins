# pi-plugins

Plugins for [Pi Roam](https://github.com/earendil-works/pi).

- [`alerts/`](alerts/README.md): tells your phone when something waits for you, by Web Push.
- [`autocompact/`](autocompact/README.md): configure auto-compaction window, thresholds, and global or workspace defaults via `/autocompact`, settings, and an agent tool.
- [`dictation/`](dictation/README.md): a microphone button in the composer, using Claude's speech to text.
- [`dreaming/`](dreaming/README.md): at night, reads the sessions you allow and proposes what is worth remembering to Memento.
- [`ideas/`](ideas/README.md): a list of proposed work that agents add to and only you start, as tasks.
- [`ios-keyboard/`](ios-keyboard/README.md): keeps the page above the on-screen keyboard on iOS Safari (experimental).
- [`jj/`](jj/README.md): Jujutsu repositories in the Changes tab.
- [`mr-watch/`](mr-watch/README.md): tells a task's agent when its merge or pull requests need it, on GitLab and GitHub.
- [`one-line-composer/`](one-line-composer/README.md): a message box one line high, with + and Send at its edges.
- [`quota/`](quota/README.md): a page showing how much of a claude.ai and a GitHub Copilot subscription is used,
  and the OpenRouter credit left.
- [`sidebar-settings/`](sidebar-settings/README.md): plugins' settings in a group of their own at the sidebar's end.
- [`tasks/`](tasks/README.md): one session across several repositories, reviewed together.
- [`tailscale-sign-in/`](tailscale-sign-in/README.md): signs the owner in on chosen devices by their tailnet login, behind tsnsrv.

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

To run a Pi from a checkout, install its folder, then **Apply** on the Plugins page after each edit.
