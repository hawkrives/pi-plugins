// The first chat after the app's start stood empty until all code colouring was loaded: a second on a Mac, more on a phone, in
// Safari above all. Pi leaves that for an idle moment within two seconds as a chat opens (`useWarmCodeColors`), and the first
// such moment is while the chat's words are still on their way from the server. So what has time gets a moment a while later
// here, when they are there to read, and still by the time it was given; what sets no time is as it was.
const LATER_MS = 1_500;

type Asks = typeof requestIdleCallback & { before?: typeof requestIdleCallback | undefined };

if (typeof window !== "undefined") {
	const now = window.requestIdleCallback as Asks | undefined;
	// Not our own from before a plugin was changed.
	const before = now !== undefined && "before" in now ? now.before : now;
	const none: IdleDeadline = { didTimeout: false, timeRemaining: () => 0 };
	const late = new Map<number, ReturnType<typeof setTimeout>>();
	const asks: Asks = (run, options) => {
		const { timeout = 0 } = options ?? {};
		if (before !== undefined && timeout <= LATER_MS) return before.call(window, run, options);
		// Below 0, where the browser's own numbers are not.
		const id = -1 - late.size;
		late.set(
			id,
			setTimeout(() => {
				if (before === undefined) run(none);
				else before.call(window, run, { timeout: Math.max(1, timeout - LATER_MS) });
			}, LATER_MS),
		);
		return id;
	};
	const cancel = window.cancelIdleCallback as typeof cancelIdleCallback | undefined;
	asks.before = before;
	window.requestIdleCallback = asks;
	window.cancelIdleCallback = (id) => (id < 0 ? clearTimeout(late.get(id)) : cancel?.call(window, id));
}
