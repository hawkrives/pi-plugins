# One-line composer

The message box one line high, with + at its left edge and Send at its right.

- Once the text wraps, it takes the box's full width and the buttons move to a row below. A send puts it back to one
  line.
- The row under the box (model, where it works, context and cost) is hidden. A button in the box shows and hides it,
  until the page is reloaded. It also shows when Pi asks you to choose a model.
- On a phone, the composer stands closer to the keyboard while you write.
- The start screen's composer changes the same way, and keeps its model picker showing.

**Turn it off** on Pi's Plugins page: Pi's own composer comes back.

## How it works

It restyles Pi's composer rather than replacing it, so drafts, attachments, mentions, sending and other plugins' buttons
are Pi's. The rules lean on Pi's markup. After an update of Pi, run `npm test` with `CHROMIUM_BIN` set:
`test/page.test.ts` measures the box. Where the markup no longer matches, expect Pi's own layout or a crooked one.

Tab goes from the text to +, although + stands before it, as in Pi's own box.
