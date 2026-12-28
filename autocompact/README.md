# Autocompact

Reverse-engineered `/autocompact` from Claude Code for Pi Roam: configure auto-compaction window, thresholds, and global or workspace defaults.

## What it provides

- **`/autocompact` slash command** in the composer (`/` completion + direct send):
  - `/autocompact` opens the configuration sheet for the current conversation.
  - `/autocompact 200k`, `/autocompact 1m`, `/autocompact 200000` caps the auto-compact window (minimum `100k`) by mapping it to Pi Durable's `reserveTokens`.
  - `/autocompact auto` resets to the model's full context window.
  - `/autocompact off` / `/autocompact on` toggles automatic compaction.
- **Command menu (`Autocompact…`)** to open the configuration sheet from anywhere in a session.
- **Global & workspace defaults** (`natsume.autocompact.defaults`): place-scoped defaults applied to new conversations whose compaction policy has not been overridden.
- **Agent tools** (`natsume__autocompact__get`, `natsume__autocompact__set`) so agents can inspect and adjust compaction settings for their conversation.
