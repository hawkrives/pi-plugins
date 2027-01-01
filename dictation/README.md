# Dictation

A microphone button in the composer, for owners. Press it, speak, press again: the words are written at the caret.

- **Sign-in**: the first press asks for a Claude subscription sign-in of its own, kept in Pi's Secrets.
- **Audio**: goes from the browser to your Pi, and from there to `api.anthropic.com`.
- **Undocumented**: the speech to text endpoint is the one Claude Code's `/voice` uses. It may change or stop working,
  and using it outside Anthropic's apps may not be allowed by their terms.
- **Browser**: the microphone needs HTTPS or `localhost`.
- **Language**: the browser's.

Sign out in the Dictation thing's settings.
