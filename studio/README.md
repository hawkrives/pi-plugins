# Studio

Makes Pi simpler to get around and calmer to look at.

![Studio on a desktop and two phones](studio.jpg)

## What you get

**Getting around**

- **Desktop:** all apps are at the top right of every page. An app reopens where you left it.
- **Settings** of anything have **‹ Back** in the bar, to where you were. An app's button never leads to Settings.
- **Phone:** a bar at the bottom has Home, your apps and the Inbox with its count. Profile and Settings are under your
  initial at the top. Press Coding while it is open to show its list.
- **The list of sessions on a phone** lies still between the top and bottom bars: swipe right or press its button and the
  page's pane slides off it to the right, following your thumb, as a desktop's sidebar opens beside it. Swipe left anywhere or tap the pane to close it.
- **Home** has the message box, then what needs you, what is running, what is due today and what you used last. It covers
  all of Pi, not only sessions. Cmd+J (Ctrl+J) goes there and back.
- **Needs you** shows in the bar when a session failed or has an answer you haven't seen. Press it, or Cmd+Shift+J, to
  open the one that has waited longest.
- **A document or board's place** before its name at the top of a phone opens that session or project.
- **The session's name** stays at the top. Press it on a phone for Archive, Rename, Pin and More. On a desktop it opens
  the same menu as a right click in the sidebar. Archive has an Undo for a few seconds.
- **The sidebar:** point at a session for its **…** menu, with Archive, Rename, Pin and the rest. The button at the bottom
  switches between sessions only, sessions with documents, and everything.
- **It is quick:** Home and the last three chats stay loaded. On a phone, Coding also keeps its place while you use
  another app.

**Chat**

- **Calm by default.** You see what people wrote and the answers. Messages from other agents, subagent reports and plugin
  news are hidden. Questions, approvals and failures always show.
- Pi's **Detail level** (Preferences, Transcript) controls this. "Answers only" and "Standard" are calm. "With thinking" and
  "Every step" show each hidden message as a grey line that you can unfold. The level applies to all chats.
