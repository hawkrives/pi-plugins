# Plan review

An agent hands you a plan before it acts on it. You read it beside the session, comment on its parts, and send one
message back: your verdict and every comment, each with the text it is on. It is what `leaf plan` does in a terminal.

- **Handing over.** The agent writes the plan as a document of its session and
  hands that over. The review opens beside the conversation, and its card in the transcript opens it again; so does
  **+**, **Plan review**. It is the agent's choice: a line in its prompt says when, and nothing holds back a plan that
  it doesn't hand over.
- **Comments.** Each paragraph, heading, table, diagram and code block has a comment button, and so has each item of a
  list. To comment on words, or on single lines of a longer part, select them and press **Comment on selection**
  (Ctrl+Enter or ⌘Enter adds a comment). Mermaid diagrams are drawn. Comments show under the part they are on, and you
  can edit or remove them until they go.
- **Finish review** takes a word on the whole plan and shows what the agent gets, down to the exact message. Below that
  you choose the verdict, **Approve** or **Ask for changes**, and **Submit** sends what is shown and nothing else: if
  your comments changed in another window meanwhile, it asks you to look again. The review arrives as your message.
  While the agent works, it waits until the agent is done.
- **The next version.** The agent changes the document and hands it over again. Parts that are new or changed since the
  last review are marked, **Changed** and **Removed** show the lines, and **Next change** steps through them. An item
  that only got another number doesn't count.
- **Drafts.** Comments are kept on the server, so a reload or another device has them. What you are still typing is kept
  on the device. If the agent hands over a new version before you sent your review, your comments move along with
  their lines; those whose text changed stand at the top, and go with the text they were on.
- **Several people** on a session each see only their own comments. The first verdict settles a version.

What you review is the document as it was when the agent handed it over. Typing in the document changes nothing here
until the agent hands it over again.

## For agents

`natsume__plan_review__tools__submit({ document })` hands over a document of the session, from
`pi__markdown_documents__document__make`; `api("natsume__plan_review__tools")` says how to read the review:

```xml
<plan-review document="…" name="Rotate the tokens" round="2" verdict="changes requested">
Changes requested. Deal with every note, edit the document, then submit it again.
<overall>Close.</overall>
<note lines="8">
<quote>
2. Store the token itself
</quote>
<selected>the token itself</selected>
<text>Keep only the hash</text>
</note>
</plan-review>
```

`verdict` is `approved`, `approved with notes` or `changes requested`. A note with `changed="true"` is on lines of an
earlier `round`, which the agent has changed since. Only a session's main agent can hand plans over, since the review
goes to it.

To take the tool and the line in the prompt away from the agents of a place, hide **Plan review** there.

## Limits

A plan has at most 200,000 characters, a comment 8,000, and a person 200 comments on one plan. A session keeps the
plans and all their versions until it is deleted.
