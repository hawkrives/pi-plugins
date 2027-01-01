// Which checkout has which preview. A preview is a folder named after its port, so making the folder takes the port:
// two agents that start at once can't get the same one.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** One preview each: the limit is this machine's memory. Not 443, 8443 or 10000, which Tailscale can make public. */
export const PORTS = [8851, 8852, 8853] as const;

export type Slot = {
	readonly port: number;
	readonly dir: string;
	/** The checkout it shows; empty when its start was cut off before it was written. */
	readonly repository: string;
};

/** The previews there are, running or not. */
export function slots(root: string): Slot[] {
	if (!existsSync(root)) return [];
	return readdirSync(root)
		.filter((name) => /^\d+$/.test(name))
		.map((name) => {
			const dir = join(root, name);
			const file = join(dir, "repository");
			return { port: Number(name), dir, repository: existsSync(file) ? readFileSync(file, "utf8") : "" };
		});
}

/** Those whose checkout is gone, as after its task finished. */
export const abandoned = (root: string): Slot[] =>
	slots(root).filter(({ repository }) => repository !== "" && !existsSync(repository));

/** The preview of `repository`: the one it has, else a new one. Undefined when every port is taken. */
export function claim(root: string, repository: string): Slot | undefined {
	const own = slots(root).find((slot) => slot.repository === repository);
	if (own !== undefined) return own;
	mkdirSync(root, { recursive: true, mode: 0o700 });
	for (const port of PORTS) {
		const dir = join(root, String(port));
		try {
			mkdirSync(dir, { mode: 0o700 });
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
			throw error;
		}
		writeFileSync(join(dir, "repository"), repository);
		return { port, dir, repository };
	}
	return undefined;
}
