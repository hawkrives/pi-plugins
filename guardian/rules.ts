// Which rule a tool call falls under. From Guardian by Howaboua (MIT, `LICENSE`).

import { createContext, Script } from "node:vm";
import type { Static } from "@earendil-works/pi-roam/v1";
import type { Rule as RuleSchema } from "./contract.ts";
import { runsShell, SHELL } from "./shell.ts";

export type Rule = Static<typeof RuleSchema>;

export type Call = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> };

const STRENGTH = { review: 1, ask: 2, block: 3 } as const;
const MATCH_MS = 250;

/** What a person or a model judges: the command itself, or the tool's whole input. */
export function callText({ name, arguments: args }: Call): string {
	const text = runsShell(name) ? args[SHELL[name]!] : undefined;
	// Keys typed one after another make one line.
	const command = Array.isArray(text) ? text.join("") : text;
	return typeof command === "string" && command !== "" ? command : JSON.stringify(args, null, 2);
}

function named(tool: string, name: string): boolean {
	if (tool === "") return runsShell(name);
	const [start = "", ...rest] = tool.split("*");
	const end = rest.pop();
	if (end === undefined) return tool === name;
	if (!name.startsWith(start) || !name.endsWith(end)) return false;
	let at = start.length;
	for (const part of rest) {
		const found = name.indexOf(part, at);
		if (found < 0) return false;
		at = found + part.length;
	}
	return at + end.length <= name.length;
}

/** A pattern that takes too long counts as a match: the text it runs on is the agent's. */
function matches(pattern: string, text: string): boolean {
	try {
		const sandbox = createContext({ pattern, text });
		return new Script("new RegExp(pattern).test(text)").runInContext(sandbox, { timeout: MATCH_MS }) as boolean;
	} catch {
		return true;
	}
}

/** What becomes of `call`: the strictest of the rules it falls under. */
export function actionFor(rules: readonly Rule[], call: Call): Rule["action"] | undefined {
	const text = callText(call);
	return rules
		.filter(({ tool }) => named(tool, call.name))
		.sort((a, b) => STRENGTH[b.action] - STRENGTH[a.action])
		.find(({ pattern }) => pattern === "" || matches(pattern, text))?.action;
}
