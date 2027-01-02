# Selection

Select text in a conversation to get a small menu:

| | |
| --- | --- |
| **Reply with dictation** | Adds the text to your message as a quote and starts the microphone. Send sends both |
| **Quote in message** | Adds the text to your message as a quote |
| **Ask Alfred** | Opens his popup over the page, with the quote in his message box. Nothing is sent yet |
| **Discuss in new session** | Opens a new session in the same place, with the quote and a mention of this session. Nothing is sent yet |
| **Copy** | Copies as Markdown, and as formatted text for apps that take it |
| **Copy as plain text** | Only the words, with full file paths. Mouse only |
| **Copy link to message** | A link to the message where the selection starts |

With a mouse the menu is above the selection. On a phone it is below, because the phone's own menu is above. Escape or a click elsewhere
closes it. It works on messages from people and agents, also in subagents' conversations, but not on the agent's work steps.

## How it works

- Quotes and copies are made from the page, so bold, code, lists, tables and links are kept. File chips become full paths.
- Reply with dictation comes from [Dictation](../dictation) (`dictation.ts` is a copy of its contract). It is hidden if that plugin is
  off, you can't write there, or the browser has no microphone.
- Ask Alfred comes from [Assistants](../assistants) (`assistant.ts` is a copy of its contract). It is hidden if that plugin is off, and in
  his own conversation.
- Quote needs the right to write in the session. New session needs access to the place around it.
- An answer still being written has no link yet.
- Everything runs in the page. No model, nothing stored.

## Develop

From the repository's top: `npm install --ignore-scripts`, `npm run format`, `npm run check`, `npm test`.
`SELECTION_SHOTS=<folder>` keeps the browser test's screenshots.
