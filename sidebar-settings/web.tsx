// A group below the sidebar's Archive with the settings things of the kinds listed here.

import { SideNavigation } from "@earendil-works/elanor-react";
import { defineFacet, type KindName, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { type CSSProperties, useId } from "react";
import { AutocompactDefaultsKind } from "../autocompact/contract.ts";
import { BoardKind } from "../dictation/contract.ts";
import { messages } from "./messages.ts";
import { sidebarSettingsPlugin } from "./plugin.ts";

const KINDS: ReadonlySet<KindName> = new Set<KindName>([AutocompactDefaultsKind.name, BoardKind.name]);

/** Pi's Archive is at 90. */
const AFTER_ARCHIVE = 95;

/** As the labels of Pi's own groups, Pinned and Global: the `--rail` lengths are the sidebar's. */
const LABEL: CSSProperties = {
	alignItems: "center",
	color: "var(--semantic-color-text-secondary)",
	display: "flex",
	minBlockSize: "var(--semantic-dimension-size-medium)",
	paddingInline: "var(--rail-row-start) var(--rail-row-end)",
};

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: sidebarSettingsPlugin.id("group"), order: AFTER_ARCHIVE, component: SettingsGroup },
	]);
	self.contribute(Translations, messages.translations);
});

/** Nothing, no label either, for a reader who sees none of them or has turned the sidebar's things off. */
function SettingsGroup({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const label = useId();
	const things = model.things(root, model.rootPath, model.source.useThings(root), model.source.useGrouping());
	if (model.thingsShown === "none" || things.kind !== "ready") return null;
	const rows = things.here.flatMap((group) => group.rows).filter((row) => KINDS.has(row.thingKind));
	if (rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-sidebar-settings="">
			<SideNavigation.Group aria-labelledby={label} role="group">
				<SideNavigation.GroupLabel id={label} style={LABEL}>
					{t("title")}
				</SideNavigation.GroupLabel>
				<SideNavigation.List>
					{rows.map((row) => (
						<SideNavigation.Item data-sidebar-settings-item={row.thingKind} key={row.thing}>
							<RailRowView model={model} row={row} />
						</SideNavigation.Item>
					))}
				</SideNavigation.List>
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}
