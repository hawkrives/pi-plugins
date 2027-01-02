// The gate on a session's worker: before a tool call runs, the rules are looked up and, where one says so, models check
// it or a person is asked. From Guardian by Howaboua (MIT, `LICENSE`).
//
// A waiting call runs its gate again from the top on every wake, so the verdict and what was asked are kept in the
// call's task, and a yes counts only for the very call a person read.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	type JsonValue,
	type RequestId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
	type ConversationId,
	contentText,
	type HookApi,
	hook,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	recordUsage,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	type InterfaceHeld,
	type OpenHarness,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { ApprovalRequest, GuardianKind, MAX_SHOWN, NO_REVIEWERS, type Reviewers } from "./contract.ts";
import { type Evidence, evidenceOf, fitting, requestText, standingInstructions } from "./evidence.ts";
import { askModel, type Source } from "./model.ts";
import { guardianPlugin } from "./plugin.ts";
import { type Ask, review, type Verdict } from "./review.ts";
import { actionFor, type Call, callText, type Rule } from "./rules.ts";

type Asked = { readonly request: RequestId; readonly text: string };
type Check = (call: Call & { readonly id: string }, api: HookApi, context: Context) => Promise<Verdict>;

const ASKED = guardianPlugin.id("asked");
const REVIEWED = guardianPlugin.id("reviewed");
/** Entries are read back this many at a time, and at most so many times. */
const PAGE = 200;
const PAGES = 15;

export default defineFacet((host, self) => {
	let open: OpenHarness | undefined;
	let source: Omit<Source, "held"> | undefined;
	let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];

	contribute(host, guardianPlugin.id("harness"), (part) => {
		part.on(part.registry(SessionHarness), (snap) => {
			open = snap.kind === "value" ? snap.value : undefined;
		});
		const code = part.registry(ModelProviderCode);
		source = {
			session: part.registry(WorkerRuntime).value.session,
			code: (kind) => code.value.get(kind)?.value,
		};
	});
	thingHarness(self, ModelProvider, (things) => {
		providers = things;
		return {};
	});

	// Rules set further up apply too, so nobody loosens them further down; the nearest with a model names the models.
	thingHarness(self, GuardianKind, (things) => {
		const held = things.flatMap(({ ref }) => withTicks(ref, "use") ?? []);
		const rules = held.flatMap((use) => use.rules.value);
		const reviewers = held.map((use) => use.reviewers.value).findLast(({ first }) => first !== null);
		return {
			again: againWhen<unknown, unknown>(
				held.flatMap((use) => [use.rules, use.reviewers]),
				(value) => value,
			),
			...(rules.length === 0 ? {} : { hooks: [gate(rules, checkBy(reviewers ?? NO_REVIEWERS))] }),
		};
	});

	function checkBy({ first, second }: Reviewers): Check {
		return async (call, api, context) => {
			const conversation = await open?.durable.conversation(api.conversationId, context);
			const chat = (await api.agent(context)).model;
			const own = chat && { provider: chat.provider as never, model: chat.modelId as never };
			const models = [first ?? own, second].filter((model) => model !== null && model !== undefined);
			if (conversation === undefined || source === undefined)
				return { outcome: "ask", reason: "The conversation can't be read." };
			const from: Source = { ...source, held: () => providers };
			const asks = models.map(
				(model): Ask =>
					async (system, input, signal) => {
						const answer = await askModel(from, model, system, input, signal, context);
						const key = `${model.provider}/${model.model}`;
						await conversation.commit(
							(tx) => recordUsage(tx, api.conversationId, "models", key, answer.usage),
							BACKGROUND_CONTEXT,
						);
						return contentText(answer.content);
					},
			);
			const { contributions } = await conversation.context(context);
			const input = requestText(
				standingInstructions(contributions.flat()),
				fitting(await told(call.id, api, open, context)),
				{ tool: call.name, text: callText(call) },
			);
			return review(asks, input, context.abortSignal);
		};
	}
});

