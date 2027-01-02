// A Pi with something of every app in it, for Home: a project at work, a topic with reviews due, sessions of every state, a document and a board.
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { type TopicId, TopicKind, TutorSpace } from "../../tutor/contract.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
type Server = Ctx<PiRoamPrincipal>;

/** `beside`: which of the plugins with rows of their own are on. */
export async function homeWorld({
	viewport,
	scheme = "light",
	beside = ["tutor", "worktrees"],
	studio = true,
}: {
	readonly viewport: Viewport;
	readonly scheme?: "light" | "dark";
	readonly beside?: readonly string[];
	readonly studio?: boolean;
}) {
	const top = await realpath(await mkdtemp(join(tmpdir(), "home-world-")));
	const plugins = [
		...(studio ? [process.env.HOME_STUDIO ?? at("../")] : []),
		...beside.map((name) => at(`../../${name}/`)),
		TEST_MODEL_PROVIDER,
	];
	const page = await openPage(
		{ plugins, leaveOut: ["onboarding"], as: owner, viewport, colorScheme: scheme },
		context,
	);
	const { browser, server } = page;
	const asServer = <T>(fn: (ctx: Server) => Promise<T>): Promise<T> => server.host.root(fn, context);
	const by = { kind: "person", person: page.as.person } as const;
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const model = async (name: string, script: readonly string[]) =>
		({
			provider: await testModelProvider(server, { workspace: pi, by: page.as, name, script }, context),
			model: ids.model("faux-1"),
			thinking: "off",
		}) as const;
	type Model = Awaited<ReturnType<typeof model>>;
	/** A session, last touched `ago`. */
	const session = (name: string, ago: number, own: Model, workspace: WorkspaceId = pi) =>
		asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const { workspace: made } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace, name, input: { model: own }, by },
				ctx,
			);
			await touched(made, ago);
			return made;
		});
	const touched = (row: WorkspaceId, ago: number) =>
		asServer(async (ctx) =>
			setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row, touchedAt: (Date.now() - ago) as never }, ctx),
		);
	const say = (to: WorkspaceId, text: string) =>
		asServer(async (ctx) =>
			(await ctx.get(SessionControl, { session: sessionOf(to) })).send(
				{ text, author: { ...by, name: "You" }, requestId: crypto.randomUUID() },
				ctx,
			),
		);
	const project = async (name: string, own: Model) => {
		const folder = join(top, name);
		await mkdir(folder);
		return asServer(async (ctx) => {
			const input = { folder, model: own } as never;
			return (await makeWorkspace(await ctx.get(Things, {}), Project, { workspace: pi, name, input, by }, ctx))
				.workspace;
		});
	};
	/** A topic whose answers were given `ago`: three days later its reviews are due. */
	const topic = async (name: string, ago: number, space: WorkspaceId) =>
		asServer(async (ctx) => {
			const input = { goal: "" };
			const { thing } = await makeThing(
				await ctx.get(Things, {}),
				TopicKind,
				{ workspace: space, name, input, by },
				ctx,
			);
			const teach = withTicks(
				await ctx.get(TopicKind.contract, { workspace: space, thing: thing as TopicId }),
				"teach",
			);
			if (teach === undefined) throw new Error("no teacher");
			const skills = ["Ownership", "Borrowing", "Lifetimes"];
			await teach.plan({ skills }, ctx);
			const now = Date.now;
			// Its clock is this process's.
			Date.now = () => now() - ago;
			try {
				for (const skill of skills)
					await teach.record(
						{
							...{ skill, purpose: "diagnostic", tests: 3, question: "?", answer: "!", grade: "correct" },
							...{ help: "none", why: "Right." },
						} as never,
						ctx,
					);
				await teach.place(ctx);
			} finally {
				Date.now = now;
			}
			return thing;
		});
	const space = () =>
		asServer(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						TutorSpace,
						{ workspace: pi, name: "Tutor", input: {}, by },
						ctx,
					)
				).workspace,
		);
	const thing = (kind: typeof DocumentKind | typeof BoardKind, name: string, workspace: WorkspaceId) =>
		asServer(async (ctx) => {
			const input = kind === DocumentKind ? { markdown: `# ${name}` } : {};
			return (
				await makeThing(
					await ctx.get(Things, {}),
					kind as typeof DocumentKind,
					{ workspace, name, input, by } as never,
					ctx,
				)
			).thing;
		});
	return {
		...{ page, browser, server, pi, model, session, touched, say, project, topic, space, thing },
		shot: async (name: string) => {
			if (process.env.HOME_SHOTS === undefined) return;
			await new Promise((resolve) => setTimeout(resolve, 900));
			await browser.screenshot(join(process.env.HOME_SHOTS, `${name}.png`));
		},
		close: async () => {
			await page.close(context).catch(() => undefined);
			await rm(top, { recursive: true, force: true });
		},
	};
}
export type HomeWorld = Awaited<ReturnType<typeof homeWorld>>;

/** Something of everything. */
export async function much(world: HomeWorld) {
	const { model, session, say, project, topic, space, thing, pi } = world;
	const fine = await model("Fine", ["Fine."]);
	const long = await model("Long", [callAnswer("bash", { command: "echo Comparing prices; sleep 600" }), "Done."]);
	const wonders = await model("Wonders", [
		callAnswer("codemode", {
			code: `return await tools.pi__things__workspace__ask({ question: "Which day suits you for the dentist, Tuesday or Thursday?", choices: ["Tuesday", "Thursday"], why: "" });`,
		}),
		"I asked.",
	]);
	const bakery = await project("bakery", long);
	const shop = await project("storefront", fine);
	const baking = await session("Order form on the phone", 0, long, bakery);
	const tutor = await space();
	const [due, going] = [
		await topic("Rust ownership", 3 * 24 * HOUR, tutor),
		await topic("Swedish verbs", 9 * HOUR, tutor),
	];
	const old = [];
	for (const [name, ago] of [
		["Compare standing desks", 5 * MINUTE],
		["Orphaned Chromium processes from test runs", 29 * MINUTE],
		["Plan the week in Lisbon", 6 * HOUR],
		["What does the lease say about pets", 9 * HOUR],
		["Rename the photos of the trip", 30 * HOUR],
	] as const)
		old.push(await session(name, ago, fine));
	const [notes, board] = [
		await thing(DocumentKind, "Lisbon packing list", pi),
		await thing(BoardKind, "Kitchen layout", pi),
	];
	const [works, asks] = [
		await session("Find a cheaper phone plan", 0, long),
		await session("Book the dentist", 0, wonders),
	];
	await say(baking, "Make the order form fit a phone.");
	await say(works, "Which plan is cheapest for me?");
	await say(asks, "Find me a time at the dentist.");
	return { bakery, shop, baking, tutor, due, going, old, notes, board, works, asks };
}
