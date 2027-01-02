// Pictures a person sent, seen: over the bubble of their words, where Pi shows a file's name alone. Pi marks a chip
// that names a picture, says which file it is to whoever it is dragged to, and shows it full screen on a press; so the
// chip is asked as a drag would, its picture is drawn, and a press on that is a press on the chip. A picture that can't
// be read leaves the chip as it was.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { createPortal, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { type CSSProperties, useEffect, useState } from "react";
import styles from "./pictures.module.css";

/** A sent chip that names a picture says it is there by this, which moves nothing (`pictures.module.css`). */
const HERE = "studio-picture-here";
const SEEN = "data-studio-pictured";

type FilesAt = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly path: string;
	readonly name: string;
};
type Found = FilesAt & {
	readonly key: string;
	readonly chip: HTMLElement;
	/** Where its message's pictures stand. */
	readonly shelf: HTMLElement;
};

/** An address and size once had: a message drawn again shows its pictures at once, in the room they take. */
type Had = { readonly url: string; readonly until: number; readonly width: number; readonly height: number };
const had = new Map<string, Had>();
/** Pi's addresses last an hour. */
const LASTS_MS = 50 * 60_000;

let count = 0;

export function Pictures() {
	const [found, setFound] = useState<readonly Found[]>([]);
	useEffect(() => {
		const came = ({ animationName, target }: AnimationEvent) => {
			if (!animationName.endsWith(HERE) || !(target instanceof HTMLElement)) return;
			const file = fileOf(target);
			const shelf = file === undefined ? undefined : shelfOver(target);
			if (file === undefined || shelf === undefined) return;
			setFound((before) => [
				...before.filter((each) => each.chip.isConnected && each.chip !== target),
				{ ...file, key: String(++count), chip: target, shelf },
			]);
		};
		document.addEventListener("animationstart", came);
		return () => document.removeEventListener("animationstart", came);
	}, []);
	return found.map((each) => createPortal(<Picture of={each} />, each.shelf, each.key));
}

/** The file a chip names, as the drag of it carries it. */
function fileOf(chip: HTMLElement): FilesAt | undefined {
	const data = new DataTransfer();
	chip.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
	const dragged = droppedMentions(data);
	const mention = dragged?.mentions[0];
	const subject = mention?.subject as { machine?: unknown; path?: unknown } | undefined;
	if (dragged === undefined || mention === undefined) return undefined;
	if (typeof subject?.machine !== "string" || typeof subject.path !== "string") return undefined;
	const name = mention.label.split(/[/\\]/).at(-1) ?? mention.label;
	return { workspace: dragged.from, machine: subject.machine as MachineId, path: subject.path, name };
}

/** The place over the bubble of the chip's message, made with its first picture. */
function shelfOver(chip: HTMLElement): HTMLElement | undefined {
	const bubble = chip.closest<HTMLElement>("[class*='message-module_bubble']");
	const said = chip.closest<HTMLElement>("[class*='_rows_said']");
	if (bubble === null || said === null || chip.closest("[data-transcript-user]") === null) return undefined;
	// Words beside the names of its files: without any, there is nothing for a bubble to hold.
	const names = [...said.querySelectorAll("[data-mention-look]")].map((each) => each.textContent ?? "");
	const words = names.reduce((rest, name) => rest.replace(name, ""), said.textContent ?? "").trim();
	bubble.toggleAttribute("data-studio-wordless", words === "");
	const before = bubble.previousElementSibling;
	if (before instanceof HTMLElement && before.hasAttribute("data-studio-shelf")) return before;
	const shelf = document.createElement("div");
	shelf.className = styles.shelf ?? "";
	shelf.setAttribute("data-studio-shelf", "");
	bubble.before(shelf);
	return shelf;
}

const shapeOf = ({ width, height }: Had): CSSProperties & Record<`--${string}`, string> => ({
	aspectRatio: `${width} / ${height}`,
	"--ratio": String(width / height),
	"--wide": `${width}px`,
});

const NOTHING = [] as const;

function Picture({ of: { workspace, machine, path, chip, name } }: { readonly of: Found }) {
	const key = `${machine}:${path}`;
	const [shown, setShown] = useState(() => {
		const last = had.get(key);
		return last !== undefined && last.until > Date.now() ? last : undefined;
	});
	const [url, setUrl] = useState(shown?.url);
	const [failed, setFailed] = useState(false);
	const hold = useHeld(Files, url === undefined && !failed ? { workspace, machine } : undefined, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	useEffect(() => {
		if (held === undefined || url !== undefined) return;
		let asked = true;
		void overlap((ctx) => held.plain.download({ path, lasts: "hour" }, ctx)).then((reply) => {
			if (!asked) return;
			if (reply.kind === "done") setUrl(reply.value.url);
			else setFailed(true);
		});
		return () => {
			asked = false;
		};
	}, [held, overlap, path, url]);
	// The chip steps back once its picture is there to see, for the eye and the Tab key alone: a copy still has it.
	const there = shown !== undefined && !failed;
	useEffect(() => {
		if (!there) return;
		chip.setAttribute(SEEN, "");
		chip.tabIndex = -1;
		return () => {
			chip.removeAttribute(SEEN);
			chip.removeAttribute("tabindex");
		};
	}, [there, chip]);
	if (url === undefined || failed) return null;
	return (
		<button
			className={styles.picture}
			data-studio-picture={there ? "" : "loading"}
			onClick={() => chip.click()}
			// Its shape before it is drawn, and no larger than it is.
			style={shown === undefined ? undefined : shapeOf(shown)}
			title={name}
			type="button"
		>
			<img
				alt={name}
				decoding="async"
				onError={() => {
					had.delete(key);
					setFailed(true);
				}}
				onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
					const now = { url, until: Date.now() + LASTS_MS, width, height };
					had.set(key, now);
					setShown(now);
				}}
				src={url}
			/>
		</button>
	);
}
