// The reader's page: the question a person answers, and beside a session what it may read because one said yes, with
// a button to end each.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	NotAvailable,
	type RequestFormProps,
	RowList,
	requestForm,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef } from "react";
import { LoadingStatus, PageColumn, Secondary } from "../shared/page.tsx";
import { type ReadAnswer, ReadRequest, type ReadRequestInput, SessionReads } from "./contract.ts";
import { ReadsPane } from "./contract.web.ts";
import { ReaderIcon } from "./icon.tsx";
import { messages } from "./messages.ts";

const READS = ["grants"] as const;
const LASTS = ["hour", "day", "ended"] as const;

export default defineFacet((_host, self) => {
	requestForm(self, ReadRequest, ReadForm);
	self.contribute(SessionParts, [
		sidePart({ token: ReadsPane, title: messages.message("title"), icon: ReaderIcon, component: Reads }),
	]);
	self.contribute(Translations, messages.translations);
});

function ReadForm({ input, canAnswer, pending, refreshing, answer }: RequestFormProps<ReadRequestInput, ReadAnswer>) {
	const { t } = useMessages(messages);
	const reply = (allow: boolean, lasts?: ReadAnswer["lasts"]) =>
		answer({ allow, session: input.session, ...(lasts === undefined ? {} : { lasts }) });
	return (
		<Stack align="stretch" data-session-reader-request gap="medium">
			<Secondary>{t("requestHolds")}</Secondary>
			{canAnswer || refreshing ? (
				<Stack direction="row" gap="small" wrap="wrap">
					{LASTS.map((lasts, at) => (
						<Button
							data-session-reader-allow={lasts}
							disabled={refreshing}
							hierarchy={at === 0 ? "primary" : "secondary"}
							key={lasts}
							onClick={() => reply(true, lasts)}
							pending={pending}
						>
							{t(lasts)}
						</Button>
					))}
					<Button disabled={pending || refreshing} hierarchy="tertiary" onClick={() => reply(false)}>
						{t("decline")}
					</Button>
				</Stack>
			) : null}
		</Stack>
	);
}

function Reads({ session }: SidePartProps<undefined>) {
	const reads = useHeld(SessionReads, { session }, READS);
	return (
		<PageColumn>
			{reads.kind === "failed" ? (
				<ErrorLine text={reads.error} />
			) : reads.kind === "unavailable" ? (
				<NotAvailable />
			) : reads.kind !== "ready" ? (
				<Loading />
			) : (
				<Grants held={reads.held} />
			)}
		</PageColumn>
	);
}

function Loading() {
	const { t } = useMessages(messages);
	return <LoadingStatus label={t("loading")} />;
}

type Held = Extract<ReturnType<typeof useHeld<typeof SessionReads, typeof READS>>, { kind: "ready" }>["held"];

function Grants({ held }: { readonly held: Held }) {
	const { t, locale } = useMessages(messages);
	const action = useAction(held);
	/** Takes the focus when a row goes. */
	const heading = useRef<HTMLHeadingElement>(null);
	const { grants } = held.data;
	const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
	return (
		<Stack align="stretch" gap="medium">
			<Heading level={2} ref={heading} tabIndex={-1}>
				{t("list")}
			</Heading>
			{grants.length === 0 ? <Secondary>{t("none")}</Secondary> : null}
			<RowList>
				{grants.map((grant) => (
					<Stack
						align="center"
						data-session-reader-grant={grant.name}
						direction="row"
						gap="small"
						key={grant.session}
					>
						<Stack align="stretch" gap="xxSmall" style={{ flex: 1, minInlineSize: 0 }}>
							<Text>{grant.name}</Text>
							<Secondary>
								{grant.until === 0
									? t("untilEnded", grant.by)
									: t("untilTime", time.format(grant.until), grant.by)}
							</Secondary>
						</Stack>
						<Button
							aria-label={t("endNamed", grant.name)}
							hierarchy="secondary"
							onClick={() => {
								void action.run((ctx) => held.plain.end({ target: grant.session }, ctx));
								heading.current?.focus();
							}}
							pending={action.pending}
						>
							{t("end")}
						</Button>
					</Stack>
				))}
			</RowList>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
