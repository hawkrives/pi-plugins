# Sidebar settings

A group, **Plugin settings**, below Archive in the coding app's sidebar: the [Autocompact](../autocompact/README.md)
defaults and [Dictation](../dictation/README.md), which you open rarely.

- A row opens the thing's settings and has the menu of any other row.
- It lists Pi's own; a workspace's Autocompact defaults are in that workspace's settings.
- With the sidebar's things turned off, the group is gone too. With all of them shown, the rows are under Global as well.

**To list another plugin's settings**, add its kind to `KINDS` in `web.tsx`, and register its page with `views: []`:
Pi lists a thing with a view at the top of its place.
