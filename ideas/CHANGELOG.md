# Changelog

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