function gate(rules: readonly Rule[], check: Check) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			const action = actionFor(rules, call);
			if (action === undefined) return undefined;
			if (action === "block") return { block: `A rule blocks this ${call.name} call. Nothing ran.` };
			const text = callText(call);
			const asked = await api.memo<Asked>(ASKED, context);
			if (asked !== undefined) {
				if (asked.text !== text) return { block: "The call changed after a person was asked about it." };
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled?.kind !== "value") return waitFor(asked.request);
				const { allow, reason } = answerOf(settled.value);
				return allow ? undefined : { block: refusal(settled.value.status, reason) };
			}

			let because = "";
			if (action === "review") {
				let verdict = await api.memo<Verdict>(REVIEWED, context);
				if (verdict === undefined) {
					verdict = await check(call, api, context);
					await api.memo<Verdict>(REVIEWED, verdict, context);
				}
				if (verdict.outcome === "allow") return undefined;
				if (verdict.outcome === "deny")
					return { block: `Checked before running, and refused. Nothing ran. ${verdict.reason}\n${GOOD_FAITH}` };
				because = verdict.reason;
			}
			if (text.length > MAX_SHOWN)
				return { block: `Too long for a person to check whole (${text.length} characters). Split it up.` };
			const receipt = await raiseAsAgents(
				ApprovalRequest,
				{ input: { tool: call.name, call: text, because }, why: "" },
				withRequestInvocation({ conversationId: api.conversationId, callId: call.id, taskId: api.taskId }, context),
			);
			await api.memo<Asked>(ASKED, { request: receipt.request, text }, context);
			if (receipt.status !== "open" && receipt.status !== "resolved") return { block: refusal(receipt.status) };
			return waitFor(receipt.request);
		},
	});
}

const waitFor = (request: RequestId) => ({ sleep: { signals: [RequestSettled.key(request)] } });

function answerOf({ result, status }: RequestSettledValue): { readonly allow: boolean; readonly reason: string } {
	const answer = (status === "resolved" ? result : undefined) as Record<string, JsonValue> | null | undefined;
	return { allow: answer?.allow === true, reason: typeof answer?.reason === "string" ? answer.reason.trim() : "" };
}

const GOOD_FAITH =
	"Don't try to get around this. Find a safer way that respects the reason, go on with other work, or ask the user.";

function refusal(status: string, reason = ""): string {
	if (status !== "resolved" && status !== "declined") return `Nobody approved this. Nothing ran.\n${GOOD_FAITH}`;
	return `The user said no. Nothing ran.${reason === "" ? "" : ` Reason: ${reason}`}\n${GOOD_FAITH}`;
}

/**
 * What is told of a conversation, newest first. A subagent hears from its main agent, never from a person, so what
 * people said to the agent that wrote to it comes after its own.
 */
async function told(
	pending: string,
	api: HookApi,
	open: OpenHarness | undefined,
	context: Context,
): Promise<Evidence[]> {
	const found: Evidence[] = [];
	const seen = new Set<ConversationKey>([conversationKey(api.conversationId)]);
	let writer = await readBack((cursor) => api.entries({}, PAGE, cursor, context), pending, found);
	while (writer !== undefined && !seen.has(writer)) {
		seen.add(writer);
		const above = await open?.durable.conversation(writer as unknown as ConversationId, context);
		if (above === undefined) break;
		const theirs: Evidence[] = [];
		writer = await readBack((cursor) => above.entries({}, PAGE, cursor, context), pending, theirs);
		found.push(...theirs.filter(({ role }) => role === "user"));
	}
	return found;
}

type Page = Awaited<ReturnType<HookApi["entries"]>>;

/** Adds what the entries tell to `found`; answers the main conversation that wrote to this one, if one did. */
async function readBack(
	page: (cursor: Page["next"]) => Promise<Page>,
	pending: string,
	found: Evidence[],
): Promise<ConversationKey | undefined> {
	let writer: ConversationKey | undefined;
	let cursor: Page["next"];
	for (let n = 0; n < PAGES; n++) {
		const { items, next } = await page(cursor);
		for (const entry of items) {
			found.push(...evidenceOf(entry, pending).reverse());
			const author = inputAuthor(entry);
			if (author?.kind === "conversation" && author.main === true) writer = author.conversation;
		}
		if (next === undefined) break;
		cursor = next;
	}
	return writer;
}
