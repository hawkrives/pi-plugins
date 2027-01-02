// A chat as a person has it on a phone, for the row at its foot: a long answer with suggested replies, a microphone that
// hears a tone, and a command that goes on until it is stopped. Any of our plugins may be left out.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, uuidv7 } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
export const REPLIES = ["Yes, once each order", "Remind me after 3 hours", "Show me the mail it sends"];
const LAST = "ALERT_REMINDER_HOURS";
const ANSWER = `A stuck order is told of **once** now, then again after **3 hours** if it still is.

- **How it works:** the watchdog notes when it last told you in the \`Counter\` table there is, so the schema stays as it is and nothing has to be migrated. Once an order is through, its note goes.
- **How often it looks** hasn't changed: the log still has a line every 3 minutes, only the mails and Telegram are fewer.
- **Tests:** the first run sends one mail, the second none, and set back 4 hours it sends another. All of them pass.
- **Not run:** \`check:model\`, as Java isn't on this machine. The way of an order isn't touched, so CI will do that step.

To have it another number of hours, change \`${LAST}\` in \`src/ops/watchdog.ts\`.`;
const MIC = `(() => {
	const answer = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
	const ask = window.fetch.bind(window);
	window.fetch = async (url, how = {}) => {
		if (!String(url).includes("tung.dictation")) return ask(url, how);
		if (how.method === "POST") return answer({ kind: "written", text: "Make it two hours, please." });
		return answer(String(url).endsWith("/ready") ? { missing: null } : how.method === undefined ? null : {});
	};
	navigator.mediaDevices.getUserMedia = async () => {
		const sound = new AudioContext();
		const tone = new OscillatorNode(sound, { frequency: 180 });
		const loud = new GainNode(sound, { gain: 0 });
		const out = sound.createMediaStreamDestination();
		tone.connect(loud).connect(out);
		tone.start();
		let n = 0;
		setInterval(() => loud.gain.setTargetAtTime(Math.abs(Math.sin(++n * 0.9)) * 0.2, sound.currentTime, 0.02), 70);
		return out.stream;
	};
})()`;

/** `long`: with enough above the answer to scroll. */
export async function chat({
	beside = ["dictation", "replies", "worktrees", "selection"],
	viewport = PHONE,
	signal,
}: {
	beside?: readonly string[];
	viewport?: typeof PHONE;
	signal?: AbortSignal;
} = {}) {
	const page = await openPage(
		{
			plugins: [at("../"), ...beside.map((name) => at(`../../${name}/`)), TEST_MODEL_PROVIDER],
			leaveOut: ["onboarding"],
			as: owner,
			viewport,
			colorScheme: "light",
		},
		context,
	);
	let closed: Promise<unknown> | undefined;
	const close = () => {
		closed ??= page.close(context);
		return closed;
	};
	// A test that ran out of time leaves nothing running.
	signal?.addEventListener("abort", () => void close());
	const { browser, server } = page;
	const folder = mkdtempSync(join(tmpdir(), "chat-foot-"));
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", folder, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]);
	writeFileSync(join(folder, "README.md"), "# Shop\n");
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("commit", "-qm", "The shop");
	const session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const script = [
			JSON.stringify({ key: null, replies: REPLIES }),
			"It looks every 3 minutes, and sends a mail each time.\n\n".repeat(6),
			ANSWER,
			callAnswer("bash", { command: "sleep 60" }),
			"Two hours it is.",
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, ctx);
		const model = { provider, model: ids.model("faux-thinking"), thinking: "high" } as const;
		const by = { kind: "person", person: page.as.person } as const;
		const input = { folder, model };
		const { workspace: shop } = await makeWorkspace(things, Project, { workspace: pi, name: "shop", input, by }, ctx);
		const made = { workspace: shop, name: "Watchdog alert emails", input: { model }, by };
		return (await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace;
	}, context);
	const say = (text: string) =>
		server.host.root(
			async (ctx) =>
				(await ctx.get(AgentConversation, { session: sessionOf(session), conversation: ROOT_MAIN })).submit!(
					{ parts: [text], whenBusy: "steer", requestId: uuidv7() },
					ctx,
				),
			context,
			{ principal: page.as },
		);
	await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: MIC });
	await page.open(`/at/w/${session}?app=${CodingApp}`);
	await browser.wait(`document.querySelector("[data-main-foot] [data-message]") !== null`);
	const answers = async (text: string, n: number) => {
		await say(text);
		await browser.wait(
			`document.querySelectorAll("[data-transcript-answer-foot]").length === ${n} && document.querySelector('[data-studio-mood="working"]') === null`,
		);
	};
	await answers("How often does the watchdog write to me?", 1);
	await answers("And what if an order stays stuck?", 2);
	await answers("Agreed: one mail for each order, then remind me", 3);
	if (beside.includes("replies"))
		await browser.wait(`document.querySelectorAll("[data-tung-reply]").length === ${REPLIES.length}`);
	return { page, browser, session, say, close };
}
