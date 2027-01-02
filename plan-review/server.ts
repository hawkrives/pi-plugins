// Plans on the server: what an agent hands over, a person's notes, and the review sent to the session's agent as that
// person's message.

import {
	type Admission,
	type AdmitSelf,
	allow,
	BACKGROUND_CONTEXT,
	type Ctx,
	callerKeyOf,
	defineFacet,
	deny,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	callerKey,
	callerOfPrincipal,
	Gives,
	givesTo,
	ServerRuntime,
	SessionAccess,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { SAID_MAX, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { messages, PLAN_MAX, PlanReview, PlanReviewEntry, PlanReviewToolsKind } from "./contract.ts";
import { planReviewPlugin } from "./plugin.ts";
import { reviewOf, reviewText } from "./review.ts";
import { PlanStore, refused, serveStore } from "./store.ts";

type ServerCtx = Ctx<PiRoamPrincipal>;

const PRESENT: Admission<Record<string, never>> = allow({});
const NOT_HERE: Admission<never> = deny("plan-review: not present in this session", messages.message("notPresent"));

/** People who are in on the session, while they are. */
function admitPeople({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal, self: AdmitSelf) {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive(
		[answers],
		([given]): Admission<Record<string, never>> =>
			principal.kind === "person" && Object.hasOwn(given, session) ? PRESENT : NOT_HERE,
	);
}

/** Refused for a person who may not send to the session's agent. */
async function checkSends(session: SessionId, ctx: ServerCtx): Promise<void> {
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(ctx.principal!) });
	try {
		const answer = await until(access.answer, (now) => now !== undefined, ctx);
		if (answer?.ticks.includes("send") !== true) throw forbidden("plan-review: you may not send to this agent");
	} finally {
		access.release();
	}
}

export default defineFacet((host, self) => {
	serveStore(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(PlanStore, {})).clear({ session }, ctx);
	});

	thingServer(host, PlanReviewToolsKind, {
		implement: ({ caller, self }) => {
			const store = self.get(PlanStore, {});
			return {
				submit: async ({ document }, ctx) => {
					if (caller.kind !== "agent") throw forbidden("plan-review: only a session's agents hand plans over");
					const { session } = caller;
					// Read as the agents: they hand over only what they may read.
					const gives = await ctx.get(Gives, { workspace: session, callerKey: callerKeyOf(caller) });
					const given = (await until(gives.answers, () => true, ctx))[document];
					if (given?.depth !== 0) {
						throw refused("The plan has to be a document in your session: make one there without `workspace`.");
					}
					const found = await ctx.get(DocumentKind.contract, { workspace: session, thing: document });
					const readable = withTicks(found, "read");
					if (readable === undefined) throw forbidden("plan-review: you may not read this document");
					const text = (await readable.readText({}, ctx)).markdown.replace(/\r\n?/g, "\n");
					if (text.trim() === "") throw refused("The document is empty.");
					if (text.length > PLAN_MAX) throw refused(`A plan has at most ${PLAN_MAX} characters.`);
					return store.submit({ session, plan: document, name: given.name, text }, ctx);
				},
			};
		},
	});

	host.serve(
		PlanReview,
		({ session }, principal, _admitted, self) => {
			const store = self.get(PlanStore, {});
			const runtime = self.registry(ServerRuntime);
			// Nobody else is admitted.
			const person = principal.kind === "person" ? principal.person : "";
			const name = principal.kind === "person" ? principal.name : "";
			const plans = self.liveQuery(store.plans.of, { session }, { first: 200 });
			const notes = self.liveQuery(store.notes.of, { session, person }, { first: 1000 });
			return {
				plans: self.derive([plans], ([{ rows }]) => [...rows]),
				notes: self.derive([notes], ([{ rows }]) => [...rows]),
				text: (args, ctx) => store.text({ session, ...args }, ctx),
				add: (args, ctx) => store.add({ session, person, ...args }, ctx),
				edit: (args, ctx) => store.edit({ session, person, ...args }, ctx),
				remove: (args, ctx) => store.remove({ session, person, ...args }, ctx),
				send: async ({ plan, round, verdict, whole, seen }, ctx) => {
					await checkSends(session, ctx);
					const now = await store.read({ session, plan, person }, ctx);
					if (now.plan.round !== round)
						throw refused("The agent has handed over a newer version: look at it first.");
					if (now.plan.verdict !== "") throw refused(`${now.plan.by} reviewed this version already.`);
					const data = reviewOf(now.plan, { verdict, whole, notes: now.notes });
					const text = reviewText(data);
					if (text !== seen)
						throw refused("Your review changed in another window: look at it again, then send it.");
					if (text.length > SAID_MAX) throw refused("This review is too long to send at once: shorten it.");
					await runtime.value.host.root(async (root) => {
						const control = await root.get(SessionControl, { session });
						await control.send(
							{
								text,
								author: { kind: "person", person: person as never, name },
								entry: { kind: PlanReviewEntry.kind, data },
								// One review per round, so that a second try after a lost answer arrives once.
								requestId: `${planReviewPlugin.id("review")}:${plan}:${round}`,
								whenBusy: "followUp",
							},
							root,
						);
						const sent = now.notes.map(({ note }) => note);
						await store.settle({ session, plan, round, verdict, by: name, notes: sent }, root);
					}, BACKGROUND_CONTEXT);
					return null;
				},
			};
		},
		{ admit: admitPeople },
	);
});
