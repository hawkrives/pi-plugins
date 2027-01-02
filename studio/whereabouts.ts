// Which app a session is in, and the place it is in by name. A place of a kind another plugin made, where that plugin
// has an app of its own that is listed (Tutor's), is that app's: its sessions show there, and here only while they ask the
// person something. All others are Coding's. A thing made in a session is where that session is: a coordinator's thread's
// document opens in the coordinator.
import { Pi, type ViewId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Apps, type Destination, useRegistry, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { SessionRow } from "./awake.ts";
import { appOfPlace } from "./others.ts";

type Placed = Pick<SessionRow, "parent"> & { readonly row?: string };

/** Named, as a link from Home would else stay in Home. */
export const IN_CODING: Destination = { kind: "app", app: CodingApp };

export function usePlaces(rows: readonly Placed[]): {
	readonly loading: boolean;
	/** The app a row is in; `undefined` until its place is known. In a session, the session's, where it is among `rows`. */
	readonly appOf: (row: Placed) => ViewId | undefined;
	/** Whether a row stands in a session that isn't among `rows`: then only its path says the app (`appAlong`). */
	readonly unplaced: (row: Placed) => boolean;
	/** The app of a path's kinds, Pi down: the deepest place another app's plugin made, else Coding. */
	readonly appAlong: (kinds: readonly string[]) => ViewId;
	/** The name of the place it is in, `""` where that is Pi itself. */
	readonly placeOf: (row: Placed) => string;
} {
	const parents = useMemo(() => [...new Set(rows.map((row) => row.parent))], [rows]);
	const { loading, workspaces } = useTargetNames({ workspaces: parents });
	const apps = useRegistry(Apps);
	return useMemo(() => {
		const others = [...(apps?.byId.values() ?? [])].flatMap(({ value }) =>
			value.listed && value.id !== CodingApp ? [value.id] : [],
		);
		const byId = new Map(rows.flatMap((row) => (row.row === undefined ? [] : [[row.row, row] as const])));
		const inSession = (row: Placed) => workspaces.get(row.parent)?.kind === SessionWorkspace.name;
		const appOf = (row: Placed): ViewId | undefined => {
			const place = workspaces.get(row.parent);
			if (place === undefined) return loading ? undefined : CodingApp;
			const session = place.kind === SessionWorkspace.name ? byId.get(row.parent) : undefined;
			if (session !== undefined && session !== row) return appOf(session);
			return appOfPlace(place.kind, others) ?? CodingApp;
		};
		return {
			loading,
			appOf,
			unplaced: (row) => inSession(row) && !byId.has(row.parent),
			appAlong: (kinds) => kinds.reduce<ViewId>((app, kind) => appOfPlace(kind, others) ?? app, CodingApp),
			placeOf: (row) => {
				const place = workspaces.get(row.parent);
				return place === undefined || place.kind === Pi.name ? "" : place.name;
			},
		};
	}, [loading, workspaces, apps, rows]);
}

/** Those of `rows` that are Coding's; one whose place isn't known yet waits. */
export function useCodings(rows: readonly SessionRow[]): readonly SessionRow[] {
	const { appOf } = usePlaces(rows);
	return useMemo(() => rows.filter((row) => appOf(row) === CodingApp), [rows, appOf]);
}
