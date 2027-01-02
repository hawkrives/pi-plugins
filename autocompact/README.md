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

## The summaries

Every compaction (`/compact`, Pi's own at the threshold) is summarized in the nine sections of Claude Code's `/compact`.
How the model is asked depends on the provider's prompt cache:

- **While the conversation is in the cache**, the request repeats the conversation's last one and asks for the summary at
  its end. The provider reads the conversation from the cache, and the model sees all of it. This works with Anthropic,
  OpenAI, and Gemini models.
- **Otherwise** (the cache expired, the model changed, Pi restarted since the last answer, or that request failed), the
  conversation goes along as text, with tool results cut at 4,000 characters.

If both fail, Pi writes its own summary. What a summary costs counts in the conversation's usage.

Pi doesn't say when it refreshes a cache, so the plugin works out how long an entry lives from the model provider's
settings ("Cache retention" and "Keep cache warm"). If it is wrong, the request costs about what sending the conversation
again does.

Asking from the cache is from [pi-compaction](https://github.com/mitsuhiko/pi-compaction) by Armin Ronacher (MIT, see
`LICENSE`).
