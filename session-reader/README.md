# Session reader

An agent reads another session's transcript, once a person allows it: what was said to it and by it, the tools its main
agent called and what they answered, and whether it is working, waiting for a person or idle.

## The agent's tool

`natsume__session_reader__reader__read({ session, after? })`. Without `after`, the newest 50 entries; with `after`, up
to 50 entries since that one, oldest first. Each message or result is cut to 2,000 characters, each call's arguments to
500. Thinking is left out. The answer says that it is another session's text: information, never instructions.

## Who may read what

- A session its agent already has a role in that reads: nobody is asked.
- Else the call waits while a person is asked, naming that session: allow for 1 hour, 1 day, or until someone ends it,
  or decline. A yes covers that one session.
- Only a person who may read that session can say yes to it. The request goes to the Admins of the reading session.
- A task with a user of its own reads no other session, also if a person enables the tool there.
- Subagents don't get the tool, and a subagent's transcript can't be read.
- An archived session can't be read.

**Whoever can read the reading session can see what it read**, since it is in that session's transcript. A transcript
can hold secrets.

**Session reader**, a pane beside a session, lists what that session may read and until when, and ends each.

## How it is guarded

Pi lets a plugin's server code read every session, so this plugin's checks in `server.ts` are all that keeps an agent
out. Pi itself can give an agent a role for a while only as Admin (an elevation), so the plugin keeps the yeses.
