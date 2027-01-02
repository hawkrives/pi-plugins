# Changelog

## 0.2.0

### Minor Changes

- 463805c: A new setting, off at first: a large conversation that nobody continues is compacted shortly before the provider's prompt cache forgets it, when that is expected to save money.
- 6d45571: A compaction's summary is read from the provider's prompt cache while the conversation is still in it, which costs a small part of sending the conversation again, and has whole tool results to go by.

### Patch Changes

- f6e61d7: Cancelling a compaction stops its summary at once, what a summary costs counts in the conversation's usage, and a summary that fails is reported.

## [0.1.1]

- The defaults are a configuration thing: they open in its settings, and are no longer listed at the top of the sidebar.

## [0.1.0]

- Initial release: `/autocompact` slash command and completion, `Autocompact…` command menu action, configuration sheet, global/workspace defaults thing (`natsume.autocompact.defaults`), and agent tools (`get`, `set`).
