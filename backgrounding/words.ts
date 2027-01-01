// What the agents read about their commands.

import { CHECK_INS_TOOL, STOP_TOOL, WAIT_TOOL } from "./contract.ts";
import type { Report } from "./shell.ts";

/** The longest part of a command that a message repeats. */
const COMMAND_LIMIT = 300;

const short = (command: string) =>
	command.length > COMMAND_LIMIT ? `${command.slice(0, COMMAND_LIMIT)}… (cut)` : command;

/** In its two largest units: "2 min 30 s". */
export function duration(ms: number): string {
	const seconds = Math.round(ms / 1000);
	const minutes = Math.floor(seconds / 60);
	const [large, small] =
		seconds < 3600
			? [[minutes, "min"] as const, [seconds % 60, "s"] as const]
			: [[Math.floor(minutes / 60), "h"] as const, [minutes % 60, "min"] as const];
	const parts = [large, small].filter(([count]) => count > 0).map(([count, unit]) => `${count} ${unit}`);
	return parts.length === 0 ? "0 s" : parts.join(" ");
}

/** How an agent calls one of the tools: they are behind Code Mode. */
const fromScript = (tool: string, args: string) => `from Code Mode: \`await tools.${tool}({ ${args} })\``;
const stopping = (id: string) => `stop it ${fromScript(STOP_TOOL, `id: "${id}"`)}`;

export type Moved = { readonly id: string; readonly log: string; readonly subagent: boolean };
/** Why a call let go of its command. */
export type Why = { readonly kind: "limit"; readonly seconds: number } | { readonly kind: "message" | "asked" };

export function movedNote({ id, log, subagent }: Moved, why: Why): string {
	const what = {
		limit: `The command did not finish within ${why.kind === "limit" ? why.seconds : 0} s and was moved to the background (ID: ${id}).`,
		message: `The command was moved to the background (ID: ${id}) because a message waits for you. It was not interrupted.`,
		asked: `The command runs in the background (ID: ${id}).`,
	}[why.kind];
	const examine =
		why.kind === "limit"
			? " Ask yourself whether it should take this long, and look at the output if you are not sure."
			: "";
	// A subagent's answer is its report: news after it would reach nobody.
	const then = subagent
		? `Your answer is your report, so don't end your turn before the command ends: wait ${fromScript(WAIT_TOOL, `id: "${id}"`)}.`
		: "You will get a message when it ends: go on with other work or end your turn. Don't poll or sleep.";
	return (
		`${what} Its output goes to \`${log}\`.${examine} ${then} Don't start a second copy. ` +
		`If it hangs, ${stopping(id)}.`
	);
}

export const alreadyRuns = (id: string, log: string) =>
	`Not started: the same command already runs in the background (ID: ${id}) in this folder. Its output goes to ` +
	`\`${log}\`. Let it finish. To run it again now, first ${stopping(id)}.`;

type About = { readonly id: string; readonly command: string; readonly log: string; readonly ms: number };

const tail = ({ output, cut }: Report, log: string) =>
	output.trim() === ""
		? "It printed nothing."
		: `${cut ? `The end of its output (all of it is in \`${log}\`)` : "Its output"}:\n\n${output.trimEnd()}`;

export function endedNote(about: About, report: Report): string {
	const how =
		report.state === "ended"
			? `has ended with exit code ${report.exitCode}`
			: "has ended without an exit code: something killed it, or its machine restarted";
	return (
		`Your background command (ID: ${about.id}) ${how}, after ${duration(about.ms)}.\n\n` +
		`Command: ${short(about.command)}\n\n${tail(report, about.log)}`
	);
}

export function checkInNote(about: About, report: Report, next: number): string {
	return (
		`Your background command (ID: ${about.id}) has been running for ${duration(about.ms)}. It last printed ` +
		`something ${duration(report.quietSeconds * 1000)} ago.\n\nCommand: ${short(about.command)}\n\n` +
		`${tail(report, about.log)}\n\nShould it still be running? If you expect it to, end your turn: you hear again in ` +
		`${duration(next)}, or when it ends. If it may hang, find out why, or ${stopping(about.id)}. If it is meant ` +
		`to run on, such as a server, turn these messages off ${fromScript(CHECK_INS_TOOL, `id: "${about.id}", on: false`)}.`
	);
}

/** What `bash` says about itself, after Pi's own words about its output. */
export const BASH_DESCRIPTION =
	"A command that is still running after its `timeout` is not stopped: it goes on in the background, and you get " +
	"a message when it ends. So run builds, tests and other slow commands as they are, without `&`, `nohup` or `sleep`.";
