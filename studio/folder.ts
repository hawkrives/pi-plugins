// A shell names its terminal by who, where and in which folder ("tung@mac: ~/work/shop"), all of them alike but for
// their end. The folder is the name.

/** The folder a shell's own title ends in, with the number Pi tells two alike apart by; `undefined` for any other name. */
export function folderIn(name: string): string | undefined {
	const [, path, number = ""] = /^[^\s@:]+@[^\s:]+:\s*(\S.*?)( · \d+)?$/u.exec(name) ?? [];
	if (path === undefined) return undefined;
	const folder = path.split("/").findLast((part) => part !== "");
	return `${folder ?? "/"}${number}`;
}
