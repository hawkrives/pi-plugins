# Dreaming

At night, reads what is new in your sessions and proposes what is worth remembering to
[Memento](https://github.com/rcarmo/memento), a memory your agents share. It can only propose: you approve or reject
each proposal in Memento's editor.

## Set up

Open **Dreaming** in the sidebar, or its tile on Home (owners only), and give it:

- **A model**, from your model providers.
- **The places to read.** A session is read when it is right in a ticked place; places inside it, and new places, need
  their own tick. None is ticked at first.
- **Memento**: its MCP address (ending in `/mcp`), and the path of a file on the server's machine holding the token of a
  principal that may read and propose. The token itself is never stored. The editor's address is for the links; left
  empty, it is the MCP address's host.

Then turn on **Dream every night**. Sessions are read from that moment: older history isn't, and neither are other
programs' sessions.

## What happens

1. While a session's worker runs, its new messages are copied into a queue on the server: what an owner typed, and the
   agents' written answers. Never tool results, thinking, attached mentions, other people's words, or inputs from
   agents, plugins and widgets. Secrets known by their form are hidden on the way in.
2. At the set time, once no session has worked for 10 minutes, the model picks out lasting facts. It has no tools and
   answers in a fixed form.
3. The plugin searches Memento, the model says which page to change or make, and code checks each proposal: an allowed
   path, a bounded size, no secret, a patch only of a page that was read which keeps most of its text, nothing proposed
   or rejected before. At most the limit (3) a night, and none is fine.
4. In the morning one request in the Inbox says how many proposals wait, with a link. While it is unanswered no other
   one is made.

A failed night is tried once more an hour later, and nights the machine slept through are made up once. Messages stay
queued until a night succeeds, for at most 30 days. Turning it off empties the queue.

**Run now** does a night at once. **Preview** shows the facts the model picked out and what a night would propose, without proposing, and keeps the queue.
Both call the model.

## What leaves this machine

To the model's provider: the queued messages, session names, the Memento pages found, and the titles of waiting and
rejected proposals. To Memento: searches, reads and proposals.

## Limits

- A secret is recognized only by its form. **A plain password written in a sentence is sent.**
- "Never propose what was rejected" is exact for the same text or fact; a rewording is left to the model's judgement.
- It tidies only pages that the day's facts led it to, not the whole memory.
- A model provider with its own configuration (a compatible endpoint, or one from `models.json`) must be usable by the
  agents of a session being read that isn't archived.

## Where the ideas come from

`rcarmo.dream` and `rcarmo.scheduler` of [pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins) (MIT), Memento's
own dream mode, and mosa's notes on memory, whose rules for secrets are ported here.
