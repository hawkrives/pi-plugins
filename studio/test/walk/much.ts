// A Pi as full as his, for `switches.cjs`: 60 sessions in a few projects, two coordinators, topics, a chat of 250 turns
// with steps, drawings, pictures and quiet lines, and a normal one. Prints its address and what is in it, and stays until it is
// stopped by its id. PLUGINS=studio,tutor,… for some of ours only, PLUGINS= for none; TURNS for another length.

import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { deflateSync } from "node:zlib";
import {
	BACKGROUND_CONTEXT as context,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	callsAnswer,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { MyAssistants } from "../../../assistants/contract.ts";
import { CoordinatedWorkspace } from "../../../coordinator/contract.ts";
import { TopicKind, TutorSpace } from "../../../tutor/contract.ts";
import { ANSWERS } from "../../../visuals/test/answers.ts";
import { REPORT } from "../thread.ts";

const ALL =
	"studio,tutor,coordinator,replies,visuals,worktrees,titles,next,notify,selection,dictation,limits,web,claude-agent";
const ours = (process.env.PLUGINS ?? ALL).split(",").filter((name) => name !== "");
const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const TURNS = Number(process.env.TURNS ?? 250);

/** A picture of one colour, `width` by `height`. */
function png(width: number, height: number): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data]);
		let sum = 0xffffffff;
		for (const byte of body) {
			sum ^= byte;
			for (let bit = 0; bit < 8; bit++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
		}
		const [size, end] = [Buffer.alloc(4), Buffer.alloc(4)];
		size.writeUInt32BE(data.length);
		end.writeUInt32BE((sum ^ 0xffffffff) >>> 0);
		return Buffer.concat([size, body, end]);
	};
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width, 0);
	head.writeUInt32BE(height, 4);
	head.set([8, 2], 8);
	const rows = Buffer.alloc((width * 3 + 1) * height, 120);
	for (let row = 0; row < height; row++) rows[row * (width * 3 + 1)] = 0;
	const sign = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
	return Buffer.concat([sign, chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const folder = await realpath(await mkdtemp(join(tmpdir(), "studio-much-")));
await mkdir(join(folder, "src"));
await writeFile(join(folder, "src/cart.ts"), "export const total = 1;\n");
await writeFile(join(folder, "README.md"), "# Shop\n");
await writeFile(join(folder, "after.png"), png(780, 1200));
const git = (...args: string[]) =>
	promisify(execFile)("git", ["-C", folder, "-c", "user.name=Much", "-c", "user.email=much@example.com", ...args]);
await git("init", "-q");
await git("add", ".");
await git("commit", "-q", "-m", "The shop");
await writeFile(join(folder, "README.md"), "# Shop\n\nWith Apple Pay.\n");

const page = await openPage(
	{
		plugins: [...ours.map((name) => at(`../../../${name}/`)), TEST_MODEL_PROVIDER],
		leaveOut: ["onboarding"],
		as: owner,
		viewport: PHONE,
		colorScheme: "light",
	},
	context,
);
const { server } = page;
const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
const by = { kind: "person", person: page.as.person } as const;
const model = async (name: string, script: readonly string[]) =>
	({
		provider: await testModelProvider(server, { workspace: pi, by: page.as, name, script }, context),
		model: ids.model("faux-1"),
		thinking: "off",
	}) as const;
type Model = Awaited<ReturnType<typeof model>>;

const long = Array.from({ length: TURNS }, (_, turn) => {
	const drawn = turn % 10 === 4 ? ANSWERS[((turn / 10) % ANSWERS.length) | 0] : undefined;
	const shown = turn % 10 === 8 ? `The cart as it is now.\n\nAfter: \`${join(folder, "after.png")}\`` : undefined;
	const words = `Bug ${turn + 1} is fixed. The price now follows the count **at once**, also with a slow connection.\n\n- The test for it fails without the change.\n- \`src/cart.ts\` is two lines shorter.\n\n\`\`\`ts\nexport const total = (rows: readonly Row[]) => rows.reduce((sum, { price, count }) => sum + price * count, 0);\n\`\`\``;
	return [
		callsAnswer([
			{ tool: "read", args: { path: "src/cart.ts" } },
			{ tool: "bash", args: { command: "echo a line of a log" } },
		]),
		drawn ?? shown ?? words,
	];
}).flat();

const things = await server.host.root(async (ctx) => {
	const things = await ctx.get(Things, {});
	const plain = await model("Plain", ["Done. It is on main, and the tests pass."]);
	const place = async (kind: Parameters<typeof makeWorkspace>[1], name: string, input: object = {}) =>
		(await makeWorkspace(things, kind as typeof Project, { workspace: pi, name, input, by } as never, ctx)).workspace;
	const session = async (workspace: WorkspaceId, name: string, own: Model = plain) =>
		(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: { model: own }, by }, ctx)).workspace;
	const projects = [];
	for (const name of ["shop", "handbook", "infra"])
		projects.push(await place(Project, name, { folder, model: plain }));
	const many = [];
	for (let nth = 0; nth < 56; nth++)
		many.push(
			await session(
				projects[nth % 3] as WorkspaceId,
				`${["Fix", "Look at", "Polish", "Write up"][nth % 4]} the ${["cart", "receipts", "search page", "certificates", "onboarding"][nth % 5]} ${nth + 1}`,
			),
		);
	const shop = projects[0] as WorkspaceId;
	const coordinators = [];
	if (ours.includes("coordinator"))
		for (const name of ["The shop by Friday", "Plugins"])
			coordinators.push(await place(CoordinatedWorkspace as never, name, { goal: "All of it ready by Friday." }));
	const topics = [];
	if (ours.includes("tutor")) {
		const tutor = await place(TutorSpace as never, "Tutor");
		for (const name of ["System programming", "Physics", "German", "Chess"])
			topics.push(
				(await makeThing(things, TopicKind, { workspace: tutor, name, input: { full: true } as never, by }, ctx))
					.thing,
			);
	}
	return {
		pi,
		shop,
		many,
		coordinators,
		topics,
		short: await session(
			shop,
			"Cart drawer flickers",
			await model("Short", ["I looked at it.", REPORT, "It is on main now."]),
		),
		other: await session(shop, "Apple Pay in checkout", await model("Other", ["I looked.", REPORT, "Done."])),
		long: await session(shop, "Open bugs of the shop", await model("Long", long)),
		busy: await session(
			shop,
			"Roll out the new region",
			await model("Busy", [callAnswer("bash", { command: "sleep 3500" }), "Done."]),
		),
	};
}, context);

