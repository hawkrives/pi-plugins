# Folder tint

Tints Pi's backgrounds in a colour of the folder you are working in, so that you see at a glance where you are.

- A session takes the colour of its folder's name. The same name has the same colour in every session, on every device.
- A task takes its repositories' colours. The sidebar and the bars run through them in the rainbow's order, and the panes
  have their mix. A task in one repository looks like any session in a folder of that name.
- Home, projects, Settings and sessions in a scratch folder keep Pi's own colours.

Only backgrounds change, and only a little: text and the colours that say something stay as they are. It goes on top of
light and dark, Studio, and themes.

**Turn it off** on Pi's Plugins page.

## Good to know

- There are more names than colours you can tell apart, so two folders may look alike. A mix may look like another
  folder, too.
- Only an owner may read the tasks. For anyone else, a task has the colour of its own folder.
- Without Studio, a phone's own bar over the page keeps Pi's colour.

## How it works

`hue.ts` makes a hue of each name's hash, sorts several, and mixes them by their direction on the colour wheel. `tint.ts` has the
rules that mix the hue into the background tokens. `test/page.test.ts` checks that text stays readable on every hue.
