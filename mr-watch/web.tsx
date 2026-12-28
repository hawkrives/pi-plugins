// On the Tasks page: under each task its MRs and whether it is ready to finish, and below the tasks the MRs that sessions
// with no task watch.

import { Button, Heading, Link, Stack } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ErrorLine, useHeld, useLinks, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { LoadingStatus, Secondary } from "../shared/page.tsx";
import { PageParts, TaskParts } from "../tasks/contract.web.ts";
import { type Board, MrWatchHome, MrWatchKind, type Row } from "./contract.ts";
import { messages } from "./messages.ts";
import { mrWatchPlugin } from "./plugin.ts";

const READ = ["board"] as const;
const HOME_READ = ["thing"] as const;

export default defineFacet((_host, self) => {
	self.contribute(TaskParts, [{ part: mrWatchPlugin.id("merge-requests"), component: MergeRequests }]);
	self.contribute(PageParts, [{ part: mrWatchPlugin.id("others"), component: Others }]);
	self.contribute(Translations, messages.translations);
});

type Watched =
	| { readonly kind: "ready"; readonly board: Board }
	| { readonly kind: "failed"; readonly error: string | undefined }
	| { readonly kind: "waiting" }
	| { readonly kind: "unavailable" };

function useWatched(): Watched {
	const home = useHeld(MrWatchHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const watch = useThing(MrWatchKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof MrWatchKind>), READ);
	if (watch.kind === "failed") return { kind: "failed", error: watch.error };
	if (home.kind === "failed") return { kind: "failed", error: home.error };
	if (home.kind === "unavailable" || watch.kind === "unavailable") return { kind: "unavailable" };
	return watch.kind === "ready" ? { kind: "ready", board: watch.held.data.board } : { kind: "waiting" };
}

/** One watched MR: its repository in the task, when it was found there, and where it stands. */
function MergeRequest({ row }: { readonly row: Row }) {
	const { t } = useMessages(messages);
	const open = row.lifecycle === "open";
	const said = [
		t(row.lifecycle),
		open && !row.issue ? t(row.pipeline) : "",
		open && row.conflict ? t("conflict") : "",
		open && row.muted ? t("muted") : "",
		open && row.untilMerged ? t("waits") : "",
		row.held ? t("held") : "",
	];
	return (
		<div data-selectable>
			<Secondary>
				{row.repo === "" ? null : `${row.repo}: `}
				<Link href={row.url} rel="noreferrer" target="_blank">
					{row.label}
				</Link>
				{` · ${said.filter((each) => each !== "").join(", ")}`}
			</Secondary>
			<ErrorLine text={row.problem === "" ? undefined : t("cannotRead", row.problem)} />
		</div>
	);
}

function MergeRequests({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const watched = useWatched();
	if (watched.kind === "failed") return <ErrorLine text={t("cannotLoad", watched.error ?? "")} />;
	// Whoever may not see them has no use for a line about them; a wait says so.
	if (watched.kind === "unavailable") return null;
	if (watched.kind === "waiting") return <LoadingStatus label={t("loading")} />;
	const { board } = watched;
	const rows = board.rows.filter((row) => row.session === session);
	const problems = board.problems.filter((problem) => problem.session === session);
	const ready = board.ready.includes(session);
	if (rows.length === 0 && problems.length === 0 && !ready) return null;
	return (
		<Stack align="stretch" data-mr-watch gap="xxSmall">
			{ready ? <div data-mr-watch-ready>{t("ready")}</div> : null}
			{rows.map((row) => (
				<MergeRequest key={row.url} row={row} />
			))}
			{problems.map(({ repo, words }) => (
				<ErrorLine key={repo} text={`${repo}: ${t("cannotSearch", words)}`} />
			))}
		</Stack>
	);
}

/** The MRs watched by sessions that have no task. A wait or a failure is said under the tasks already. */
function Others({ tasks }: { readonly tasks: readonly SessionId[] }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const watched = useWatched();
	if (watched.kind === "failed" && tasks.length === 0) {
		return <ErrorLine text={t("cannotLoad", watched.error ?? "")} />;
	}
	if (watched.kind !== "ready") return null;
	const rows = watched.board.rows.filter((row) => !tasks.includes(row.session));
	if (rows.length === 0) return null;
	return (
		<Stack align="stretch" data-mr-watch-others gap="medium">
			<Heading level={2}>{t("others")}</Heading>
			{rows.map((row) => (
				<Stack align="center" direction="row" gap="small" key={`${row.session} ${row.url}`} wrap="wrap">
					<div style={{ flex: "1 1 12rem" }}>
						<MergeRequest row={row} />
					</div>
					<Button
						aria-label={t("openSessionOf", row.label)}
						hierarchy="tertiary"
						onClick={() =>
							links.open({ kind: "workspace", workspace: row.session }, { kind: "app", app: CodingApp })
						}
					>
						{t("openSession")}
					</Button>
				</Stack>
			))}
		</Stack>
	);
}