type Control = Awaited<ReturnType<typeof held>>;
const held = (id: WorkspaceId) =>
	server.host.root((ctx) => ctx.get(SessionControl, { session: sessionOf(id) }), context);
const control = <T>(id: WorkspaceId, fn: (of: Control, ctx: never) => Promise<T>) =>
	server.host.root(
		async (ctx) => fn(await ctx.get(SessionControl, { session: sessionOf(id) }), ctx as never),
		context,
	);
let said = 0;
const say = async (id: WorkspaceId, text: string, agent = false) => {
	const author = agent
		? ({ kind: "agent", session: sessionOf(things.other), name: "Apple Pay in checkout" } as const)
		: ({ ...by, name: "You" } as const);
	said += 1;
	await control(id, (of, ctx) => of.send({ text, author, requestId: `said-${said}`, whenBusy: "followUp" }, ctx));
};
const rests = async (id: WorkspaceId) => {
	while ((await control(id, (of, ctx) => of.answer({}, ctx))).state === "working")
		await new Promise((next) => setTimeout(next, 15));
};
for (const id of things.many) {
	await say(id, "Go on with it, and say when it is done.");
	await rests(id);
}
for (const id of [things.short, things.other])
	for (const text of ["The cart drawer flickers. Why?", "And now?", "Land it."]) {
		await say(id, text);
		await rests(id);
	}
for (let turn = 0; turn < TURNS; turn++) {
	const agent = turn % 5 === 3;
	await say(things.long, agent ? "The search page is done and on main." : `Go on with bug ${turn + 1}`, agent);
	await rests(things.long);
}
await say(things.busy, "Roll it out");
// Alfred, with a chat of `ALFRED_TURNS` answers: his model is Pi's default for new sessions when he is first called.
let alfred: WorkspaceId | undefined;
if (ours.includes("assistants") && process.env.ALFRED !== "none") {
	const turns = Number(process.env.ALFRED_TURNS ?? 40);
	const his = await model(
		"His",
		Array.from(
			{ length: turns },
			(_, nth) =>
				`Of course. Item ${nth + 1} is in hand: **the shop** has it, and I put a note in your diary.\n\n- It is due on Friday.\n- Nothing else waits on it.`,
		),
	);
	const defaults = await until(
		(await server.host.get(OneThing, { kind: SessionDefaultsKind.name }, context)).thing,
		(id) => id !== "",
		context,
	);
	alfred = await (await server.client(page.as, context)).root(async (ctx) => {
		const ref = await ctx.get(SessionDefaultsKind.contract, {
			workspace: pi,
			thing: ids.thing(defaults, SessionDefaultsKind),
		});
		await withTicks(ref, "edit")!.setFields({ model: his }, ctx);
		return (await (await ctx.get(MyAssistants, {})).call({ character: "alfred" }, ctx))
			.session as unknown as WorkspaceId;
	}, context);
	for (let turn = 0; turn < turns; turn++) {
		await say(alfred, `Please see to item ${turn + 1}.`);
		await rests(alfred);
	}
}

process.once("SIGTERM", async () => {
	await page.close(context).catch(() => undefined);
	await rm(folder, { recursive: true, force: true });
	process.exit(0);
});
await page.open("/");
const storage = JSON.parse(await page.browser.evaluate<string>("JSON.stringify(Object.entries(localStorage))"));
await page.browser.call("Page.navigate", { url: "about:blank" });
await writeFile(
	process.argv[2] ?? "/tmp/pi-much.json",
	JSON.stringify({ origin: page.origin, storage, ours, alfred, ...things }),
);
console.log("ready", page.origin);
