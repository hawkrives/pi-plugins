// What a task's agent reads in its prompt: how the folder is laid out, and each repository's own instructions and
// skills. Pi reads those from the working folder and the ones above it, so it finds none that lie in the repositories.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { ADD_TOOL, ASK_MCP_TOOL, FINISH_TOOL, PUSH_TOOL, REFRESH_TOOL, START_WORKERS_TOOL } from "./contract.ts";
import { type Marked, readMarker } from "./marker.ts";
import { SUBAGENTS_OR_WORKERS } from "./subagents.ts";

/** The names Pi takes, the first there is. */
const NAMES = ["AGENTS.override.md", "AGENTS.md", "AGENTS.MD", "CLAUDE.md", "CLAUDE.MD"];
const SKILL_FOLDERS = [".pi/skills", ".agents/skills"];
const FILE_MAX = 64 * 1024;

type Files = Pick<ExecutionEnv, "readTextFile" | "listDir" | "cwd">;

/** The prompt's text for the task whose folder `env` works in; none elsewhere. */
export async function guide(env: Files, context: Context): Promise<string | undefined> {
	const marked = await readMarker(env, env.cwd, context);
	if (marked === undefined) return undefined;
	const repos = await Promise.all(
		marked.repos.map(async ({ name }) => {
			const dir = `${env.cwd}/${name}`;
			return { text: await instructions(env, dir, context), skills: await skillsIn(env, dir, context) };
		}),
	);
	const texts = repos.flatMap(({ text }) => (text === undefined ? [] : [text]));
	const skills = repos.flatMap((repo) => repo.skills);
	return [
		layout(marked, env.cwd),
		...(texts.length === 0
			? []
			: ["Each repository's own instructions. They hold for work in that repository only:", ...texts]),
		...(skills.length === 0
			? []
			: [
					"The repositories' skills. When one fits the work in its repository, read its file first:",
					skills.join("\n"),
				]),
	].join("\n\n");
}

function layout({ task, repos, coordinator, ownUser }: Marked, folder: string): string {
	if (ownUser) return ownLayout(task, repos, folder);
	const none = repos.length === 0;
	const intro = `You work on the task ${JSON.stringify(task)}, in ${folder}.`;
	return [
		none
			? `${intro} It has no repository yet.`
			: `${intro} It holds a separate checkout (a jj workspace) of each repository:`,
		...repos.map(
			({ name, source, bookmark }) => `- ${name}/ (of the person's clone ${source}; its bookmark: ${bookmark})`,
		),
		"",
		...(none
			? [
					"- Work in this folder. Finishing deletes its files, which the person is shown first.",
					`- To work on a repository, call ${ADD_TOOL}, which asks a person. Don't clone it yourself.`,
				]
			: [
					"- Change files only in these checkouts, never in the person's clones.",
					"- Run jj, git, gh and builds inside a repository's folder: the task's folder is no repository.",
					"- A bookmark doesn't follow new commits: move it with `jj bookmark set <bookmark> -r <commit>` before you push it.",
					"- Changes to several repositories need a pull request in each: say in each which others it goes with.",
					`- To work on another repository, call ${ADD_TOOL}, which asks a person. Don't clone it yourself.`,
				]),
		...(coordinator === undefined
			? [`- To split the work: ${SUBAGENTS_OR_WORKERS} Propose workers with ${START_WORKERS_TOOL}.`]
			: [
					`- You are a worker: the agent of session ${coordinator} coordinates you. It hears by itself when your turn ` +
						"ends, with your answer. Its messages come from it, not from the person. You can't have workers.",
				]),
		`- A person finishes the task, which removes this folder: on the Tasks page, or when they allow ${FINISH_TOOL}.${none ? "" : " Push what should be kept."}`,
	].join("\n");
}