- Pictures you send show as pictures, and web addresses as links.
- On a phone the message box shrinks to a small row. See [below](#the-foot-of-a-phones-chat).

**Look**

- **Every session has a creature**, drawn from its id. It sleeps when idle, walks while the agent works and lights up when
  it needs you.
- Views are panes on a quiet background. Sheets and dialogs slide in and out. Reduced motion is respected.

## Good to know

- Sessions of a plugin with its own app, such as Tutor, show on Home only when they ask you something.
- Documents, boards and widgets are sorted by when they were made. Pi doesn't record when they changed.
- Until there is a first session, you see Pi's own Home.
- A session in the Archive can't be opened. Restore it from the Archive in the sidebar.
- Turn the plugin off to get Pi's own look back. It only stores where you left each app, per device.

## The foot of a phone's chat

At rest, a chat ends in one row: suggested replies, then a pill with the keyboard and the microphone. Stop shows while the
agent works, and a button to jump to the end shows while there is more below. The keyboard opens the full message box. It
closes again when you leave it empty.

| What | How to reach it from the chat |
| --- | --- |
| Speak, stop, send a suggested reply | 1 press, in the row |
| Write | 1 press, the keyboard |
| Files, commands, `@`, `/compact`, Queue | 2 presses: the keyboard, then the box |
| Model, thinking, worktree, computer, context, cost | 1 press, once "Show model, branch and cost" is on in Preferences, Transcript |
| Sharing and what agents may do | the session's name, More, Share… |
| People here, running agents, an open decision | 1 press, beside the pill |
| No model, not signed in, machine offline | a line above the row |

Back closes whatever is open before it leaves the chat. The switch covers every chat. On a desktop, Coding always shows the
model line; other apps' chats and an assistant's popup follow the switch, and the popup has the phone's row too. Phones on their side, tablets, narrow desktop
windows, Home and New session keep Pi's normal message box.

## How it works

Studio replaces or restyles Pi's own parts. It names no other plugin.

| Part | How |
| --- | --- |
| Title bar, sidebar, tabs, phone tabs, working mark | Replace Pi's component tokens (`web.tsx`). The sidebar keeps Pi's model, menus and drags |
| Menu under a session's name | `rail.tsx` passes the sidebar's model to `acts.tsx` |
| Phone bar | `dock.tsx`, drawn beside Pi's title bar |
| Phone chat row | Pi's own message box, made small (`chat-foot.tsx`, `chat-foot.module.css`). Its preference is in `line-switch.tsx` |
| Keeping Coding loaded on a phone | `page-kept.tsx` replaces Pi's page component. It copies two Pi files by hand; `test/names.test.ts` checks them |
| Home | `home.tsx` is an app around Pi's start composer. `agenda.ts` builds the list, `home-rows.ts` takes rows from other plugins, `home-still.ts` holds the list still while you point or scroll |
| Quiet chat | `quiet.tsx` replaces Pi's sender line. `quiet-rules.ts` decides what to hide, from what `quiet-rows.ts` reads on the page. `detail.ts` copies Pi's Detail level, which Pi doesn't export; a test compares them |
| Scroll position in Safari | `kept-row.ts` holds the row you are reading while older rows load above it |
| Phone's list of sessions | `slide.ts` holds Pi's drawer still between the bars and moves the pane instead: under the thumb, once a frame, on a layer of its own |
| Sheets and dialogs | `sheets.ts` animates them as they open and close, unless they already animate |
| Thin icons | `thin.ts` swaps Pi's icons for weight 300 ones (`thin-drawings.ts`, made by `thin.mjs`). `test/thin.test.ts` lists any that are missing |
| Colours, type, corners, shadows | Elanor's tokens, set in `tokens.module.css` |
| Everything else | Style sheets `ground`, `parts` and `places`, which find Pi's parts by data attribute or class name |

Pi doesn't promise its class names or data attributes. `test/names.test.ts` fails and says which one an update renamed.
Until it is fixed, that part looks like plain Pi. To test another version, set
`PI_ROAM_AT=<folder of @earendil-works/pi-roam>`.

Replaced parts must offer everything Pi's do, in Pi's own translated words. Pi's page addresses are only in `addresses.ts`.

### Sizes

New parts use these sizes, from `tokens.module.css`:

| | Desktop | Phone |
| --- | --- | --- |
| Type | 12 times, 13 around the work, 15 the work, 17 and 20 titles | 12, 14, 16 and Pi's titles |
| Weight | 400 text, 500 names and buttons, 600 titles | the same |
| Corners | 8 controls and rows, 14 surfaces, 20 the message field | the same |
| Controls | 28 or 32 high, icons 16 | 36 or 44 high |
| Sidebar row | 30 high, 4 apart, type 13 | 38 high, type 16 |
| Field in a row | shows its value at the row's end; looks like a field only when pointed at or in use | the same, type 16 |
| Text around rows | lines up with the rows' text, 12 from their edge | the same |
| Focus | one 2px ring, just inside the edge | the same |

On Home, each thing is one row, with at most three of a kind among the last five. Tung tried the message box at the bottom
and didn't like it, though he may want its keyboard and microphone buttons there some day.

## For other plugins

Elanor's tokens give you the colours, type and corners for free. To use the parts below, copy the declaration from the named
file. While Studio is off, nothing reads what you contribute.

"Collect" means: your web facet adds it to Pi's `Components`.

| You want | Use |
| --- | --- |
| A session's creature | `SessionFace` (`session-face.ts`): `{ session, mood, size? }`. Get it with `useComponent`; it is `undefined` while Studio is off |
| Your own face for a session you keep | Collect `ownFace("<its name>", face)` (`own-face.ts`) |
| Only some acts in a session's menu, and it off Home but for a question | Collect `ownActs("<its name>", source)` (`own-acts.ts`); `open` replaces its page in Coding |
| A sign after a session's name | Collect `sessionSign("<its name>", sign)` (`session-sign.ts`) |
| Rows on Home | Collect `homeRows("<its name>", source)` (`home-rows.ts`) |
| Session-style tabs | Put Elanor's `Tabs` in an element with `data-studio-tabs=""` |
| Panes side by side | `data-studio-panes=""` on the row of columns, `data-studio-pane=""` on the working part of each. Use `"scrolls"` if it scrolls itself. Desktop only |
| A phone's small message box in a small pane | `data-studio-small-chat=""` round the chat. On a desktop the first letter typed opens it, and sending closes it |
| An amber question card outside a chat | Put Pi's `RequestCard` in an element with `data-studio-asks=""` |
| A page's main action | A `TitleBarItem` whose `id` ends in `.page-act`. On a phone it goes at the end of the bar. The page's name is Pi's `TitleBarTitle`. Example: `packages/tutor/page-head.tsx` |
| A button on every page | A `TitleBarItem` from a page hold whose `id` ends in `.every-page`. On a phone it is 48 by 46, in the bottom bar |
| A 44px button on a phone | `data-studio-ends=""` on the button. For the one that ends a sheet or page; others are 36 |
| An icon that fits | 24 by 24, lines of 1.35 with round ends, `currentColor`, no fill. Icons from `/v1/web` are made thin for you |

Details:

- **`ownFace`:** the face replaces the creature everywhere. What this session's agent writes in other sessions shows at every
  Detail level. "Needs you" skips the session. `face` hands its children the face, or `undefined` for other sessions.
- **`ownActs`:** `source` draws nothing and calls `onSessions` with each session and the act ids to show. This only changes
  the menu, not what Pi allows.
- **`sessionSign`:** small and grey, with its text on hover. Hidden while the session works, waits or failed.
- **`.every-page` buttons** look quiet until the button is `aria-expanded` or `aria-current`, or its parent has
  `data-studio-up=""`.
- **`homeRows`:** `source` draws nothing and calls `onRows` with its rows on each change, `[]` for none. A row has a name, one
  quiet line, an icon, a link, `at` (a time) and `when`. Home decides the order, the look and how many fit.

| `when` | Meaning |
| --- | --- |
| `now` | It is running |
| `next` | It is due today. A future `at` shows its time |
| `last` | It was used recently. Shows while it is among the newest |

**The row at a chat's foot, on a phone.** `data-studio-chat` on the chat's container is `rest` (small) or `open`. Put
`data-studio-rests` on your element in, over or under the message box to say where it goes while the box is small:

| `data-studio-rests` | Where it goes |
| --- | --- |
| `""` | In the pill, if it is a button beside Send. Otherwise beside the pill, on one line |
| `"line"` | On its own line above the row. Only for what needs the person |
| `"row"` | In place of the whole row, for something short like a recording |

Without the mark it stays hidden until the box opens, except what stands above the field: that gets its own line. Adding text
to the box, or focusing it, opens it.

**Sessions of a plugin with its own app** show on Home only when they ask something, and never in "Needs you". Without an app,
they belong to Coding and show as usual.

**Quiet chat is Studio's decision.** What you draw in a message stays as it is. An answer that is only "✓" means "nothing to
add" and is hidden at the two calm levels.

## Credits

The calm, quiet chat, with detail only when asked, and the foot of a phone's chat, one compact row with the keyboard and the
microphone, take their inspiration from [Amp](https://ampcode.com). None of its code is here.

## Develop

```sh
npm run format && npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<Chromium> npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<Chromium> test/only.sh "phone's foot"   # only tests with these words in their name
node aurora.mjs   # redraws the start screen's aurora
```

`test/rig.ts` runs a Pi with sample work that you control over HTTP. `test/home-world.ts` makes one with something from every
app, for Home. `HOME_SHOTS=<folder>` keeps the pictures from `test/home.test.ts`.
