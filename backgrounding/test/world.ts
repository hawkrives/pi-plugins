// A session whose agent runs real commands on this machine, with a model that answers what the test scripts.

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { type Context, BACKGROUND_CONTEXT as context, type FolderPath, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const PLUGIN = join(import.meta.dirname, "..");
const PARTS = [builtInPlugin("tools"), builtInPlugin("environments"), builtInPlugin("subagents")];

type Step = Parameters<TestHarness["respond"]>[0][number];

export type World = {
	readonly server: TestServer;
	readonly plugins: readonly string[];
	readonly dir: string;
	close(): Promise<void>;
};

/** A Pi with `plugins`: this one, unless a test wants Pi as it comes. */
export async function world(plugins: readonly string[] = [PLUGIN]): Promise<World> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-backgrounding-")));
	const server = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
	return {
		server,
		plugins,
		dir,
		close: async () => {
			await server.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** The agent calls tool `name`. */
export const call = (name: string, args: object): Step =>
	fauxAssistantMessage([fauxToolCall(name, args as never)], { stopReason: "toolUse" });
export const bash = (command: string, more: object = {}) => call("bash", { command, ...more });
export const script = (code: string) => call("codemode", { code });

/** The sessions of the running case. */
const open: TestHarness[] = [];

export async function closeSessions(): Promise<void> {
	await Promise.all(open.splice(0).map((h) => h.close(context)));
}

/** One session; `steps` are the model's answers, and it then says "ok" to all that follows. */
export async function session(w: World, steps: readonly Step[], settings: "fixture" | "agent thing" = "fixture") {
	const machine = await w.server.host.root(async (ctx) => {
		const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing;
		return (await until(device, (id) => id !== "", within("this device", ctx))) as MachineId;
	}, context);
	const h = await testHarness(
		w.server,
		{ plugins: [...PARTS, ...w.plugins], settings, location: { machine, folder: w.dir as FolderPath } },
		context,
	);
	open.push(h);
	/** The last message of each request the model got, as text. */
	const heard: string[] = [];
	const spied = (next: readonly Step[]) =>
		[...next, ...Array.from({ length: 30 }, () => fauxAssistantMessage("ok"))].map(
			(step): Step =>
				(async (...args: Parameters<Extract<Step, (...args: never) => unknown>>) => {
					const last = args[0].messages.at(-1);
					const parts = typeof last?.content === "string" ? [last.content] : (last?.content ?? []);
					heard.push(
						parts.map((part) => (typeof part === "string" ? part : "text" in part ? part.text : "")).join("\n"),
					);
					return typeof step === "function" ? step(...args) : step;
				}) as Step,
		);
	const respond = (next: readonly Step[]) => h.respond(spied(next));
	respond(steps);
	return {
		h,
		heard,
		/** Replaces the model's next answers. */
		respond,
		ask: (text = "go") => h.ask(text, context),
		/** Waits until the agent was told something that matches `words`; all of that message. */
		told: (words: RegExp) => eventually(() => heard.find((text) => words.test(text)), `the agent hearing ${words}`),
	};
}

/** Asks `probe` again until it answers something. */
export async function eventually<T>(probe: () => T | undefined | false | Promise<T | undefined | false>, what: string) {
	for (const end = Date.now() + 60_000; Date.now() < end; await sleep(50)) {
		const found = await probe();
		if (found !== undefined && found !== false) return found;
	}
	throw new Error(`waited a minute for ${what}`);
}

/** Says `text` into the running session, as a person or as a plugin. */
export async function say(h: TestHarness, text: string, by: "person" | "plugin", ctx: Context = context) {
	const author =
		by === "person"
			? { kind: "person", person: "01900000-0000-7000-8000-000000000001", name: "Ann" }
			: { kind: "plugin", plugin: "natsume.test", name: "Test" };
	const harness = await h.harness(ctx);
	await harness.submit(undefined, { text, requestId: text, whenBusy: "steer", author: author as never }, ctx);
}
