// The page facet: follows the session shown, finds its folders, and tints the page in their colour.

import {
	defineFacet,
	type IdOf,
	lastName,
	PI_WORKSPACE,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { pageHold, useHeld, useThing, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useLayoutEffect } from "react";
import { TasksHome, TasksKind } from "../tasks/contract.ts";
import { hueOf, huesOf } from "./hue.ts";
import { tint, tintRules } from "./tint.ts";

const INFO_READ = ["info"] as const;
const HOME_READ = ["thing"] as const;
const TASKS_READ = ["tasks"] as const;
const NONE: readonly string[] = [];

export default defineFacet((_host, self) => {
	pageHold(self, FolderTint);
});

function FolderTint() {
	useLayoutEffect(tintRules, []);
	const route = useRoute();
	if (route.kind !== "target" && route.kind !== "at") return <Tint folders={NONE} />;
	return <PlaceTint workspace={route.target.workspace} />;
}

function PlaceTint({ workspace }: { readonly workspace: WorkspaceId }) {
	const place = useWorkspace(workspace, INFO_READ);
	if (place.kind === "loading") return null;
	if (place.kind !== "ready" || place.held.data.info.kind !== SessionWorkspace.name) return <Tint folders={NONE} />;
	return <SessionTint session={workspace as SessionId} />;
}

function SessionTint({ session }: { readonly session: SessionId }) {
	const repositories = useTaskRepositories(session);
	const location = useConversationLocation(session, undefined);
	if (repositories === undefined) return null;
	if (repositories.length > 0) return <Tint folders={repositories} />;
	if (location.kind === "loading") return null;
	const folder = location.kind === "ready" && location.chosen !== null ? lastName(location.chosen.folder) : "";
	// A scratch folder has its session's id for a name: nobody chose it.
	return <Tint folders={folder === "" || folder === session ? NONE : [folder]} />;
}

/** The repositories of `session`'s task, none without one; `undefined` until it is known. Only an owner may read them. */
function useTaskRepositories(session: SessionId): readonly string[] | undefined {
	const home = useHeld(TasksHome, {}, HOME_READ);
	const id = home.kind === "ready" ? home.held.data.thing : "";
	const tasks = useThing(TasksKind, PI_WORKSPACE, id === "" ? undefined : (id as IdOf<typeof TasksKind>), TASKS_READ);
	if (home.kind === "loading" || (id !== "" && tasks.kind === "loading")) return undefined;
	if (tasks.kind !== "ready") return NONE;
	return tasks.held.data.tasks.find((task) => task.session === session)?.repos.map(({ name }) => name) ?? NONE;
}

/** Tints the page for `folders`. While a session's are still read nothing draws this, and the last tint stays. */
function Tint({ folders }: { readonly folders: readonly string[] }) {
	const key = folders.join("/");
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` says the same as `folders`, which is new each time.
	useLayoutEffect(() => tint(hueOf(folders), huesOf(folders)), [key]);
	return null;
}
