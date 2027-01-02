# Guardian

Holds back risky tool calls. You write rules; a call that matches one is blocked, waits for your yes, or is checked by a
model against what you asked for. A call no rule is about runs as before. The model check follows Claude Code's auto
mode.

It is a rewrite of Guardian by Howaboua (MIT, see `LICENSE`), whose rules and prompt it keeps. What differs is
[what the model is told](#what-the-model-is-told), a second model, and that you can pick any model of your providers.

## Rules

A rule names a tool, a pattern if you like, and what to do.

- **Applies to**: shell commands (also those sent to a terminal, and the script of an experiment), or a tool by its name,
  where `*` stands for anything: `mcp__linear__*`.
- **Only when it matches**: a regular expression, tested on the command or on the tool's input as JSON. Empty matches
  every call.
- **Then**: block it, ask you, or let a model check it. When several rules match, the strictest counts: block, then
  ask, then check.

Rules add up: those set further up apply too, and can't be loosened further down. Only people can change them.

A question comes as an approval request. The call waits for your answer, also across a restart of Pi. A yes counts for
that one call. With a no you can tell the agent why: the box starts with the checking model's reason, to send, change or
clear. Every refusal also tells the agent not to look for a way around it.

## Models

- **Checking model**: looks at every call a rule sends it. Without one, the conversation's own model does.
- **Second opinion**: looks only at the calls the first would stop, and decides. Without one, the first decides.

A cheap first model and a better second one keep the cost down: most calls end at the first. But what the first wrongly
allows, the second never sees.

The nearest Guardian with a checking model names both. A model answers allow, deny, or ask. You are also asked when the
deciding model fails, takes over 45 seconds, or answers something else. Checks count towards the session's usage.

## What the model is told

- What people wrote in the conversation. For a subagent, also what they wrote to the agent that gave it its task.
- The `AGENTS.md` files in effect.
- The agent's 40 latest tool calls, each cut at 600 characters.
- The call to check, whole.

Very long messages are shortened, and the oldest are left out of a very long conversation.

It is **not** told what the agent says or thinks, what tools answered, or what other agents and plugins sent. An agent
that talked itself into something would talk the model into it as well, and so would a web page with instructions in it.

The price: a short reply of yours, such as "yes, do that", doesn't tell the model what you agreed to. It may then ask
you, where a model that read the whole conversation would not.

## What it doesn't do

- It is no sandbox. A model can be wrong, and a pattern can miss a command written another way.
- It sees a command, not what the command runs: a script's contents aren't read.
- It doesn't stop an agent that keeps trying after a refusal.
