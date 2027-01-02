// What New task starts from instead of the default branch: a pull or merge request by its link, or a branch of a picked
// repository. Whether to carry the branch on or only review it is the person's to say each time: nothing is preselected.

import { Button, Field, Input, Radio, Stack } from "@earendil-works/elanor-react";
import { ErrorLine, SearchField, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { LIST, LoadingStatus, SELECTABLE, Secondary } from "../shared/page.tsx";
import { revealed } from "../shared/revealed.ts";
import type { From, Request, TasksKind } from "./contract.ts";
import { messages } from "./messages.ts";

type Held = ThingViewProps<typeof TasksKind, readonly ["tasks", "settings"]>["held"];

/** One of a few, each a line of words; `value` `""`: none yet. */
function OneOf({
	label,
	options,
	value,
	onChange,
	mark,
}: {
	readonly label: string;
	readonly options: readonly { readonly value: string; readonly label: string; readonly note?: string }[];
	readonly value: string;
	readonly onChange: (value: string) => void;
	/** The choices' test hook. */
	readonly mark: `data-${string}`;
}) {
	return (
		<Radio.Group aria-label={label} onValueChange={(next) => onChange(String(next))} value={value}>
			<Stack align="stretch" gap="small">
				{options.map((option) => (
					// biome-ignore lint/a11y/noLabelWithoutControl: the radio is the control.
					<label key={option.value}>
						<Stack align="start" direction="row" gap="small">
							<Radio.Root {...{ [mark]: option.value }} value={option.value}>
								<Radio.Indicator />
							</Radio.Root>
							<span style={{ overflowWrap: "anywhere" }}>
								{option.label}
								{option.note === undefined ? null : <Secondary>{option.note}</Secondary>}
							</span>
						</Stack>
					</label>
				))}
			</Stack>
		</Radio.Group>
	);
}

/** `""`: not chosen yet. */
export type Way = "" | "carry" | "review";

function Ways({
	value,
	onChange,
	carry,
}: {
	readonly value: Way;
	readonly onChange: (way: Way) => void;
	/** What carrying on does to the branch. */
	readonly carry: string;
}) {
	const { t } = useMessages(messages);
	return (
		<OneOf
			label={t("way")}
			mark="data-tasks-way"
			onChange={(next) => onChange(next as Way)}
			options={[
				{ value: "carry", label: t("carryOn"), note: carry },
				{ value: "review", label: t("reviewOnly"), note: t("reviewNote") },
			]}
			value={value}
		/>
	);
}

/** The request to start from, as the person has it so far. */
export type Asked = {
	readonly link: string;
	readonly request?: Request | undefined;
	/** Which of its clones, once chosen among several. */
	readonly source: string;
	readonly way: Way;
};
export const NO_REQUEST: Asked = { link: "", source: "", way: "" };

/** What the request gives `create`; `null`: nothing was asked for; `undefined`: asked for, and not whole yet. */
export function requestStart({ link, request, source, way }: Asked): From | null | undefined {
	if (link.trim() === "") return null;
	const clone = request?.clones.find((each) => each.source === source);
	if (request === undefined || clone === undefined || clone.remote === "" || way === "") return undefined;
	const { url, branch, title, author } = request;
	const { remote } = clone;
	return {
		source,
		branch,
		remote,
		carryOn: way === "carry",
		url,
		title: title.slice(0, 300),
		author: author.slice(0, 100),
	};
}

export function FromRequest({
	held,
	asked,
	onChange,
}: {
	readonly held: Held;
	readonly asked: Asked;
	readonly onChange: (asked: Asked) => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const looking = useAction(held);
	const { link, request, source, way } = asked;
	/** The link as it is now: an answer for an earlier one is dropped, not written over what was typed since. */
	const typed = useRef(link);
	typed.current = link;
	const lookUp = async () => {
		if (link.trim() === "") return;
		const result = await looking.run((ctx) => manage!.lookUp({ url: link.trim() }, ctx));
		if (result.kind !== "done" || typed.current !== link) return;
		const [only, ...others] = result.value.clones;
		onChange({ link, request: result.value, source: others.length === 0 ? only!.source : "", way: "" });
	};
	const clone = request?.clones.find((each) => each.source === source);
	return (
		<details data-tasks-from-request>
			<summary>{t("fromRequest")}</summary>
			<Stack align="stretch" gap="small" style={{ paddingBlock: "var(--semantic-dimension-space-padding-medium)" }}>
				<Field.Root>
					<Field.Label>{t("link")}</Field.Label>
					<Input
						data-tasks-link
						onKeyDown={(event: { key: string }) => {
							if (event.key === "Enter") void lookUp();
						}}
						// Another link is another request.
						onValueChange={(value: string) => onChange({ ...NO_REQUEST, link: value })}
						value={link}
					/>
				</Field.Root>
				{link.trim() === "" || request !== undefined ? null : (
					<Stack direction="row">
						<Button data-tasks-look-up hierarchy="secondary" onClick={lookUp} pending={looking.pending}>
							{t("lookUp")}
						</Button>
					</Stack>
				)}
				<LoadingStatus label={looking.pending ? t("lookingUp") : undefined} />
				<ErrorLine text={looking.error} />
				{request === undefined ? null : (
					<Stack align="stretch" data-tasks-request gap="small">
						<div style={{ ...SELECTABLE, overflowWrap: "anywhere" }}>
							<strong>
								{request.label} · {t(request.state === "open" ? "openState" : request.state)}
							</strong>
							<div>{revealed(request.title)}</div>
							<Secondary>{t("byOn", request.author, request.branch)}</Secondary>
							{request.clones.length === 1 ? <Secondary>{source}</Secondary> : null}
						</div>
						{request.clones.length === 1 ? null : (
							<OneOf
								label={t("whichClone")}
								mark="data-tasks-clone"
								onChange={(value) => onChange({ ...asked, source: value })}
								options={request.clones.map((each) => ({ value: each.source, label: each.source }))}
								value={source}
							/>
						)}
						{clone?.remote === "" ? <ErrorLine text={t("noFork", request.head, clone.source)} /> : null}
						<Ways
							carry={request.author === request.me ? t("carryOwn") : t("carryTheirs", revealed(request.author))}
							onChange={(next) => onChange({ ...asked, way: next })}
							value={way}
						/>
					</Stack>
				)}
			</Stack>
		</details>
	);
}

/** Where one picked repository starts; `undefined`: the default branch. */
export type Chosen = { readonly branch: string; readonly remote: string; readonly way: Way };

export function StartsAt({
	held,
	source,
	name,
	chosen,
	onChange,
}: {
	readonly held: Held;
	readonly source: string;
	readonly name: string;
	readonly chosen: Chosen | undefined;
	readonly onChange: (chosen: Chosen | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const manage = held.can.manage;
	const listing = useAction(held);
	const [branches, setBranches] = useState<readonly { remote: string; branch: string }[]>();
	const [filter, setFilter] = useState("");
	const list = async () => {
		const result = await listing.run((ctx) => manage!.branches({ source }, ctx));
		if (result.kind === "done") setBranches(result.value);
	};
	const key = (each: { remote: string; branch: string }) => `${each.remote}/${each.branch}`;
	const value = chosen === undefined ? "" : key(chosen);
	const wanted = filter.toLowerCase();
	const shown = (branches ?? []).filter((each) => key(each) === value || key(each).toLowerCase().includes(wanted));
	return (
		<Stack align="stretch" data-tasks-starts={name} gap="small">
			<details
				onToggle={(event) => {
					// Fetched each time it opens: a colleague's new branch is there.
					if (event.currentTarget.open) void list();
				}}
			>
				<summary>{t("startsAt", name, chosen === undefined ? t("defaultBranch") : value)}</summary>
				<Stack
					align="stretch"
					gap="small"
					style={{ paddingBlock: "var(--semantic-dimension-space-padding-medium)" }}
				>
					<SearchField
						autoFocus={false}
						clearLabel={t("clearFilter")}
						onChange={setFilter}
						placeholder={t("filterBranches")}
						value={filter}
					/>
					<LoadingStatus label={listing.pending ? t("fetching") : undefined} />
					<ErrorLine text={listing.error} />
					<div style={LIST}>
						<OneOf
							label={t("startsAt", name, "")}
							mark="data-tasks-branch"
							onChange={(next) => {
								const found = branches?.find((each) => key(each) === next);
								onChange(found === undefined ? undefined : { ...found, way: "" });
							}}
							options={[
								{ value: "default", label: t("defaultBranch") },
								...shown.map((each) => ({ value: key(each), label: key(each) })),
							]}
							value={value === "" ? "default" : value}
						/>
					</div>
				</Stack>
			</details>
			{chosen === undefined ? null : (
				<Ways carry={t("carryOwn")} onChange={(way) => onChange({ ...chosen, way })} value={chosen.way} />
			)}
		</Stack>
	);
}
