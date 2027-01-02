// The texts people read.

import { sessionReaderPlugin } from "./plugin.ts";

export const messages = sessionReaderPlugin.messages({
	en: {
		title: "Session reader",
		tickUse: "Read other sessions, with a person's yes",
		requestTitle: "Let this agent read another session?",
		requestHolds:
			"It sees what was said there and what its tools answered, which may hold secrets. Whoever can read this session can then see what it read.",
		hour: "Allow for 1 hour",
		day: "Allow for 1 day",
		ended: "Allow until I end it",
		decline: "Decline",
		list: "What this session may read",
		none: "This session may read no other session.",
		untilEnded: (by: string) => `Until someone ends it. Allowed by ${by}.`,
		untilTime: (time: string, by: string) => `Until ${time}. Allowed by ${by}.`,
		end: "End",
		endNamed: (name: string) => `Stop reading ${name}`,
		loading: "Loading…",
	},
	de: {
		title: "Sitzungsleser",
		tickUse: "Andere Sitzungen lesen, wenn eine Person zustimmt",
		requestTitle: "Darf dieser Agent eine andere Sitzung lesen?",
		requestHolds:
			"Er sieht, was dort gesagt wurde und was die Werkzeuge antworteten, womöglich auch Geheimnisse. Wer diese Sitzung lesen kann, sieht dann auch das Gelesene.",
		hour: "Für 1 Stunde erlauben",
		day: "Für 1 Tag erlauben",
		ended: "Erlauben, bis ich es beende",
		decline: "Ablehnen",
		list: "Was diese Sitzung lesen darf",
		none: "Diese Sitzung darf keine andere Sitzung lesen.",
		untilEnded: (by: string) => `Bis es jemand beendet. Erlaubt von ${by}.`,
		untilTime: (time: string, by: string) => `Bis ${time}. Erlaubt von ${by}.`,
		end: "Beenden",
		endNamed: (name: string) => `${name} nicht mehr lesen`,
		loading: "Lädt…",
	},
});
