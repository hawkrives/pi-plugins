// A test reporter that fails the run when a test was skipped or left to do. In CI everything a test needs is there, so
// a skip means that something went missing.

import type { TestEvent } from "node:test/reporters";

export default async function* noSkips(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
	for await (const event of events) {
		if (event.type !== "test:pass" && event.type !== "test:fail") continue;
		const { name, file, skip, todo } = event.data;
		const why = skip ?? todo;
		if (why === undefined || why === false) continue;
		process.exitCode = 1;
		yield `✖ not run: ${name} (${file}): ${typeof why === "string" ? why : "no reason given"}\n`;
	}
}
