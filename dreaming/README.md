# Dreaming

At night, reads what is new in your sessions and proposes what is worth remembering to
[Memento](https://github.com/rcarmo/memento), a memory your agents share. It can only propose: you approve or reject
each proposal in Memento's editor.

## Set up

Open **Dreaming** in the sidebar, or its tile on Home (owners only). It has a tab for each dream, **Memory** and
**Ideas**, with its runs and previews, and one for **Settings**. Give it there:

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

## The ideas

With the [Ideas plugin](../ideas/README.md), a second job reviews your open ideas. It has its own switch, repositories
to tick (none at first), preview, schedule and retry, at the same time of night. It needs neither new messages nor
Memento.

1. The model sees the open ideas, those started in the last 60 days, and of the ticked repositories the names of files
   and the commits since the oldest idea. It names ideas that may be done, with files and commits to look at, and groups
   that may be the same. Code adds ideas that name a file which main changed or took away since, and keeps two of the five places for them.
2. For at most 5 ideas a night, it gets the files the idea names and those, as they are on main, can ask for others once, and says what is
   done. **Every part it calls done needs a line copied from a file, and code checks that the line is there.** A commit's
   title never counts. An idea **no longer applies** when it is about files that main took away: code checks that they
   were there and are gone.
3. For at most 3 groups it says whether they are the same work, and writes one text for all.
4. At most 5 suggestions go to the Ideas page, where you accept or decline them. The morning's request in the Inbox
   counts them too.

An idea is looked at again once it or main changes, and compared with the code again once it or a file named for it
changes. Main is read as the clone last fetched it, and nothing in the clone changes. Only clones that are jj
repositories can be read, which a clone becomes with its first task; any other is named in that review. Try **Preview** before you turn it on: a wrong "done" would hide an idea that isn't.

### Rough ideas

**Ask about rough ideas** has its own switch and reads the same ideas, right after the review. An idea is rough when an
agent couldn't start on it without asking you what you meant; one that is open-ended on purpose is left alone.

- It asks about at most one new idea a night, with up to three questions, and only while fewer than three wait. An idea
  rests for three days first, and one with a suggestion waiting isn't asked about.
- Answer on the Ideas page. The next night suggests a text with your answers, or asks one more round, then stops.
- It only clarifies: the prompt forbids ideas of its own, options are yours to choose, and what an agent can look up is
  written down as "Find out first". You see every new text beside the old one before it counts.

## What leaves this machine

To the model's provider: the queued messages, session names, the Memento pages found, and the titles of waiting and
rejected proposals. For the review of the ideas: the ideas of ticked repositories, and of those the names of files, commit
messages, and the files and changes the model asks to see. For questions
about rough ideas: the ideas and your answers. To Memento: searches, reads and proposals.

## Limits

- A secret is recognized only by its form. **A plain password written in a sentence is sent.**
- "Never propose what was rejected" is exact for the same text or fact; a rewording is left to the model's judgement.
- It tidies only pages that the day's facts led it to, not the whole memory.
- A model provider with its own configuration (a compatible endpoint, or one from `models.json`) must be usable by the
  agents of a session being read that isn't archived; for the ideas, of an open session that an
  idea came from or became, or of a task.

## Where the ideas come from

`rcarmo.dream` and `rcarmo.scheduler` of [pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins) (MIT), Memento's
own dream mode, and mosa's notes on memory, whose rules for secrets are ported here.
