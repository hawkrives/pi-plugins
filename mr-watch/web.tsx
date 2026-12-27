// Under each task on the Tasks page: its MRs, and whether it is ready to finish.

import { Link, Stack } from "@earendil-works/elanor-react";
import { defineFacet, type IdOf, PI_WORKSPACE, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useHeld, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { LoadingStatus, Secondary } from "../shared/page.tsx";
import { TaskParts } from "../tasks/contract.web.ts";
import { MrWatchHome, MrWatchKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { mrWatchPlugin } from "./plugin.ts";

const READ = ["board"] as const;
const HOME_READ = ["thing"] as const;

export default defineFacet((_host, self) => {
	self.contribute(TaskParts, [{ part: mrWatchPlugin.id("merge-requests"), component: MergeRequests }]);
	self.contribute(Translations, messages.translations);
});

function MergeRequests({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const home = useHeld(MrWatchHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const watch = useThing(MrWatchKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof MrWatchKind>), READ);
	const failed = watch.kind === "failed" ? watch.error : home.kind === "failed" ? home.error : undefined;
	if (failed !== undefined) return <ErrorLine text={t("cannotLoad", failed)} />;
	// Whoever may not see them has no use for a line about them; a wait says so.
	if (home.kind === "unavailable" || watch.kind === "unavailable") return null;
	if (watch.kind !== "ready") return <LoadingStatus label={t("loading")} />;
	const board = watch.held.data.board;
	const rows = board.rows.filter((row) => row.session === session);
	const problems = board.problems.filter((problem) => problem.session === session);
	const ready = board.ready.includes(session);
	if (rows.length === 0 && problems.length === 0 && !ready) return null;
	return (
		<Stack align="stretch" data-mr-watch gap="xxSmall">
			{ready ? <div data-mr-watch-ready>{t("ready")}</div> : null}
			{rows.map((row) => (
				<div data-selectable key={row.url}>
					<Secondary>
						{`${row.repo}: `}
						<Link href={row.url} rel="noreferrer" target="_blank">
							{row.label}
						</Link>
						{` · ${[
							t(row.lifecycle),
							row.lifecycle === "open" ? t(row.pipeline) : "",
							row.conflict && row.lifecycle === "open" ? t("conflict") : "",
							row.held ? t("held") : "",
						]
							.filter((each) => each !== "")
							.join(", ")}`}
					</Secondary>
					<ErrorLine text={row.problem === "" ? undefined : t("cannotRead", row.problem)} />
				</div>
			))}
			{problems.map(({ repo, words }) => (
				<ErrorLine key={repo} text={`${repo}: ${t("cannotSearch", words)}`} />
			))}
		</Stack>
	);
}
