// Under each task on the Tasks page: its MRs, and whether it is ready to finish.

import { defineFacet, type IdOf, PI_WORKSPACE, type SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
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
	if (watch.kind !== "ready") return null;
	const { rows, ready, problems } = watch.held.data.board;
	return (
		<div data-mr-watch style={{ overflowWrap: "anywhere" }}>
			{ready.includes(session) ? <div data-mr-watch-ready>{t("ready")}</div> : null}
			{rows
				.filter((row) => row.session === session)
				.map((row) => (
					<div key={row.url}>
						{`${row.repo}: `}
						<a href={row.url} rel="noreferrer" target="_blank">
							{row.label}
						</a>
						<span>
							{` · ${[
								t(row.lifecycle),
								row.lifecycle === "open" ? t(row.pipeline) : "",
								row.conflict && row.lifecycle === "open" ? t("conflict") : "",
								row.held ? t("held") : "",
							]
								.filter((each) => each !== "")
								.join(", ")}`}
						</span>
						{row.problem === "" ? null : <div>{t("cannotRead", row.problem)}</div>}
					</div>
				))}
			{problems
				.filter((problem) => problem.session === session)
				.map((problem) => (
					<div key={problem.repo}>{`${problem.repo}: ${t("cannotSearch", problem.words)}`}</div>
				))}
		</div>
	);
}
