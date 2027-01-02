// What a person may do to the one shown: comment, approve, and merge. Each says what it will do before it does it.

import { Button, Field, Stack, TextArea } from "@earendil-works/elanor-react";
import {
	ConfirmSheet,
	ErrorLine,
	PickRow,
	plugin,
	RowList,
	SheetFrame,
	useAction,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { Secondary } from "../shared/page.tsx";
import { COMMENT_MAX, type Item, type MergeWay } from "./contract.ts";
import { messages } from "./messages.ts";
import { pullsPlugin } from "./plugin.ts";
import type { Reader } from "./reader.ts";

type Pull = NonNullable<Item["pull"]>;

/** The comment being written on each. Pi draws a session anew when its page turns narrow or wide. */
const Writing = plugin(pullsPlugin.name).pageSlot<string>("comment", { initial: "" });

type SheetProps = {
	readonly item: Item;
	readonly reader: Reader;
	readonly onClose: () => void;
	readonly onDone: () => void;
};

/** The buttons for what the person may do. `title`: where the focus goes when a button goes away once pressed. */
export function Acts({
	item,
	reader,
	title,
	standing,
	onDone,
}: {
	readonly item: Item;
	readonly reader: Reader;
	readonly title: RefObject<HTMLElement | null>;
	/** Where `pull` stands, for the question before a merge. */
	readonly standing: (pull: Pull) => ReactNode;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	// As it was when the button was pressed: what is approved or merged is what the person saw.
	const [asked, setAsked] = useState<{ readonly act: "comment" | "approve" | "merge"; readonly item: Item }>();
	const done = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new reading can take the pressed button away.
	useEffect(() => {
		if (!done.current) return;
		done.current = false;
		if (document.activeElement === document.body) title.current?.focus();
	}, [item]);
	const { pull } = item;
	const buttons = [
		...(item.mayComment ? (["comment"] as const) : []),
		...(pull?.mayApprove === true ? (["approve"] as const) : []),
		...(pull !== undefined && pull.ways.length > 0 ? (["merge"] as const) : []),
	];
	const sheet = {
		reader,
		onClose: () => setAsked(undefined),
		onDone: () => {
			done.current = true;
			onDone();
		},
	};
	return (
		<>
			{buttons.map((act) => (
				<Button
					data-pulls-act={act}
					density="compact"
					disabled={act === "merge" && pull?.merging === "blocked"}
					hierarchy="secondary"
					key={act}
					onClick={() => setAsked({ act, item })}
				>
					{t(act)}
				</Button>
			))}
			{asked?.act === "comment" ? <CommentSheet item={asked.item} {...sheet} /> : null}
			{asked?.act === "approve" && asked.item.pull !== undefined ? (
				<ApproveSheet item={asked.item} pull={asked.item.pull} {...sheet} />
			) : null}
			{asked?.act === "merge" && asked.item.pull !== undefined ? (
				<MergeSheet item={asked.item} pull={asked.item.pull} {...sheet}>
					{standing(asked.item.pull)}
				</MergeSheet>
			) : null}
		</>
	);
}

function CommentSheet({ item, reader, onClose, onDone }: SheetProps) {
	const { t } = useMessages(messages);
	const sending = useAction(reader);
	const [body, setBody] = usePageSlot(Writing, item.url);
	const send = async () => {
		const result = await sending.run((ctx) => reader.comment({ url: item.url, body }, ctx));
		if (result.kind !== "done") return;
		setBody("");
		onDone();
		onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={t("commentOn", item.label)}>
			<Stack align="stretch" data-pulls-commenting gap="medium">
				<Field.Root>
					<Field.Label>{t("commentText")}</Field.Label>
					<TextArea
						data-pulls-comment
						maxLength={COMMENT_MAX}
						onValueChange={(value: string) => setBody(value)}
						rows={6}
						value={body}
					/>
				</Field.Root>
				<Secondary>{t("commentHint", item.forge, item.me)}</Secondary>
				{item.forge === "gitlab" && /^\s*\/\w/m.test(body) ? <Secondary>{t("quickActions")}</Secondary> : null}
				<Stack direction="row" gap="small">
					<Button data-pulls-comment-it disabled={body.trim() === ""} onClick={send} pending={sending.pending}>
						{t("comment")}
					</Button>
					<Button disabled={sending.pending} hierarchy="tertiary" onClick={onClose}>
						{t("cancel")}
					</Button>
				</Stack>
				<ErrorLine text={sending.error} />
				{sending.error === undefined ? null : <Secondary>{t("commentTwice")}</Secondary>}
			</Stack>
		</SheetFrame>
	);
}

/** A commit as people name it. */
const short = (commit: string) => commit.slice(0, 8);

function ApproveSheet({ item, pull, reader, onClose, onDone }: SheetProps & { readonly pull: Pull }) {
	const { t } = useMessages(messages);
	return (
		<ConfirmSheet
			act={t("approve")}
			danger={false}
			data={{ "data-pulls-approving": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				await reader.approve({ url: item.url, head: pull.head }, ctx);
				onDone();
			}}
			text={t("approveText", item.forge, item.me, short(pull.head))}
			title={t("approveTitle", item.label)}
		/>
	);
}

function MergeSheet({
	item,
	pull,
	reader,
	onClose,
	onDone,
	children,
}: SheetProps & { readonly pull: Pull; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const [way, setWay] = useState<MergeWay>(pull.ways[0]!);
	const text = [
		t(`mergeText_${way}`, pull.from, pull.into),
		t("mergeAs", item.forge, item.me, short(pull.head)),
		...(pull.deletes ? [t("mergeDeletes", pull.from)] : []),
	];
	return (
		<ConfirmSheet
			act={t("merge")}
			danger={false}
			data={{ "data-pulls-merging": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				await reader.merge({ url: item.url, head: pull.head, way }, ctx);
				onDone();
			}}
			text={text.join(" ")}
			title={t("mergeTitle", item.label)}
		>
			{children}
			{pull.ways.length > 1 ? (
				<RowList>
					<PickRow
						data={{ "data-pulls-way": "" }}
						label={t("way")}
						onPick={setWay}
						options={pull.ways.map((value) => ({ value, label: t(`way_${value}`) }))}
						presentation="dropdown"
						value={way}
					/>
				</RowList>
			) : null}
		</ConfirmSheet>
	);
}
