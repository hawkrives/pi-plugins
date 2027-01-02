// A job's log made readable: without the times, the colours, and the marks its runner writes for its own pages.

import type { Project } from "../shared/forge/refs.ts";

export type Line = { text: string; mark?: "error" | "warning" | "group" };

/** Colours and the other things a terminal acts on. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is taken out
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;
/** GitHub's time before each line, and GitLab's with the stream the line came from. */
const TIME = /^\d{4}-\d\d-\d\dT[\d:.]+Z (?:\d\d[OE] )?/;
/** GitLab cuts a line where its runner wrote it in parts, and marks each part after the first with a `+`. */
const PARTED = /\n\d{4}-\d\d-\d\dT[\d:.]+Z \d\d[OE]\+/g;
/** GitLab's marks of where sections start and end; one's end and the next one's start share a line. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: it follows each mark
const SECTION = /^(?:section_(start|end):\d+:[^\r\s]*\r?(?:\x1b\[0K)?)+/;

const GITHUB_MARKS: Record<string, Line["mark"]> = { error: "error", warning: "warning", group: "group" };

function lineOf(raw: string): Line | undefined {
	const timed = raw.replace(TIME, "");
	const section = SECTION.exec(timed);
	const text =
		(
			timed
				.slice(section?.[0].length ?? 0)
				.replace(ESCAPES, "")
				.match(/[^\r]+/g) ?? []
		).at(-1) ?? "";
	if (section !== null)
		return text === "" ? undefined : { text, ...(section[1] === "start" ? { mark: "group" } : {}) };
	if (/^##\[(?:endgroup|start-action |end-action )/.test(text)) return undefined;
	const marked = /^##\[(\w+)\](.*)$/.exec(text);
	const mark = GITHUB_MARKS[marked?.[1] ?? ""];
	if (mark !== undefined) return { text: marked![2]!, mark };
	return text.startsWith("ERROR: ") ? { text, mark: "error" } : { text };
}

export function readable(log: string): Line[] {
	const lines = log
		.replace(/^\ufeff/, "")
		.replace(PARTED, "")
		.split("\n");
	if (lines.at(-1) === "") lines.pop();
	return lines.flatMap((line) => lineOf(line) ?? []);
}

/** The job a check's link names. It can be in another project than the request: a fork's pipeline is the fork's. */
export function jobOf(url: string): (Project & { job: number }) | undefined {
	const found =
		/^https:\/\/([\w.-]+)\/([\w.-]+\/[\w.-]+)\/actions\/runs\/\d+\/job\/(\d+)$/.exec(url) ??
		/^https:\/\/([\w.-]+)\/([\w.-]+(?:\/[\w.-]+)+)\/-\/jobs\/(\d+)$/.exec(url);
	return found === null ? undefined : { host: found[1]!, project: found[2]!, job: Number(found[3]) };
}
