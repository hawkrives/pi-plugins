// The signs of the two apps that are Pi's own, in the thin line that all icons have here (`thin.mjs`), by the app's id. Other apps
// have such a one of their own.
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import type { ComponentType, ReactNode } from "react";
import { StudioHome } from "./plugin.ts";

const thin = (lines: ReactNode) => () => (
	<svg
		aria-hidden="true"
		fill="none"
		height="20"
		stroke="currentColor"
		strokeLinecap="round"
		strokeLinejoin="round"
		strokeWidth="1.35"
		viewBox="0 0 24 24"
		width="20"
	>
		{lines}
	</svg>
);

export const THIN: Readonly<Record<string, ComponentType>> = {
	/** Pi's mark, in outline. */
	[StudioHome]: thin(<path d="M4 4.5h11.5v7.2H11v3.6H8V19.5H4zM15.8 11.7H20v7.8h-4.2z" />),
	[CodingApp]: thin(
		<>
			<rect height="16" rx="4" width="17" x="3.5" y="4" />
			<path d="M9.7 9.3 7 12l2.7 2.7M14.3 9.3 17 12l-2.7 2.7" />
		</>,
	),
};
