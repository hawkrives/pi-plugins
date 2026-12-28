// What tells an agent which of the two to reach for, in its prompt and its tools.

export const SUBAGENTS_OR_WORKERS =
	"Subagents are for small parallel work inside your own task: they share your checkouts, need no approval and end " +
	"with your work. Workers are for work that needs its own checkouts, branch or pull request, that the person can " +
	"watch and step into.";
