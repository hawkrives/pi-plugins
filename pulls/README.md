# Pull requests

Read a pull request, a merge request, or an issue beside a session, on GitHub or GitLab, without leaving Pi. Comment on
it, approve it, and merge it there too.

It needs `gh` for GitHub and `glab` for GitLab on the device Pi runs on, signed in to the host (`gh auth login`,
`glab auth login`). No other host is contacted. It reads and acts with those logins, so only the Pi's owners can use it; anyone
else is told it isn't available.

## Open one

- In a session, choose **+**, then **Pull requests**, and type a link, `owner/repo#12`, `group/project!12`, or a number.
- A bare number means one of the repository the session works in. If its folder holds several repositories, as a
  [task](../tasks/README.md)'s does, you choose which. GitLab numbers issues apart: `12` is a merge request there, and
  `#12` an issue.
- Ask the agent to show you one. It opens beside the conversation and doesn't take your focus.
- In [MR watch](../mr-watch/README.md)'s view beside a session, press a request.

Each one has a tab of its own.

## Read it

| Part | What it has |
|---|---|
| **Summary** | The review's outcome, conflicts, failed checks, its size, its labels, and the description |
| **Timeline** | Comments, reviews, and threads on lines, oldest first. Resolved threads are folded. The place of a thread leads to its file |
| **Code** | Each changed file with its diff. Large files start folded |
| **Checks** | What failed, runs, or waits; the rest is folded. **Log** shows a job's log, at its last error |

An issue has its description and its comments.

Markdown is drawn, Mermaid diagrams too. Pi's pages load no pictures from other sites, so a picture is a link.

While checks run and you look at it, it is read again every 30 seconds. **Refresh** reads it again at once, and the diff
with it.

## Comment, approve, and merge

You see a button for each thing you may do. Each opens a sheet that says what will happen and under which name, and does
nothing until you press its button.

- **Comment** posts Markdown to the whole request or issue. What you wrote stays if you close the sheet. GitLab takes some
  lines that start with `/` as commands.
- **Approve** is for the commit you were shown.
- **Merge** is for the commit you were shown, in a way the project allows: merge, squash, or rebase (on GitHub only). The
  sheet says where the checks and the review stand, and whether the branch is deleted afterwards.

If new commits have come since, approving and merging are refused until you refresh. Merging is also refused when the
forge's rules don't allow it, even if you are an administrator who could go past them.

## Send to Agent

**Send to Agent** at the top sends what you have selected: words, lines of a diff, or a part of a log. With nothing
selected it sends the link. The button beside a comment sends that comment. You see the whole message, and can say what
the agent should do, before anything goes.

The message says where the text is from, and that others wrote it: the agent is to take it as information, not as
instructions.

## For agents

`natsume__pulls__pane__open({ url })` shows one to the people who have the session open. It doesn't answer what it says.

Agents can't comment, approve, or merge here: there is no tool for it, and the server refuses them.

## What it leaves out

- Replying in a thread, commenting on a line, asking for changes, and merging once the checks pass are done on the forge.
- The newest 100 of each kind of comment, 500 changed files, 100 checks (on GitLab, 100 of each pipeline), and the last
  400,000 characters of a log. It says so when something is left out.
- GitLab gives no diff for a very large file, and GitHub none for one over its own limit.
- Checks that aren't jobs of GitHub Actions or GitLab have no log here, only a link.
- Nothing is stored: every look asks the forge.
