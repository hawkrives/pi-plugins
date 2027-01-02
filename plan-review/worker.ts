// The agents' tool to hand a plan over, and when to use it. Handing one over shows it to whoever has the session open.

import { type Ctx, defineFacet, forbidden, obj, type PiRoamPrincipal, withTicks } from "@earendil-works/pi-roam/v1";
import { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	inEffectAt,
	type SessionObjects,
	Shows,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { PlanReviewToolsKind, SUBMIT_TOOL, Submitted } from "./contract.ts";
import { planReviewPlugin } from "./plugin.ts";

type Here = SessionObjects["here"];

const GUIDE =
	"- Wrote a plan, spec or design that a person should agree to before you act on it? Put it in a document " +
	`(\`pi__markdown_documents__document__make\`), hand it over with \`${SUBMIT_TOOL}\`, and end your turn: their review ` +
	"is your next message. Don't show the document as well, or paste the plan into the chat.";

const INSTRUCTIONS = [
	"The person sees the document as it is when you submit it, comments on its parts, and approves it or asks for " +
		"changes. So give each phase a heading and each step an item of a list. Mermaid diagrams are drawn.",
	"The review comes as that person's message: a `<plan-review>` with the verdict, what they say of the whole plan " +
		"(`<overall>`), and a `<note>` for each comment, with the lines it is on (`lines`, of the version you submitted), their " +
		"text (`<quote>`), the words they picked in them, if any (`<selected>`), and what they say (`<text>`).",
	"`approved`: go ahead. `approved with notes`: go ahead, and apply every note as you go. `changes requested`: deal " +
		"with every note, change the same document (`pi__markdown_documents__document__edit`), and submit it again. They " +
		"then see what changed since their review.",
	"Don't wait or poll for the review: end your turn.",
].join("\n");

async function work(here: Here, ctx: Ctx<PiRoamPrincipal>) {
	const found = await inEffectAt(here, undefined, PlanReviewToolsKind, ctx);
	const granted = found === undefined ? undefined : withTicks(found, "work");
	if (granted === undefined) throw forbidden("plan-review: plan review is off here");
	return granted;
}

export default defineFacet((_host, self) => {
	thingHarness(self, PlanReviewToolsKind, (things) =>
		things.length === 0 ? {} : { prompt: [{ key: planReviewPlugin.id("guide"), tag: false, render: () => GUIDE }] },
	);
	thingTools(self, PlanReviewToolsKind, {
		description: "Plan review: hand a person a plan to comment on and approve, before you act on it.",
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [submit(here)],
	});
});

function submit(here: Here) {
	return defineTool({
		name: "submit",
		// A review goes to the main conversation.
		scope: "main",
		description:
			"Hands a document of your session (`document` from `pi__markdown_documents__document__make`) to the person for " +
			"review, as it is now, and shows it to them. Then end your turn: the review is your next message. After one that " +
			"asks for changes, edit the same document and submit it again. Answers `{ plan, name, round }`.",
		parameters: obj({ document: DocumentId }),
		structuredOutputSchema: Submitted,
		// What the transcript's card opens once the script that called it has ended.
		subject: (_args, outcome) => ({ ...(outcome?.details as object | undefined) }),
		execute: async (args, _api, context) => {
			const submitted = await chord(async (ctx) => {
				const made = await (await work(here, ctx)).submit(args, ctx);
				await (await ctx.get(Shows, {})).showPart({ part: planReviewPlugin.id("pane"), value: made.plan }, ctx);
				return made;
			}, context);
			return { ...answered(submitted), details: submitted };
		},
	});
}
