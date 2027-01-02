# Changelog

## 0.7.0

### Minor Changes

- 78ae884: The page has three tabs: Memory, Ideas, and Settings. Runs, previews, and past nights are under the dream they belong to,
  and the address keeps the open tab. In Settings, the list of places scrolls by itself, and the Memento fields and what
  leaves this machine are folded away once Dreaming is set up.

### Patch Changes

- 47a7988: A file or message with a very long run of characters, such as an image written as text, no longer holds the server up
  while secrets are looked for in it.
- 55d8e89: The review reads the files an idea names before any others. When it asks for more files, it keeps those in view and knows
  what else it has read, so it no longer says that it wasn't shown a file it saw. An idea it rewrites no longer keeps
  statements that stopped being true.

## [0.6.0]

- The review suggests dropping an idea that is about files main no longer has. Code checks that they were there and are
  gone.
- Two of the five checks are kept for ideas whose named files main changed or took away. Before, the model's own picks
  could fill every place.
- It costs less: a second look sends only the files asked for, a change is named rather than sent whole, and an idea
  checked before is checked again only once it or a file named for it changes.

## [0.5.1]

- A suggestion is no longer lost because the model's title is too long: the idea keeps its own.
- The review can ask for more files once before it decides, and says "check whether" of what it didn't see rather than
  call it missing.
- It always checks an idea that names a file which main changed since.
- Text on the page can be selected, and a preview shows at once what the checks left out.

## [0.5.0]

- Asks about ideas that are still rough, at most one new one a night, and works your answers into their text for you to
  accept. It adds nothing of its own. Off until you turn it on.

## [0.4.0]

- The morning's line in the Inbox also says how many suggestions about your ideas wait, with a button to them.

## [0.3.0]

- Reviews the ideas of the Ideas plugin at night: which are done, partly done or the same, each claim backed by a line
  that is on main. It only suggests, on the Ideas page. Off until you turn it on and tick repositories.

## [0.2.1]

- A session archived with messages waiting no longer fails every run. Its messages are still read.

## [0.2.0]

- A preview lists the facts the model picked out, or says that it found none.

## [0.1.1]

- Speaks the MCP version Memento answers with; before, a real Memento refused every request.
- Takes Memento's answer for a page that isn't there as that, so that new pages can be proposed.

## [0.1.0]

- Once a night, reads what is new in the sessions of the places you tick and proposes what is worth remembering to
  Memento, with a line in the Inbox when something waits for review.
