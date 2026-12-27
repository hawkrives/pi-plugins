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
- **Agents** have two tools, `natsume__ideas__ideas__list` (open and dropped titles) and
  `natsume__ideas__ideas__record`. A title that an open or dropped idea has is refused, and one session can have 15 open
  ideas. No tool starts, edits or drops one.

It is a check on what agents do through their tools, not a lock: an agent with a shell on the machine Pi runs on has
whatever that shell gives it.

The design comes from mosa, a tool for the same in Rex.
