// What the parts of the Dreaming page share: when something ran, what it cost and what the checks left out.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { Secondary } from "../shared/page.tsx";
import type { NightRecord } from "./contract.ts";
import { messages } from "./messages.ts";

export const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function Spent({ usage }: { readonly usage: NightRecord["usage"] }) {
	const { t } = useMessages(messages);
	return <Secondary>{t("spent", usage.input, usage.output, usage.cost.toFixed(4))}</Secondary>;
}

export function Dropped({ dropped }: { readonly dropped: NightRecord["dropped"] }) {
	const { t } = useMessages(messages);
	if (dropped.length === 0) return null;
	return (
		<details>
			<summary>{t("dropped", dropped.length)}</summary>
			{dropped.map(({ path, why }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a finished night's list never changes.
				<Secondary key={at}>
					{path}: {why}
				</Secondary>
			))}
		</details>
	);
}
