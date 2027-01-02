# Titles

A small model names your sessions, and says what each run of the agent's steps did.

- **A new chat.** Pi Roam names it by the first 100 characters of your first message. This plugin then replaces that
  with a title of a few words. A name you or an agent chose stays, as does one a session was made with.
- **On request.** **Rename automatically**, on a session's menu in the sidebar, reads the first message and the newest
  ones and renames the session, whatever it is called. It needs the right to rename the session.

The model is the newest Haiku of the provider your session's model comes from, else that provider's cheapest model.
What you and the agent wrote goes to no other provider.

## Runs of steps

"Guard test fails 1 in 10" in place of "Ran 3 commands · 5 steps". What failed is still said, and a press opens the
steps as before.

- A line is written once the run is over and you see it, then kept. Chats you don't open cost nothing.
- Up to ten runs share one request. The model reads their thoughts, commands, and the ends of the results.
- The model is the cheapest priced one of the session's provider that costs less than the session's own, else the
  session's own.
- Without a line (no model, a failed request) the row keeps Pi's words.
- At Pi's Detail level "Answers only", a turn's work is one line. At 3 and 4, thoughts are rows of their own and keep
  "Thought".

The code comes from `packages/titles` in [dinhtungdu/pi-roam-plugins](https://github.com/dinhtungdu/pi-roam-plugins) at
`2933c9e`, copied with Tung's permission: `runs.ts`, `doings.ts`, `doings.tsx`, `doings.module.css`, and their tests.

## Limits

- A new session is named once. If the server restarts before the model answers, the session keeps Pi Roam's name.
- If you rename a session in the instant between the model's answer and the rename, the title replaces your name.
