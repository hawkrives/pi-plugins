// A value one part of the page finds out and others show, there for as long as the page is open.
import { useSyncExternalStore } from "react";

export class Shared<T> {
	#now: T;
	readonly #watchers = new Set<() => void>();

	constructor(first: T) {
		this.#now = first;
	}

	get now(): T {
		return this.#now;
	}

	set(next: T): void {
		if (next === this.#now) return;
		this.#now = next;
		for (const watcher of this.#watchers) watcher();
	}

	use(): T {
		return useSyncExternalStore(this.#watch, () => this.#now);
	}

	readonly #watch = (watcher: () => void) => {
		this.#watchers.add(watcher);
		return () => this.#watchers.delete(watcher);
	};
}
