// The page's tabs, and how its address names the open one.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export const TABS = ["memory", "ideas", "settings"] as const;
export type Tab = (typeof TABS)[number];

/** `undefined`: none is named, and the page chooses. */
export const tabRoute: RouteShape<Tab | undefined> = {
	parse: ([name, ...inner]) => {
		const value = TABS.find((each) => each === name);
		return name !== undefined && value === undefined ? undefined : { value, inner };
	},
	format: (tab) => (tab === undefined ? [] : [tab]),
};
