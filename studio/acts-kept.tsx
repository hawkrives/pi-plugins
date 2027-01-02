// The sessions other plugins said which acts fit (`own-acts.ts`), and Pi's menus with those alone for them.
import { Components, useRegistry } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useCallback, useEffect } from "react";
import { type ActsSource, OWN_ACTS, type OwnActs } from "./own-acts.ts";
import { Shared } from "./shared.ts";

/** By who said it. */
const said = new Shared<ReadonlyMap<string, readonly OwnActs[]>>(new Map());

export type Kept = ReadonlyMap<string, readonly OwnActs[]>;
export const useKept = (): Kept => said.use();

export function menusOf(menus: RailModel["menus"], kept: Kept): RailModel["menus"] {
	const acts = new Map([...kept.values()].flat().map((one) => [one.session, one.acts]));
	if (acts.size === 0) return menus;
	return {
		...menus,
		menu: (row, levels) => {
			const menu = menus.menu(row, levels);
			const fit = row.kind === "workspace" ? acts.get(row.workspace) : undefined;
			if (menu.kind !== "ready" || fit === undefined) return menu;
			const fits = ({ id }: { readonly id: string }) => fit.includes(id);
			return { ...menu, items: menu.items.filter(fits), end: menu.end.filter(fits) };
		},
	};
}

/** The sources themselves, which draw nothing. */
export function ActsSources() {
	const registered = useRegistry(Components);
	return [...(registered ?? [])].flatMap(([name, { value }]) =>
		name.startsWith(OWN_ACTS)
			? [<Source component={value.component as unknown as ActsSource} key={name} name={name} />]
			: [],
	);
}

function Source({ name, component: Component }: { readonly name: string; readonly component: ActsSource }) {
	const tell = useCallback((sessions: readonly OwnActs[]) => said.set(new Map(said.now).set(name, sessions)), [name]);
	useEffect(
		() => () => {
			const next = new Map(said.now);
			next.delete(name);
			said.set(next);
		},
		[name],
	);
	return <Component onSessions={tell} />;
}
