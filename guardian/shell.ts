// The tools that run or feed a shell. Apart from `rules.ts`, which a page can't load. From Guardian by Howaboua (MIT,
// `LICENSE`).

/** Each tool, and the argument its text is in. */
export const SHELL: Readonly<Record<string, string>> = {
	bash: "command",
	powershell: "command",
	pi__terminals__tools__open: "command",
	pi__terminals__tools__send: "keys",
	natsume__autoresearch__tools__start: "script",
};

export const runsShell = (tool: string) => Object.hasOwn(SHELL, tool);
