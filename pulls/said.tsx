// What people wrote: a description, a comment, a review, or a thread on a line.

import { githubTags } from "@earendil-works/elanor-markdown/core";
import { imageLinks, Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton } from "@earendil-works/elanor-react";
import { ChatBubbleIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useMemo } from "react";
import { SELECTABLE, Secondary } from "../shared/page.tsx";
import { addressIn } from "./address.ts";
import type { Entry, Note } from "./contract.ts";
import { messages } from "./messages.ts";
import type { Pick } from "./picked.ts";
import styles from "./pulls.module.css";

/** A time as its reader writes times. */
export function useWhen(): (at: number) => string {
	const { locale } = useMessages(messages);
	return useMemo(() => {
		const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
		return (at) => (at === 0 ? "" : format.format(at));
	}, [locale]);
}

/** Markdown of a forge. Pi's pages load no pictures from elsewhere, so a picture is a link to it. */
export function Written({ text, home }: { readonly text: string; readonly home: string }) {
	const address = useCallback(
		(link: string, _kind: "link" | "image", usual: string | null) => addressIn(home, link) ?? usual,
		[home],
	);
	return (
		<div className={styles.written} data-selectable style={SELECTABLE}>
			<Markdown allowedTags={githubTags} components={imageLinks} text={text} urlTransform={address} />
		</div>
	);
}

type SaidProps = {
	readonly entry: Entry;
	readonly home: string;
	/** Sends the comment to the agent; none: the reader may not. */
	readonly onPick: ((pick: Pick) => void) | undefined;
	/** Shows the file a thread is on. */
	readonly onPlace?: ((path: string) => void) | undefined;
};

export function Said({ entry, home, onPick, onPlace }: SaidProps) {
	const { t } = useMessages(messages);
	const { path, line = 0 } = entry;
	const comment = (note: Note, head: string) => (
		<Comment head={head} home={home} note={note} onPick={onPick} where={path && t("place", path, line)} />
	);
	const whole = (
		<div className={styles.thread}>
			{comment(entry, t(`said_${entry.kind}`, entry.author))}
			{entry.replies.map((reply) => (
				<div key={reply.url || `${reply.author}${reply.at}`}>{comment(reply, reply.author)}</div>
			))}
		</div>
	);
	const where =
		path === undefined ? null : onPlace === undefined ? (
			<Secondary>{t("place", path, line)}</Secondary>
		) : (
			<Button data-pulls-place density="compact" hierarchy="tertiary" onClick={() => onPlace(path)}>
				<span className={styles.path}>{t("place", path, line)}</span>
			</Button>
		);
	const stands = [
		entry.resolved === undefined ? "" : t(entry.resolved ? "resolved" : "unresolved"),
		entry.outdated === true ? t("outdated") : "",
	].filter((each) => each !== "");
	const about: ReactNode = (
		<>
			{where}
			{stands.length === 0 ? null : <Secondary>{stands.join(" · ")}</Secondary>}
		</>
	);
	if (entry.resolved !== true) {
		return (
			<div className={styles.entry} data-pulls-entry={entry.kind}>
				{about}
				{whole}
			</div>
		);
	}
	// Settled: out of the way, but there.
	return (
		<div className={styles.entry} data-pulls-entry={entry.kind}>
			{where}
			<details>
				<summary className={styles.fold}>{`${stands.join(" · ")} · ${entry.author}`}</summary>
				{whole}
			</details>
		</div>
	);
}

function Comment({
	note,
	head,
	home,
	where,
	onPick,
}: {
	readonly note: Note;
	readonly head: string;
	readonly home: string;
	readonly where: string | undefined;
	readonly onPick: ((pick: Pick) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const when = useWhen();
	const at = [t("commentBy", note.author), where].filter((each) => each !== undefined).join(", ");
	return (
		<div data-pulls-at={at} data-pulls-url={note.url}>
			<div className={styles.by}>
				<strong>{head}</strong>
				<Secondary>{when(note.at)}</Secondary>
				{onPick === undefined || note.body === "" ? null : (
					<IconButton
						aria-label={t("sendSaid", note.author)}
						className={styles.end}
						data-pulls-send-said
						density="compact"
						hierarchy="tertiary"
						onClick={() => onPick({ at, link: note.url, text: note.body })}
						title={t("send")}
					>
						<ChatBubbleIcon />
					</IconButton>
				)}
			</div>
			{note.body === "" ? null : <Written home={home} text={note.body} />}
		</div>
	);
}
