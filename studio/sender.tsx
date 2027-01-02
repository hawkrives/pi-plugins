// Who sent a message, over it, as Pi has it: a person, a subagent that failed, and whoever sent what a plugin draws. Pi
// hands what stands in its line's place no way back to its own, so this is that once more, in Pi's words.
import { Message } from "@earendil-works/elanor-react";
import { messages as piMessages } from "@earendil-works/pi-roam/v1/transcript";
import { ShapesIcon, SmartToyIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type SenderLineProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ReactNode, RefObject } from "react";
import styles from "./sender.module.css";

type Sender = SenderLineProps["sender"];

export function Named({
	sender,
	mark,
	face,
}: {
	readonly sender: Sender;
	readonly mark?: RefObject<HTMLDivElement | null>;
	/** An agent's own, in place of the robot. */
	readonly face?: ReactNode;
}) {
	const { t } = useMessages(piMessages);
	const line = (children: ReactNode) => (
		<Message.Sender data-transcript-sender={sender.kind} ref={mark}>
			{children}
		</Message.Sender>
	);
	switch (sender.kind) {
		case "person":
			return line(sender.name ?? t("someone"));
		case "agent":
			return line(
				<>
					{face ?? <SmartToyIcon aria-label={sender.title === undefined ? undefined : t("anAgent")} />}
					{sender.title ?? t("anAgent")}
				</>,
			);
		case "plugin":
			return line(
				<>
					<ShapesIcon aria-hidden />
					{sender.name}
				</>,
			);
		case "subagent":
			return line(<Subagent sender={sender} />);
	}
}

/** A subagent's name with how it ended, which opens its conversation. */
function Subagent({ sender }: { readonly sender: Extract<Sender, { readonly kind: "subagent" }> }) {
	const { t } = useMessages(piMessages);
	const open = useOpenConversation();
	const { name, outcome, conversation } = sender;
	const words =
		outcome === "failed" ? t("subagentFailed", name) : outcome === "stopped" ? t("subagentStopped", name) : name;
	const line = (
		<>
			<SmartToyIcon aria-label={t("anAgent")} />
			{words}
		</>
	);
	if (open === undefined) return line;
	return (
		<button
			aria-label={t("openSubagent", words)}
			className={styles.open}
			data-transcript-sender-open={conversation}
			onClick={() => open(conversation)}
			type="button"
		>
			{line}
		</button>
	);
}
