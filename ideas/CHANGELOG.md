# Changelog

## 0.10.0

### Minor Changes

- c44da38: Share ideas with a second Pi. Under Sync on the Ideas page, connect the two and list the owners whose ideas go, such as
  `github.com/name`; everything else stays where it is. Each machine keeps a copy, so the page works offline. An idea that
  changed on both waits for you to choose, and starting one asks the other machine first.

## [0.9.0]

- A suggestion can say that an idea no longer applies, because main took away the files it is about. Accepting drops it.

## [0.8.0]

- An agent asked to work on an idea claims it (`claim`, `release`). The page and the agents' `list` and `get` say which
  session has it. One session holds an idea at a time, and you can't start it until you release it.

## [0.7.0]

- Questions about ideas that are still rough, which Dreaming asks. Answer what you like, and the next night suggests a
  text with your answers in it. Or leave the idea rough, and nothing more is asked until it changes.

## [0.6.1]

- Other plugins can ask how many suggestions wait.

## [0.6.0]

- Suggestions at the top of the page: an idea that looks done, one to trim to what is left, or several that are the same.
  You see what backs each, can change a text before you accept it, and can keep the ideas as they are. Nothing makes
  suggestions yet; Dreaming will.
- An idea can end as merged into another. The prompt of an idea that a model wrote anew says so.

## [0.5.0]

- New idea opens a chat: say the idea, answer the agent's questions, and it files the idea. Chats you leave open are
  listed on the page. The form is still there, as Write it yourself.

## [0.4.0]

- Mark an idea as done, also one you dropped because it was. Agents can't record a dropped title again, but they can
  record a done one, if the problem comes back.
- Agents that ask to take ideas off the list say whether they are done or to be dropped, and you see which.

## [0.3.0]

- Agents can ask to drop ideas (`drop`). A person sees why, and each idea's title and prompt, and nothing is dropped
  until they allow it. A dropped idea can be restored, as before.

## [0.2.0]

- Agents can read an idea (`get`) and edit it (`edit`). A session changes its own ideas at once until a person has
  edited them; for any other, a person sees the old and new text and decides. `list` and `record` now give each idea's id.
- Ideas changed before this version count as edited by a person.

## [0.1.1]

- The page follows the design rules in `AGENTS.md`: waits are shown, and a draft survives a window that changes its width
  or a closed sheet.

## [0.1.0]

- A list of ideas: agents record them without asking, and a person reads, starts, edits, drops and restores them.