/** The layout of a task that has a user of its own: its checkouts are all it has of the person's. */
function ownLayout(task: string, repos: Marked["repos"], folder: string): string {
	const intro = `You work on the task ${JSON.stringify(task)}, in ${folder}, as a user made for this task alone.`;
	const alone =
		"- You have no sudo, no containers, and none of the person's files and logins. That is meant: don't look for a way around it. When the work needs one, say so.";
	const mcp = `- You have none of the MCP servers Pi runs. When one would help, such as a memory, ${ASK_MCP_TOOL} asks the person for it; natsume__tasks__tasks__mcp_servers lists them.`;
	const finish = `- A person finishes the task, which deletes this user and its files: on the Tasks page, or when they allow ${FINISH_TOOL}.`;
	if (repos.length === 0) {
		return [
			`${intro} It has no repository yet.`,
			"",
			alone,
			"- Work in this folder.",
			mcp,
			`- To work on a repository, call ${ADD_TOOL}, which asks a person.`,
			finish,
		].join("\n");
	}
	return [
		`${intro} It holds a clone (jj and git) of each repository:`,
		...repos.map(
			({ name, source, bookmark }) => `- ${name}/ (from the person's ${source}; its bookmark: ${bookmark})`,
		),
		"",
		alone,
		"- Run jj, git and builds inside a repository's folder: the task's folder is no repository.",
		`- You can't push or fetch, nor use gh. ${PUSH_TOOL} pushes each repository's bookmark and opens pull requests, once the person allows it. ${REFRESH_TOOL} brings in the remote's default branch, and your pull request's checks and reviews.`,
		mcp,
		"- A bookmark doesn't follow new commits: move it with `jj bookmark set <bookmark> -r <commit>` before you push it.",
		"- Changes to several repositories need a pull request in each: say in each which others it goes with.",
		`- To work on another repository, call ${ADD_TOOL}, which asks a person.`,
		`${finish} Commits not pushed are kept in the person's clone; other files are gone.`,
	].join("\n");
}

async function instructions(env: Files, dir: string, context: Context): Promise<string | undefined> {
	for (const name of NAMES) {
		const path = `${dir}/${name}`;
		const text = await env.readTextFile(path, context);
		if (!text.ok) continue;
		const shown =
			text.value.length > FILE_MAX
				? `${text.value.slice(0, FILE_MAX)}\n[Cut: read the file for the rest.]`
				: text.value;
		return `<project_instructions path="${path}">\n${shown}\n</project_instructions>`;
	}
	return undefined;
}

async function skillsIn(env: Files, dir: string, context: Context): Promise<string[]> {
	const found: string[] = [];
	for (const folder of SKILL_FOLDERS) {
		const listed = await env.listDir(`${dir}/${folder}`, context);
		if (!listed.ok) continue;
		const names = listed.value.map(({ name }) => name).sort();
		for (const name of names) {
			const path = `${dir}/${folder}/${name}/SKILL.md`;
			const text = await env.readTextFile(path, context);
			const skill = text.ok ? frontmatter(text.value) : undefined;
			if (skill?.description === undefined || skill["disable-model-invocation"] === "true") continue;
			found.push(`- ${skill.name ?? name}: ${skill.description.slice(0, 1024)} (${path})`);
		}
	}
	return found;
}

/** The top-level texts of a file's YAML head: plain, quoted, or a block on the lines below. */
export function frontmatter(text: string): Record<string, string> | undefined {
	const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
	if (head === undefined) return undefined;
	const fields: Record<string, string> = {};
	let key: string | undefined;
	for (const line of head.split(/\r?\n/)) {
		const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
		if (field !== null) {
			key = field[1]!;
			const value = field[2]!.trim();
			fields[key] = /^[>|][+-]?$/.test(value) ? "" : value.replace(/^(["'])(.*)\1$/, "$2");
		} else if (key !== undefined && /^\s+\S/.test(line)) {
			fields[key] = `${fields[key]} ${line.trim()}`.trim();
		}
	}
	return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== ""));
}
