# Ideas

A list of proposed work. Agents add to it without asking; only you start an idea, and it becomes an ordinary task of the
[Tasks plugin](../tasks/README.md), which it needs.

- **An idea** has a title, the clones it is for (one, several or none) and a text: the prompt for an agent that knows
  nothing of the conversation it came from.
- **The page**: Ideas in the sidebar, or its tile on Home (owners only). Open ideas are grouped by clone, newest first;
  those over 60 days old, and the started, done and dropped ones, are folded away.
- **New idea** is a chat: say the idea in your own words, and an agent looks at the code, asks what it still needs to know
  and files it. What it filed shows over the message box. Close chat (or Discard, while nothing is filed) archives the chat's
  session, which is beside the tasks' sessions; one you leave open is under Open chats. Write it yourself has the form.
- **Start** shows the whole prompt first, with hidden characters as codes, and starts only what you saw: an idea that
  changed meanwhile is shown again. For an agent's idea the prompt says so, and asks the new agent to check that it still
  applies. The idea leaves the list once its task exists.
- **Claimed**: an agent you ask to work on an idea claims it for its session. The list and the idea say which session,
  with a way to open it and **Release**. No other session can claim it, and you can't start it until you release it. The
  claim ends when the idea is done, dropped or merged, and when its session is archived or removed. A claim needs no
  yes from you: it starts nothing, and you see it. Nothing but the tool's description keeps an agent from claiming an
  idea nobody asked it to.
- **Mark as done** is for what the code has already; **Drop** says no. Agents can't record a dropped title again, and can
  record a done one, in case the problem comes back. A dropped idea can be marked as done later, and you can restore
  either.
- **Suggestions**, from other plugins' server code (`contract.server.ts`), stand at the top of the page: an idea that looks
  done, one to trim to what is left, or several that are the same. Nothing changes until you accept one, and you can
  change its text first. **Keep as is** turns it down: the same isn't suggested again until the idea changes, or what the
  suggestion rests on does. A suggestion goes when one of its ideas changes. Ideas are only merged within the same
  repositories; the ones that go end as merged, and restoring one brings back its own text without undoing the combined
  one. A text that a model wrote says so to the agent that starts on it.
- **Questions**, also from Dreaming, are about ideas that are still rough. Answer any of them, in your own words or by an
  option. Your answers come back as a suggestion, with the idea's new text, or as one more round of questions. **Leave it
  rough** asks nothing more until the idea changes.
- **Agents** have seven tools: `natsume__ideas__ideas__list` (open and dropped titles, and who claimed them), `record`,
  `get` (one idea's text), `claim`, `release` (their own claim), `edit` and `drop`. A title that an open or dropped idea has is refused, and one session can have 15 open ideas.
  No tool starts one.
- **An agent's drop** always waits for you, also for an idea it recorded itself. You see whether they would be dropped or
  marked as done, why, and the title and prompt of each idea (at most 20 at once). All of them end, or none: if one
  changed, was started or ended while you were reading, the agent has to ask again.
- **An agent's edit** needs the idea's revision, so it can't overwrite a newer change, and only an open idea can be
  edited. A session changes the ideas it recorded without asking, until you edit one. Any other edit waits for you, and
  shows each changed part as it is and as it would be. Ideas changed before version 0.2.0 count as edited by you.

## Sync with another machine

Two Pis can share their ideas, each with a copy of its own, so that the page works while the other one is away. **Sync**
on the Ideas page sets it up:

1. On the Pi that the other can reach, **Make a token**. This one holds the reference copy.
2. On the other, **Connect** with that Pi's address (https) and the token. Only this one makes connections: as it starts,
   shortly after a change, when you open the page, and every minute.
3. On both, list the **owners that sync**, such as `github.com/name`. You see which ideas go before any does.

- **What goes**: an idea whose every repository belongs to a listed owner, by its clone's `origin` remote. Each Pi keeps
  to its own list, in what it sends and in what it takes. An idea for no repository stays, unless you tick **Sync this
  idea**. Suggestions, questions and open chats stay where they are.
- **What is not checked**: the text. An agent that quotes one owner's code in an idea for another's repository sends it
  there. The name of the session that recorded or claimed an idea goes along too.
- **Repositories** go by their project's name, never by a path. An idea whose repository isn't cloned here can be read
  and edited, and not started.
- **Both changed it**: changes to different parts are joined. When both changed the title, the text or the repositories,
  each machine keeps its own, and **Changed on both machines** asks you to choose, on either one. Started wins over
  ended, and ended over open; else the reference copy's state and claim stay.
- **Start and claim** ask the Pi with the reference copy first. Without an answer, Start offers **Start anyway**, and an
  agent is told that its claim isn't confirmed. Both machines may then work on one idea.
- **Moved to another owner**, an idea leaves the other machine, unless it was changed there since. An owner you take off
  the list takes nothing away: both keep what they have, and it stops syncing.
- **The token** lets the other Pi read and change the ideas that sync, and nothing else. It is shown once. This Pi keeps
  only its hash, and the other one keeps it encrypted with its vault's key. **New token** ends the old one.

Both Pis need the same version of this protocol: when they don't, the page says to update them.

## Limits

It is a check on what agents do through their tools, not a lock: an agent with a shell on the machine Pi runs on has
whatever that shell gives it.

The design comes from mosa, a tool for the same in Rex.
