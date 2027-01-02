// What other plugins have for Home (`home-rows.ts`), as each tells it.
import { Components, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo } from "react";
import type { Given } from "./agenda.ts";
import { HOME_ROWS, type HomeRow, type HomeSource } from "./home-rows.ts";
import { Shared } from "./shared.ts";

/** What each says now, as `GivenSources` hears it for as long as the page is open: Home finds it there. */
const said = new Shared<ReadonlyMap<string, readonly HomeRow[]>>(new Map());

function tell(source: string, rows: readonly HomeRow[] | undefined): void {
	const next = new Map(said.now);
	if (rows === undefined) next.delete(source);
	else next.set(source, rows);
	said.set(next);
}

function useSources() {
	const registered = useRegistry(Components);
	return useMemo(
		() =>
			registered === undefined
				? undefined
				: [...registered].flatMap(([source, { value }]) =>
						source.startsWith(HOME_ROWS) ? [{ source, component: value.component as unknown as HomeSource }] : [],
					),
		[registered],
	);
}

/** `told`: every source has said what it has. */
export function useGiven(): { readonly given: readonly Given[]; readonly told: boolean } {
	const all = useSources();
	const rows = said.use();
	return {
		given: useMemo(
			() => (all ?? []).flatMap(({ source }) => (rows.get(source) ?? []).map((row) => ({ source, row }))),
			[all, rows],
		),
		told: all?.every(({ source }) => rows.has(source)) === true,
	};
}

/** The sources themselves, which draw nothing. */
export const GivenSources = () =>
	useSources()?.map(({ source, component }) => <Source component={component} key={source} source={source} />);

function Source({ source, component: Component }: { readonly source: string; readonly component: HomeSource }) {
	const onRows = useCallback((rows: readonly HomeRow[]) => tell(source, rows), [source]);
	useEffect(() => () => tell(source, undefined), [source]);
	return <Component onRows={onRows} />;
}
