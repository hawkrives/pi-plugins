// When an alert goes and what it says. Plain functions of the time given to them.

import type { Settings } from "./contract.ts";

export type Kind = "question" | "approval" | "request" | "failed" | "finished";

/** Something that may be alerted: a request (`key` its id) or a session's run that ended. */
export type Item = {
	readonly key: string;
	readonly kind: Kind;
	/** `""`: it belongs to no session. */
	readonly session: string;
	/** The workspace whose Inbox shows it. */
	readonly place: string;
	readonly since: number;
};

export const isRequest = ({ kind }: Item) => kind !== "failed" && kind !== "finished";

/** A request type's kind: its words and its input never leave. */
export function kindOf(type: string): "question" | "approval" | "request" {
	if (type === "pi.things.question") return "question";
	if (type.startsWith("pi.things.") || type.startsWith("natsume.tasks.")) return "approval";
	return "request";
}

/** Whether `now` is in the quiet hours, which may run past midnight. */
export function quietAt({ on, from, to, zone }: Settings["quiet"], now: number): boolean {
	if (!on || from === to) return false;
	const format: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
	let time: string;
	try {
		time = new Intl.DateTimeFormat("en-GB", { ...format, timeZone: zone }).format(now);
	} catch {
		time = new Intl.DateTimeFormat("en-GB", { ...format, timeZone: "UTC" }).format(now);
	}
	return from < to ? time >= from && time < to : time >= from || time < to;
}

/**
 * What to send now of `items`: nothing until one has waited its delay, then it with those that have waited half of it,
 * so that things arriving together make one alert and one answered at once makes none.
 */
export function due(items: readonly Item[], delaySeconds: number, now: number): Item[] {
	const delay = delaySeconds * 1000;
	if (!items.some(({ since }) => now - since >= delay)) return [];
	return items.filter(({ since }) => now - since >= delay / 2);
}

export type Words = { readonly title: string; readonly body: string; readonly path: string };

const ONE: Record<Kind, string> = {
	question: "A question is waiting",
	approval: "An approval is waiting",
	request: "A request is waiting",
	failed: "The session failed",
	finished: "The run finished",
};
const MANY: Record<Kind, [string, string]> = {
	question: ["question", "questions"],
	approval: ["approval", "approvals"],
	request: ["request", "requests"],
	failed: ["failed session", "failed sessions"],
	finished: ["finished run", "finished runs"],
};

const sessionPath = (session: string) => `/at/w/${session}`;
const inboxPath = (place: string) => `/at/w/${place}/-/~inbox`;

/** The alert for `items` (at least one). `name` is the one session's name, `""` when it may not be shown. */
export function words(items: readonly Item[], name: string): Words {
	const [first] = items as [Item, ...Item[]];
	const oneSession = first.session !== "" && items.every(({ session }) => session === first.session);
	const request = items.find(isRequest);
	const path = oneSession
		? sessionPath(first.session)
		: request !== undefined
			? inboxPath(request.session || request.place)
			: "/";
	const title = oneSession ? name || "A session" : "Pi";
	if (items.length === 1) return { title, body: ONE[first.kind], path };
	const kinds = (Object.keys(MANY) as Kind[])
		.map((kind) => [kind, items.filter((item) => item.kind === kind).length] as const)
		.filter(([, count]) => count > 0)
		.map(([kind, count]) => `${count} ${MANY[kind][count === 1 ? 0 : 1]}`);
	return { title, body: kinds.join(", "), path };
}
