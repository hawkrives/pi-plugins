# Autoresearch

An agent improves one number by experiment: it changes something, measures it, keeps the change if it is better, undoes it
if not, and goes on to the next by itself. You watch in a pane beside the session.

Ask for it in a session that works in a `jj` or git repository:

> Make the unit tests faster. Try up to 20 changes.

It suits what a script can measure: how long the tests or the build take, the size of a bundle, a model's loss.

## How it goes

1. The agent writes a script that runs the work and prints `METRIC <name>=<number>`, and starts the experiment. The code as
   it is gives the baseline.
2. It makes one change and has it measured. The plugin decides, not the agent:

   | The script | The change is |
   |---|---|
   | prints a number that beats the best so far, by the smallest gain if one is set | kept: one commit, with the numbers in its message |
   | prints any other number | undone |
   | fails, takes longer than its limit (10 minutes), or prints no number | undone, and marked as failed |

   Tests and type checks belong in the script, so that broken code is never kept.
3. It goes on until it is done or paused. Another script, metric or goal begins with a new baseline, which the pane says.

An experiment has 30 runs unless you ask for another number. Every run costs at least one model turn.

## The pane

**+ → Autoresearch** in a session; it opens by itself when an experiment starts. It shows the goal, the baseline, the best
so far, a chart, every run with what was tried and why, and the script.

From three measured runs on it also compares the gain with the noise: how much the runs differ among themselves. Below 2 the
gain may be chance. That is a hint only, and decides nothing.

Whoever may send to the session's agent can pause and resume. An experiment pauses by itself, and says why, when:

- it has had all its runs: **Allow 30 more runs** lets it go on
- 10 runs in a row weren't kept
- you stop the agent, or its turn fails
- the agent ends two turns in a row without a run

Only a person resumes it.

## Your repository

- It starts only when everything is committed. Don't edit files in that folder while it runs: your edit would count as part
  of the agent's change, and may be undone with it.
- With `jj`, a kept change is a commit on top of where you were. With git, the commits go to a new branch,
  `autoresearch/<goal>`, and your commit hooks run. Nothing is pushed.
- What the script leaves behind is removed, except ignored files.
- A change that wasn't kept is recorded first. The pane shows its commit under **Details**. Bring it back with
  `jj restore --from <commit>`, or `git restore --source <commit> --worktree -- :/`. `jj` removes such commits in time
  (`jj util gc`); git keeps them under `refs/autoresearch/` until you delete those.

## Safety

The script is a shell script that the agent wrote, and it runs as the agent's other commands do. Where the agent has no
`bash`, it can't run experiments. [Guardian](../guardian/README.md)'s rules for shell commands cover the script when an
experiment starts.

The agent is told not to change what the script measures to get a better number. Nothing stops it, so read the commits.

## The agents' tools

Under `natsume__autoresearch__tools__`, with a switch each in a place's Settings: `start`, `run`, `status` and `finish`.

## Limits

- One experiment at a time in a session, for its main agent only. Runs never overlap: they would disturb each other's times.
- A message you send during a run is read when it ends. Stop ends it at once, and leaves the change it was measuring in the
  files.
- A restart of Pi ends the run being measured. The agent can measure the change again.
- A session keeps its last 20 experiments.
- Don't use it with another plugin that keeps the agent going, such as an active Goal: both would tell it what to do next.

It follows [pi-autoresearch](https://github.com/davebcn87/pi-autoresearch) by Tobi Lutke and David Cortés (MIT, see
[`LICENSE`](LICENSE)), which took its idea from [karpathy/autoresearch](https://github.com/karpathy/autoresearch). Left out
are several goals at once, hooks, and exports.
