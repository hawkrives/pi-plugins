# Titles

A small model names your sessions.

- **A new chat.** Pi Roam names it by the first 100 characters of your first message. This plugin then replaces that
  with a title of a few words. A name you or an agent chose stays, as does one a session was made with.
- **On request.** **Rename automatically**, on a session's menu in the sidebar, reads the first message and the newest
  ones and renames the session, whatever it is called. It needs the right to rename the session.

The model is the newest Haiku of the provider your session's model comes from, else that provider's cheapest model.
What you and the agent wrote goes to no other provider.

## Limits

- A new session is named once. If the server restarts before the model answers, the session keeps Pi Roam's name.
- If you rename a session in the instant between the model's answer and the rename, the title replaces your name.
