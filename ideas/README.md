# Ideas

A list of proposed work. Agents add to it without asking; only you start an idea, and it becomes an ordinary task of the
[Tasks plugin](../tasks/README.md), which it needs.

- **An idea** has a title, the clones it is for (one, several or none) and a text: the prompt for an agent that knows
  nothing of the conversation it came from.
- **The page**: Ideas in the sidebar, or its tile on Home (owners only). Open ideas are grouped by clone, newest first;
  those over 60 days old, and the started and dropped ones, are folded away.
- **Start** shows the whole prompt first, with hidden characters as codes, and starts only what you saw: an idea that
  changed meanwhile is shown again. For an agent's idea the prompt says so, and asks the new agent to check that it still
  applies. The idea leaves the list once its task exists.
- **Agents** have four tools: `natsume__ideas__ideas__list` (open and dropped titles), `record`, `get` (one idea's
  text) and `edit`. A title that an open or dropped idea has is refused, and one session can have 15 open ideas. No tool
  starts or drops one.
- **An agent's edit** needs the idea's revision, so it can't overwrite a newer change, and only an open idea can be
  edited. A session changes the ideas it recorded without asking, until you edit one. Any other edit waits for you, and
  shows each changed part as it is and as it would be. Ideas changed before version 0.2.0 count as edited by you.

It is a check on what agents do through their tools, not a lock: an agent with a shell on the machine Pi runs on has
whatever that shell gives it.

The design comes from mosa, a tool for the same in Rex.
